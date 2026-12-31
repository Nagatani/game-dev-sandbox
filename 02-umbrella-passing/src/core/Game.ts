import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import { GAME_CONFIG } from '../config';
import { ApproachingPedestrianCue, PedestrianManager } from '../entities/PedestrianManager';
import { ApproachingCarCue, TrafficManager } from '../entities/TrafficManager';
import { PlayerUmbrella } from '../player/PlayerUmbrella';
import { GamePhase, HUD } from '../ui/HUD';
import { WetVisionOverlay } from '../ui/WetVisionOverlay';
import { RainSystem } from '../vfx/RainSystem';
import { SidewalkWorld } from '../world/SidewalkWorld';
import { disposeObject3D } from './Dispose';
import { Input } from './Input';
import { PostProcessing } from './PostProcessing';
import { BestRecord, loadBestRecord, RankGrade, saveRunRecord } from './Storage';

/**
 * Rainy-Night Time & Score Attack Game Loop:
 * - No instant game over: reach the 300m station as fast & dry as possible
 * - Progressive walking speed ramps up when avoiding bumps; bumps slow you down & deduct points
 * - Score = Dry distance points + Smart/Guard bonuses + Time bonus - Hit penalties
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
  private readonly wetVision: WetVisionOverlay;

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private accumulator = 0;
  private elapsedSeconds = 0;
  private smoothedFps = 60;

  private phase: GamePhase = 'TITLE';
  private bestRecord: BestRecord;

  private runElapsedTime = 0;
  private umbrellaHits = 0;
  private bodyHits = 0;
  private splashHits = 0;
  private combo = 0;
  private maxCombo = 0;
  private smartCount = 0;
  private guardCount = 0;
  private bonusScore = 0;
  private penaltyScore = 0;
  private hitCooldown = 0;
  private splashWarningActive = false;
  private splashWarningUrgency = 0;
  private approachingPedestrians: ApproachingPedestrianCue[] = [];
  private approachingCars: ApproachingCarCue[] = [];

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

    // 3. World, Player, Entities & VFX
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

    // 4. Input, Audio, Storage, WetVision & HUD
    this.input = new Input();
    this.sound = new SoundEngine();
    this.wetVision = new WetVisionOverlay();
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
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('focus', this.handleWindowFocus);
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
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('focus', this.handleWindowFocus);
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
    this.wetVision.clear();
    this.hud.setPhase('TITLE', this.bestRecord);
  }

  private startRun(): void {
    this.sound.unlock();
    this.input.requestTiltSensorAndCalibrate();
    this.phase = 'PLAYING';
    this.runElapsedTime = 0;
    this.umbrellaHits = 0;
    this.bodyHits = 0;
    this.splashHits = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.smartCount = 0;
    this.guardCount = 0;
    this.bonusScore = 0;
    this.penaltyScore = 0;
    this.hitCooldown = 0;
    this.splashWarningActive = false;
    this.splashWarningUrgency = 0;
    this.approachingPedestrians = [];
    this.approachingCars = [];

    this.player.reset();
    this.player.umbrellaGroup.visible = true;
    this.pedestrians.reset();
    this.traffic.reset();
    this.wetVision.clear();
    this.hud.setPhase('PLAYING');
  }

  private computeLiveScore(): number {
    const dryPoints = Math.round(
      this.player.dryDistance * GAME_CONFIG.scoring.dryDistancePointsPerMeter
    );
    return Math.max(0, dryPoints + this.bonusScore - this.penaltyScore);
  }

  private finishRun(): void {
    this.phase = 'RESULT';
    this.splashWarningActive = false;
    this.splashWarningUrgency = 0;
    this.approachingPedestrians = [];
    this.approachingCars = [];
    this.player.rimAlertLevel = 0;
    this.wetVision.clear();
    this.sound.playStationClearJingle();

    const sCfg = GAME_CONFIG.scoring;
    const savedSec = Math.max(0, sCfg.targetClearTimeSec - this.runElapsedTime);
    const timeBonus = Math.round(savedSec * sCfg.timeBonusPerSecSaved);
    const wetnessPenalty = Math.round(
      this.player.wetness * sCfg.wetnessPenaltyPerPercent
    );
    const carSplashPenalty = this.splashHits * sCfg.carSplashPointPenalty;
    const hitPenalty =
      this.umbrellaHits * sCfg.umbrellaHitPenalty +
      this.bodyHits * sCfg.bodyHitPenalty;
    const finalScore = Math.max(0, this.computeLiveScore() + timeBonus - wetnessPenalty);

    const rank = this.computeRank(finalScore);
    const saved = saveRunRecord(finalScore, this.runElapsedTime, rank, this.maxCombo);
    this.bestRecord = saved.record;

    this.hud.setPhase('RESULT', this.bestRecord);
    this.hud.showResult({
      clearTimeSec: this.runElapsedTime,
      rank,
      score: finalScore,
      timeBonus,
      wetnessPenalty,
      carSplashPenalty,
      hitPenalty,
      bonusScore: this.bonusScore,
      dryDistance: this.player.dryDistance,
      maxCombo: this.maxCombo,
      smartCount: this.smartCount,
      guardCount: this.guardCount,
      splashHits: this.splashHits,
      umbrellaHits: this.umbrellaHits,
      bodyHits: this.bodyHits,
      wetness: this.player.wetness,
      isNewBestScore: saved.isNewBestScore,
      isNewBestTime: saved.isNewBestTime,
      bestRecord: saved.record,
    });
  }

  private computeRank(score: number): RankGrade {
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
      this.wetVision.update(this.player.wetness, frameDt);
      this.hud.update(
        {
          elapsedTime: this.runElapsedTime,
          distance: this.player.distance,
          dryDistance: this.player.dryDistance,
          walkSpeed: this.player.walkSpeed,
          wetness: this.player.wetness,
          umbrellaHits: this.umbrellaHits,
          bodyHits: this.bodyHits,
          combo: this.combo,
          smartCount: this.smartCount,
          guardCount: this.guardCount,
          score: this.computeLiveScore(),
          tiltDeg: this.player.getTiltDegrees(),
          canopyHeight: this.player.getCanopyHeight(),
          umbrellaRadius: this.player.currentRadius,
          isShrinking: this.player.shrinkAmount > 0.25,
          splashWarningActive: this.splashWarningActive,
          splashWarningUrgency: this.splashWarningUrgency,
          approachingPedestrians: this.approachingPedestrians,
          approachingCars: this.approachingCars,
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
      Math.abs(this.player.tiltRad),
      this.splashWarningUrgency,
      frameDt
    );

    this.postProcessing.render(frameDt);
  };

  private updateTitleCamera(): void {
    const swayX = Math.sin(this.elapsedSeconds * 0.35) * 0.35;
    const bobY = Math.sin(this.elapsedSeconds * 0.7) * 0.05;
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
      const dummyCollider = this.player.getCollider();
      dummyCollider.center.set(999, 999, 999);
      this.pedestrians.step(999, 0, -4, 60, dummyCollider, dt, true);
      this.traffic.step(this.player, dt, true);
      return;
    }

    if (this.phase !== 'PLAYING') {
      return;
    }

    this.runElapsedTime += dt;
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

    // 1. Update oncoming pedestrians (yielding pairs, mirror-step "お見合い", umbrella vs body hits)
    const { events, nearestUmbrellaClearance, approaching } = this.pedestrians.step(
      this.player.x,
      this.player.lateralVel,
      this.player.z,
      this.player.distance,
      playerCollider,
      dt,
      allowSpawn
    );
    this.approachingPedestrians = approaching;

    const colCfg = GAME_CONFIG.collision;
    if (nearestUmbrellaClearance < colCfg.umbrellaHitMargin + 0.08) {
      this.player.rimAlertLevel = 2;
    } else if (nearestUmbrellaClearance < colCfg.rimWarningMargin) {
      this.player.rimAlertLevel = 1;
    } else {
      this.player.rimAlertLevel = 0;
    }

    const sCfg = GAME_CONFIG.scoring;
    for (const ev of events) {
      if (ev.type === 'body_hit' && this.hitCooldown <= 0) {
        this.bodyHits++;
        this.combo = 0;
        this.penaltyScore += sCfg.bodyHitPenalty;
        this.hitCooldown = colCfg.hitInvulnerabilitySeconds;
        this.player.triggerBumpRecoil(ev.pedestrianX, 'body');
        this.hud.showBodyHitFeedback(sCfg.bodyHitPenalty);
        this.sound.playBodyBump();
      } else if (ev.type === 'umbrella_hit' && this.hitCooldown <= 0) {
        this.umbrellaHits++;
        this.combo = 0;
        this.penaltyScore += sCfg.umbrellaHitPenalty;
        this.hitCooldown = colCfg.hitInvulnerabilitySeconds;
        this.player.triggerBumpRecoil(ev.pedestrianX, 'umbrella');
        this.hud.showUmbrellaHitFeedback(sCfg.umbrellaHitPenalty);
        this.sound.playUmbrellaBump();
      } else if (ev.type === 'mirror_start') {
        this.hud.showMirrorStartFeedback();
      } else if (ev.type === 'mirror_dodge') {
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.smartCount++;
        const pts = sCfg.awkwardMirrorDodgePoints + this.combo * sCfg.comboStepPoints;
        this.bonusScore += pts;
        this.hud.showMirrorDodgeFeedback(pts);
        this.sound.playSmartPass(this.combo + 1);
      } else if (ev.type === 'smart') {
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.smartCount++;
        this.bonusScore += sCfg.smartPassPoints + this.combo * sCfg.comboStepPoints;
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
    this.approachingCars = trafficRes.approachingCars;

    if (trafficRes.splashEvent === 'guard') {
      this.guardCount++;
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.bonusScore += sCfg.splashGuardPoints + this.combo * sCfg.comboStepPoints;
      this.hud.showSplashGuardFeedback();
      this.sound.playSplashGuard();
    } else if (trafficRes.splashEvent === 'soaked') {
      this.splashHits++;
      this.combo = 0;
      this.penaltyScore += sCfg.carSplashPointPenalty;
      this.player.wetness = Math.min(
        GAME_CONFIG.wetness.maxWetness,
        this.player.wetness + trafficRes.wetnessDelta
      );
      this.player.triggerBumpRecoil(GAME_CONFIG.world.sidewalkWidth, 'umbrella');
      this.hud.showSplashSoakedFeedback(
        sCfg.carSplashPointPenalty,
        Math.round(trafficRes.wetnessDelta)
      );
      this.sound.playSplashSoaked();
    }

    // 3. Goal reached -> finish & display time + score result
    if (this.player.distance >= GAME_CONFIG.world.goalDistance) {
      this.finishRun();
    }
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.player.resize(w / h);
    this.renderer.setSize(w, h);
    this.postProcessing.resize(w, h);
    this.wetVision.resize();
  };

  private readonly handlePointerUnlock = (): void => {
    this.sound.unlock();
  };

  private readonly handleWindowBlur = (): void => {
    this.sound.setPaused(true);
  };

  private readonly handleWindowFocus = (): void => {
    if (!document.hidden) {
      this.lastTimeMs = performance.now();
      this.accumulator = 0;
      this.sound.setPaused(false);
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.sound.setPaused(true);
    } else {
      this.lastTimeMs = performance.now();
      this.accumulator = 0;
      this.sound.setPaused(false);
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
