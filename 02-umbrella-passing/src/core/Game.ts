import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import { GAME_CONFIG } from '../config';
import { PedestrianManager } from '../entities/PedestrianManager';
import { TrafficManager } from '../entities/TrafficManager';
import { PlayerUmbrella } from '../player/PlayerUmbrella';
import { GamePhase, HUD } from '../ui/HUD';
import { RainSystem } from '../vfx/RainSystem';
import { SidewalkWorld } from '../world/SidewalkWorld';
import { disposeObject3D } from './Dispose';
import { Input } from './Input';
import { PostProcessing } from './PostProcessing';
import { BestRecord, loadBestRecord, RankGrade, saveRunRecord } from './Storage';

/**
 * Phase 2 Core Game Loop:
 * TITLE (ambient rainy sidewalk camera) -> PLAYING (300m walk with 5 pedestrian types & car splash)
 * -> RESULT (score, S/A/B/C rank, localStorage persistence) -> instant R retry.
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly input: Input;
  private readonly player: PlayerUmbrella;
  private readonly world: SidewalkWorld;
  private readonly pedestrians: PedestrianManager;
  private readonly traffic: TrafficManager;
  private readonly rain: RainSystem;
  private readonly postProcessing: PostProcessing;
  private readonly sound: SoundEngine;
  private readonly hud: HUD;

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private accumulator = 0;
  private elapsedSeconds = 0;
  private smoothedFps = 60;

  private phase: GamePhase = 'TITLE';
  private bestRecord: BestRecord;

  private lives: number = GAME_CONFIG.player.maxLives;
  private hits = 0;
  private combo = 0;
  private maxCombo = 0;
  private smartCount = 0;
  private guardCount = 0;
  private score = 0;
  private hitCooldown = 0;
  private splashWarningActive = false;
  private splashWarningUrgency = 0;

  constructor(container: HTMLElement) {
    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, GAME_CONFIG.renderer.maxPixelRatio)
    );
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = GAME_CONFIG.renderer.toneMappingExposure;
    container.appendChild(this.renderer.domElement);

    // 2. Scene & Rainy-Night Base Lighting
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x091224);
    this.scene.fog = new THREE.FogExp2(0x111d33, 0.021);

    const hemi = new THREE.HemisphereLight(0x6e95d1, 0x1b2436, 0.88);
    this.scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xffd7a3, 0.72);
    dirLight.position.set(10, 18, 12);
    this.scene.add(dirLight);

    // 3. World (Wet textures, PMREM, Instanced street props), Player, Entities & Rain VFX
    const anisotropy = Math.min(
      this.renderer.capabilities.getMaxAnisotropy(),
      GAME_CONFIG.renderer.maxAnisotropy
    );
    this.world = new SidewalkWorld(this.renderer, anisotropy);
    this.scene.environment = this.world.envMap;
    this.scene.add(this.world.group);

    this.player = new PlayerUmbrella(window.innerWidth / window.innerHeight);
    this.scene.add(this.player.umbrellaGroup);

    this.pedestrians = new PedestrianManager();
    this.scene.add(this.pedestrians.group);

    this.traffic = new TrafficManager();
    this.scene.add(this.traffic.group);

    this.rain = new RainSystem();
    this.scene.add(this.rain.group);

    this.postProcessing = new PostProcessing(
      this.renderer,
      this.scene,
      this.player.camera
    );

    // 4. Input, Audio, Storage & HUD
    this.input = new Input();
    this.sound = new SoundEngine();
    this.bestRecord = loadBestRecord();
    this.hud = new HUD(
      () => this.startRun(),
      () => this.startRun(),
      () => {
        this.sound.unlock();
        const muted = this.sound.toggleMute();
        this.hud.setMutedState(muted);
      },
      this.sound.isMuted()
    );

    this.enterTitle();

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleGlobalKeyDown);
    window.addEventListener('pointerdown', this.handlePointerUnlock);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTimeMs = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.input.dispose();
    this.sound.dispose();
    this.hud.dispose();
    this.pedestrians.dispose();
    this.traffic.dispose();
    this.rain.dispose();
    this.world.dispose();
    disposeObject3D(this.player.umbrellaGroup);
    this.postProcessing.dispose();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleGlobalKeyDown);
    window.removeEventListener('pointerdown', this.handlePointerUnlock);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private enterTitle(): void {
    this.phase = 'TITLE';
    this.player.reset();
    this.player.umbrellaGroup.visible = false;
    this.pedestrians.reset();
    this.traffic.reset();
    this.hud.setPhase('TITLE', this.bestRecord);
  }

  private startRun(): void {
    this.sound.unlock();
    this.phase = 'PLAYING';
    this.lives = GAME_CONFIG.player.maxLives;
    this.hits = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.smartCount = 0;
    this.guardCount = 0;
    this.score = 0;
    this.hitCooldown = 0;
    this.splashWarningActive = false;
    this.splashWarningUrgency = 0;

    this.player.reset();
    this.player.umbrellaGroup.visible = true;
    this.pedestrians.reset();
    this.traffic.reset();
    this.hud.setPhase('PLAYING');
  }

  private finishRun(cleared: boolean, reasonTitle: string, reasonSub: string): void {
    this.phase = 'RESULT';
    this.splashWarningActive = false;
    this.splashWarningUrgency = 0;

    if (cleared) {
      this.sound.playStationClearJingle();
    } else {
      this.sound.playGameOver();
    }

    const sCfg = GAME_CONFIG.scoring;
    let finalScore = this.score;
    if (cleared) {
      const drynessRatio = Math.max(0, 1 - this.player.wetness / GAME_CONFIG.wetness.maxWetness);
      finalScore +=
        sCfg.clearBaseScore +
        this.lives * sCfg.lifeBonusPoints +
        Math.round(drynessRatio * sCfg.drynessMaxBonus);
    }

    const rank = this.computeRank(finalScore, cleared);
    const saved = saveRunRecord(
      finalScore,
      rank,
      this.maxCombo,
      this.player.wetness,
      cleared
    );
    this.bestRecord = saved.record;

    this.hud.setPhase('RESULT', this.bestRecord);
    this.hud.showResult({
      cleared,
      reasonTitle,
      reasonSub,
      rank,
      score: finalScore,
      maxCombo: this.maxCombo,
      smartCount: this.smartCount,
      guardCount: this.guardCount,
      wetness: this.player.wetness,
      hits: this.hits,
      isNewBestScore: saved.isNewBestScore,
      bestRecord: saved.record,
    });
  }

  private computeRank(score: number, cleared: boolean): RankGrade {
    if (!cleared) return 'C';
    const t = GAME_CONFIG.scoring.rankThresholds;
    if (score >= t.S) return 'S';
    if (score >= t.A) return 'A';
    if (score >= t.B) return 'B';
    return 'C';
  }

  private readonly tick = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.tick);

    const rawDt = (nowMs - this.lastTimeMs) / 1000;
    this.lastTimeMs = nowMs;
    const frameDt = Math.min(Math.max(rawDt, 0), GAME_CONFIG.loop.maxFrameDelta);
    this.elapsedSeconds += frameDt;

    if (frameDt > 0) {
      this.smoothedFps = THREE.MathUtils.lerp(this.smoothedFps, 1 / frameDt, 0.1);
    }

    const fixedDt = GAME_CONFIG.loop.fixedTimeStep;
    this.accumulator += frameDt;
    while (this.accumulator >= fixedDt) {
      this.fixedUpdate(fixedDt);
      this.accumulator -= fixedDt;
    }

    if (this.phase === 'TITLE') {
      this.updateTitleCamera();
    } else if (this.phase === 'PLAYING') {
      this.hud.update(
        {
          distance: this.player.distance,
          wetness: this.player.wetness,
          lives: this.lives,
          hits: this.hits,
          combo: this.combo,
          smartCount: this.smartCount,
          guardCount: this.guardCount,
          score: this.score,
          tiltDeg: this.player.getTiltDegrees(),
          canopyHeight: this.player.getCanopyHeight(),
          umbrellaRadius: this.player.currentRadius,
          isShrinking: this.player.shrinkAmount > 0.25,
          splashWarningActive: this.splashWarningActive,
          fps: this.smoothedFps,
        },
        frameDt
      );
    }

    const focusX = this.player.camera.position.x;
    const focusZ = this.player.camera.position.z;
    this.world.update(focusX, focusZ);
    this.rain.update(focusX, focusZ, frameDt);
    this.sound.updateAmbience(
      this.phase === 'PLAYING',
      this.player.shrinkAmount,
      this.splashWarningUrgency
    );

    this.postProcessing.render(frameDt);
  };

  private updateTitleCamera(): void {
    // Calm ambient camera overlooking the rainy sidewalk on the title screen
    const swayX = Math.sin(this.elapsedSeconds * 0.35) * 0.35;
    const bobY = Math.sin(this.elapsedSeconds * 0.7) * 0.06;
    this.player.camera.position.set(swayX, 2.05 + bobY, -4);
    this.player.camera.lookAt(0.25, 1.45, -34);
  }

  private fixedUpdate(dt: number): void {
    const inputState = this.input.sample();

    if (inputState.retry && this.phase !== 'TITLE') {
      this.startRun();
      return;
    }

    if (this.phase === 'TITLE') {
      // Let ambient pedestrians & traffic drift down the rainy street behind the title card
      const dummyCollider = this.player.getCollider();
      dummyCollider.center.set(999, 999, 999);
      this.pedestrians.step(-4, 60, dummyCollider, dt, true);
      this.traffic.step(this.player, dt, true);
      return;
    }

    if (this.phase !== 'PLAYING') {
      return;
    }

    if (this.hitCooldown > 0) {
      this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    }

    this.player.step(inputState, dt);
    if (this.player.justBumpedWall) {
      this.hud.showWallScrapeFeedback();
      this.sound.playWallScrape();
    } else if (this.player.justBumpedPole) {
      this.hud.showPoleBumpFeedback();
      this.sound.playPoleClank();
    }

    const playerCollider = this.player.getCollider();
    const allowSpawn =
      this.player.distance < GAME_CONFIG.world.goalDistance - 24;

    // 1. Update oncoming pedestrians (5 archetypes + fairness wave)
    const events = this.pedestrians.step(
      this.player.z,
      this.player.distance,
      playerCollider,
      dt,
      allowSpawn
    );

    const sCfg = GAME_CONFIG.scoring;
    for (const ev of events) {
      if (ev.type === 'hit' && this.hitCooldown <= 0) {
        this.hits++;
        this.lives = Math.max(0, this.lives - 1);
        this.combo = 0;
        this.hitCooldown = GAME_CONFIG.collision.hitInvulnerabilitySeconds;
        this.player.triggerBumpRecoil(ev.pedestrianX);
        this.hud.showHitFeedback();
        this.sound.playUmbrellaBump();
      } else if (ev.type === 'smart') {
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.smartCount++;
        this.score += sCfg.smartPassPoints + this.combo * sCfg.comboStepPoints;
        this.hud.showSmartFeedback(this.combo);
        this.sound.playSmartPass(this.combo);
      }
    }

    // 2. Update roadway traffic & puddle splash hazard
    const trafficRes = this.traffic.step(
      this.player,
      dt,
      allowSpawn && this.player.distance > 20
    );
    this.splashWarningActive = trafficRes.warningActive;
    this.splashWarningUrgency = trafficRes.warningUrgency;

    if (trafficRes.splashEvent === 'guard') {
      this.guardCount++;
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.score += sCfg.splashGuardPoints + this.combo * sCfg.comboStepPoints;
      this.hud.showSplashGuardFeedback();
      this.sound.playSplashGuard();
    } else if (trafficRes.splashEvent === 'soaked') {
      this.combo = 0;
      this.player.wetness = Math.min(
        GAME_CONFIG.wetness.maxWetness,
        this.player.wetness + trafficRes.wetnessDelta
      );
      this.player.triggerBumpRecoil(GAME_CONFIG.world.sidewalkWidth);
      this.hud.showSplashSoakedFeedback();
      this.sound.playSplashSoaked();
    }

    // 3. Evaluate clear / game-over conditions
    if (this.lives <= 0) {
      this.finishRun(
        false,
        '気まずくて引き返した…',
        `進行 ${Math.floor(this.player.distance)}m / 接触 ${this.hits}回`
      );
    } else if (this.player.wetness >= GAME_CONFIG.wetness.maxWetness) {
      this.finishRun(
        false,
        'ずぶ濡れリタイア…',
        `進行 ${Math.floor(this.player.distance)}m / 濡れ率 100%`
      );
    } else if (this.player.distance >= GAME_CONFIG.world.goalDistance) {
      this.finishRun(
        true,
        '駅に到着！',
        `300m 完歩 — スマート回避 ${this.smartCount}回 / ガード ${this.guardCount}回`
      );
    }
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.player.resize(w / h);
    this.renderer.setSize(w, h);
    this.postProcessing.resize(w, h);
  };

  private readonly handlePointerUnlock = (): void => {
    this.sound.unlock();
  };

  private readonly handleVisibilityChange = (): void => {
    if (!document.hidden) {
      // Prevent dt spike when returning to an inactive browser tab
      this.lastTimeMs = performance.now();
      this.accumulator = 0;
    }
  };

  private readonly handleGlobalKeyDown = (event: KeyboardEvent): void => {
    this.sound.unlock();
    if (event.repeat) return;

    if (event.code === 'KeyM') {
      const muted = this.sound.toggleMute();
      this.hud.setMutedState(muted);
      return;
    }

    if (this.phase === 'TITLE' && (event.code === 'Space' || event.code === 'Enter')) {
      event.preventDefault();
      this.startRun();
    } else if (this.phase === 'RESULT' && (event.code === 'Enter' || event.code === 'Space')) {
      event.preventDefault();
      this.startRun();
    }
  };
}
