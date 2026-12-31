import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import { GAME_CONFIG } from '../config';
import { ApproachingPedestrianCue, PedestrianManager } from '../entities/PedestrianManager';
import { ApproachingCarCue, TrafficManager } from '../entities/TrafficManager';
import { PlayerUmbrella } from '../player/PlayerUmbrella';
import { UmbrellaSkinId } from '../player/UmbrellaSkins';
import { GamePhase, HUD } from '../ui/HUD';
import { WetVisionOverlay } from '../ui/WetVisionOverlay';
import { RainSystem } from '../vfx/RainSystem';
import { SidewalkWorld } from '../world/SidewalkWorld';
import { disposeObject3D } from './Dispose';
import { Input } from './Input';
import { PostProcessing } from './PostProcessing';
import {
  commitRunToProfile,
  GameMode,
  loadProfile,
  PlayerProfile,
  RankGrade,
  unlockOrEquipSkin,
} from './Storage';

/**
 * Rainy-Night Time, Storm & Endless Action Game Loop:
 * - Standard (300m Last Train Dash), Storm (300m Typhoon Gusts 1.35x), Endless (Wetness 100% survival)
 * - Progressive walking speed + Smart Pass / Guard speed surge & 3D rim sparkles
 * - Persistent progression: Daily Missions, 雨粒 currency, Commuter Titles, and 6 unlockable umbrella skins
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly sceneFog: THREE.FogExp2;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly dirLight: THREE.DirectionalLight;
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
  private selectedMode: GameMode = 'standard';
  private profile: PlayerProfile;

  private runElapsedTime = 0;
  private umbrellaHits = 0;
  private bodyHits = 0;
  private splashHits = 0;
  private combo = 0;
  private maxCombo = 0;
  private smartCount = 0;
  private guardCount = 0;
  private mirrorCount = 0;
  private bonusScore = 0;
  private penaltyScore = 0;
  private hitCooldown = 0;
  private splashWarningActive = false;
  private splashWarningUrgency = 0;
  private approachingPedestrians: ApproachingPedestrianCue[] = [];
  private approachingCars: ApproachingCarCue[] = [];

  // Storm gusts, lightning & milestone tracking
  private windForceX = 0;
  private windGustTimer = 5.5;
  private windGustRemaining = 0;
  private windGustDir = 1;
  private lightningTimer = 9.0;
  private lightningFlash = 0;
  private nextMilestoneDist = 100;
  private departureBellPlayed = false;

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
    this.sceneFog = new THREE.FogExp2(0x111d33, 0.021);
    this.scene.fog = this.sceneFog;

    this.hemiLight = new THREE.HemisphereLight(0x6e95d1, 0x1b2436, 0.88);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffd7a3, 0.72);
    this.dirLight.position.set(10, 18, 12);
    this.scene.add(this.dirLight);

    // 3. Load persistent player profile
    this.profile = loadProfile();

    // 4. World, Player, Entities & VFX
    const anisotropy = Math.min(
      this.renderer.capabilities.getMaxAnisotropy(),
      GAME_CONFIG.renderer.maxAnisotropy
    );
    this.world = new SidewalkWorld(this.renderer, anisotropy);
    this.scene.environment = this.world.envMap;
    this.scene.add(this.world.group);

    this.player = new PlayerUmbrella(
      window.innerWidth / window.innerHeight,
      this.profile.equippedSkin
    );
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

    // 5. Input, Audio, WetVision & HUD
    this.input = new Input();
    this.sound = new SoundEngine();
    this.wetVision = new WetVisionOverlay();
    this.hud = new HUD(
      {
        onStart: () => this.startRun(),
        onRetry: () => this.startRun(),
        onToggleMute: () => {
          this.sound.unlock();
          const muted = this.sound.toggleMute();
          this.hud.setMutedState(muted);
        },
        onPause: () => this.pauseRun(),
        onResume: () => this.resumeRun(),
        onReturnToTitle: () => this.enterTitle(),
        onSelectMode: (mode) => this.selectMode(mode),
        onSelectSkin: (skinId) => this.handleSelectSkin(skinId),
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

  private applyAtmosphere(isStorm: boolean, lightningFlash = 0): void {
    this.world.setStormAtmosphere(isStorm, lightningFlash);
    const baseFogHex = isStorm ? 0x0b1324 : 0x111d33;
    this.sceneFog.color.setHex(baseFogHex).lerp(new THREE.Color(0x94a3b8), lightningFlash * 0.45);
    this.sceneFog.density = isStorm ? 0.0245 : 0.021;
    this.hemiLight.intensity = (isStorm ? 0.76 : 0.88) + lightningFlash * 1.15;
    this.dirLight.intensity = (isStorm ? 0.56 : 0.72) + lightningFlash * 1.65;
  }

  private selectMode(mode: GameMode): void {
    this.selectedMode = mode;
    this.applyAtmosphere(mode === 'storm', 0);
    this.hud.renderTitleMeta(this.profile, this.selectedMode);
  }

  private handleSelectSkin(skinId: UmbrellaSkinId): void {
    const res = unlockOrEquipSkin(skinId);
    this.profile = res.profile;
    if (res.changed) {
      this.player.applySkin(this.profile.equippedSkin);
      if (res.unlockedNow) {
        this.sound.unlock();
        this.sound.playMissionClearFanfare();
      }
      this.hud.renderTitleMeta(this.profile, this.selectedMode);
    }
  }

  private enterTitle(): void {
    this.phase = 'TITLE';
    this.profile = loadProfile();
    this.sound.setPaused(false);
    this.windForceX = 0;
    this.windGustRemaining = 0;
    this.lightningFlash = 0;
    this.nextMilestoneDist = 100;
    this.departureBellPlayed = false;
    this.world.setEndlessMode(false);
    this.applyAtmosphere(this.selectedMode === 'storm', 0);
    this.player.reset();
    this.player.umbrellaGroup.visible = false;
    this.pedestrians.reset();
    this.traffic.reset();
    this.wetVision.clear();
    this.hud.setPhase('TITLE', this.profile, this.selectedMode);
  }

  private pauseRun(): void {
    if (this.phase !== 'PLAYING') return;
    this.phase = 'PAUSED';
    this.sound.setPaused(true);
    this.hud.setPhase('PAUSED', this.profile, this.selectedMode);
  }

  private resumeRun(): void {
    if (this.phase !== 'PAUSED') return;
    this.phase = 'PLAYING';
    this.lastTimeMs = performance.now();
    this.accumulator = 0;
    this.sound.setPaused(false);
    this.hud.setPhase('PLAYING', this.profile, this.selectedMode);
  }

  private startRun(): void {
    this.sound.unlock();
    this.sound.setPaused(false);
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
    this.mirrorCount = 0;
    this.bonusScore = 0;
    this.penaltyScore = 0;
    this.hitCooldown = 0;
    this.splashWarningActive = false;
    this.splashWarningUrgency = 0;
    this.approachingPedestrians = [];
    this.approachingCars = [];
    this.windForceX = 0;
    this.windGustTimer = 5.0;
    this.windGustRemaining = 0;
    this.lightningTimer = 7.5;
    this.lightningFlash = 0;
    this.nextMilestoneDist = 100;
    this.departureBellPlayed = false;

    this.world.setEndlessMode(this.selectedMode === 'endless');
    this.applyAtmosphere(this.selectedMode === 'storm', 0);

    this.player.reset();
    this.player.applySkin(this.profile.equippedSkin);
    this.player.umbrellaGroup.visible = true;
    this.pedestrians.reset();
    this.traffic.reset();
    this.wetVision.clear();
    this.hud.setPhase('PLAYING', this.profile, this.selectedMode);
  }

  private getTargetTimeSec(): number {
    return this.selectedMode === 'storm'
      ? GAME_CONFIG.scoring.stormTargetClearTimeSec
      : GAME_CONFIG.scoring.targetClearTimeSec;
  }

  private computeLiveScore(): number {
    const dryPoints = Math.round(
      this.player.dryDistance * GAME_CONFIG.scoring.dryDistancePointsPerMeter
    );
    const mult = GAME_CONFIG.modes[this.selectedMode].scoreMultiplier;
    return Math.max(0, Math.round((dryPoints + this.bonusScore) * mult - this.penaltyScore));
  }

  private finishRun(reachedGoal: boolean): void {
    this.phase = 'RESULT';
    this.splashWarningActive = false;
    this.splashWarningUrgency = 0;
    this.approachingPedestrians = [];
    this.approachingCars = [];
    this.windForceX = 0;
    this.lightningFlash = 0;
    this.applyAtmosphere(this.selectedMode === 'storm', 0);
    this.player.rimAlertLevel = 0;
    this.wetVision.clear();
    if (reachedGoal || this.player.distance >= 300) {
      this.sound.playStationClearJingle();
    } else {
      this.sound.playMilestoneChime();
    }

    const sCfg = GAME_CONFIG.scoring;
    const targetTimeSec = this.getTargetTimeSec();
    const mult = GAME_CONFIG.modes[this.selectedMode].scoreMultiplier;

    let timeBonus = 0;
    let wetnessPenalty = 0;
    if (this.selectedMode !== 'endless') {
      const savedSec = Math.max(0, targetTimeSec - this.runElapsedTime);
      timeBonus = Math.round(savedSec * sCfg.timeBonusPerSecSaved * mult);
      wetnessPenalty = Math.round(this.player.wetness * sCfg.wetnessPenaltyPerPercent);
    }

    const carSplashPenalty = this.splashHits * sCfg.carSplashPointPenalty;
    const hitPenalty =
      this.umbrellaHits * sCfg.umbrellaHitPenalty +
      this.bodyHits * sCfg.bodyHitPenalty;
    const finalScore = Math.max(0, this.computeLiveScore() + timeBonus - wetnessPenalty);

    const rank = this.computeRank(finalScore);
    const outcome = commitRunToProfile({
      mode: this.selectedMode,
      score: finalScore,
      clearTimeSec: this.runElapsedTime,
      distance: this.player.distance,
      rank,
      maxCombo: this.maxCombo,
      smartCount: this.smartCount,
      guardCount: this.guardCount,
      mirrorCount: this.mirrorCount,
      bodyHits: this.bodyHits,
      wetness: this.player.wetness,
      reachedGoal,
    });
    this.profile = outcome.profile;

    if (
      outcome.newlyCompletedMissions.length > 0 ||
      outcome.newlyUnlockedSkins.length > 0
    ) {
      this.sound.playMissionClearFanfare();
    }

    this.hud.setPhase('RESULT', this.profile, this.selectedMode);
    this.hud.showResult({
      mode: this.selectedMode,
      reachedGoal,
      clearTimeSec: this.runElapsedTime,
      targetTimeSec,
      distance: this.player.distance,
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
      isNewBestScore: outcome.isNewBestScore,
      isNewBestTime: outcome.isNewBestTime,
      isNewBestDistance: outcome.isNewBestDistance,
      earnedShizuku: outcome.earnedShizuku,
      missionBonusShizuku: outcome.missionBonusShizuku,
      streakBonusShizuku: outcome.streakBonusShizuku,
      newlyCompletedMissions: outcome.newlyCompletedMissions,
      newlyUnlockedSkins: outcome.newlyUnlockedSkins,
      profile: outcome.profile,
    });
  }

  private computeRank(score: number): RankGrade {
    const t = GAME_CONFIG.scoring.rankThresholds;
    if (score >= t.SPlus) return 'S+';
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

    if (this.phase !== 'PAUSED') {
      const fixedDt = GAME_CONFIG.loop.fixedTimeStep;
      this.accumulator += frameDt;
      while (this.accumulator >= fixedDt) {
        this.fixedUpdate(fixedDt);
        this.accumulator -= fixedDt;
      }
    }

    const isStorm = this.selectedMode === 'storm';
    const stormIntensity = isStorm ? 1 : 0;

    if (this.phase === 'TITLE') {
      this.updateTitleCamera();
    } else if (this.phase === 'PLAYING') {
      this.wetVision.update(this.player.wetness, frameDt);
      const modeRec = this.profile.records[this.selectedMode];
      this.hud.update(
        {
          mode: this.selectedMode,
          elapsedTime: this.runElapsedTime,
          targetTimeSec: this.getTargetTimeSec(),
          pbTimeSec: modeRec.bestTimeSec,
          pbDistance: modeRec.bestDistance,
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
          windForceX: this.windForceX,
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
    if (this.phase !== 'PAUSED') {
      this.rain.update(focusX, focusZ, frameDt, this.windForceX, stormIntensity);
      this.sound.updateAmbience(
        this.phase === 'PLAYING',
        this.player.shrinkAmount,
        Math.abs(this.player.tiltRad),
        this.splashWarningUrgency,
        frameDt,
        this.windForceX,
        stormIntensity
      );
    }

    this.postProcessing.render(frameDt);
  };

  private updateTitleCamera(): void {
    const swayX = Math.sin(this.elapsedSeconds * 0.35) * 0.35;
    const bobY = Math.sin(this.elapsedSeconds * 0.7) * 0.05;
    this.player.camera.position.set(swayX, 2.05 + bobY, -4);
    this.player.camera.lookAt(0.25, 1.45, -34);
  }

  private updateStormWeather(dt: number): void {
    if (this.selectedMode !== 'storm') {
      this.windForceX = 0;
      return;
    }

    // Periodic crosswind gusts that push the umbrella & slant rain
    if (this.windGustRemaining > 0) {
      this.windGustRemaining = Math.max(0, this.windGustRemaining - dt);
      const targetWind = this.windGustDir * 0.92;
      this.windForceX = THREE.MathUtils.lerp(
        this.windForceX,
        targetWind,
        1 - Math.exp(-3.2 * dt)
      );
    } else {
      this.windForceX = THREE.MathUtils.lerp(this.windForceX, 0, 1 - Math.exp(-2.8 * dt));
      this.windGustTimer -= dt;
      if (this.windGustTimer <= 0) {
        this.windGustDir = Math.random() < 0.5 ? -1 : 1;
        this.windGustRemaining = 3.2 + Math.random() * 1.8;
        this.windGustTimer = 5.5 + Math.random() * 4.5;
      }
    }

    // Occasional atmospheric distant lightning flash + thunder rumble
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.8);
      this.applyAtmosphere(true, this.lightningFlash);
    } else {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 1.0;
        this.lightningTimer = 11 + Math.random() * 9;
        this.applyAtmosphere(true, 1.0);
        this.sound.playDistantThunder();
      }
    }
  }

  private checkMilestones(): void {
    if (this.selectedMode === 'endless') {
      if (this.player.distance >= this.nextMilestoneDist) {
        this.hud.showMilestoneFeedback(`${this.nextMilestoneDist}m 突破！`);
        this.sound.playMilestoneChime();
        this.nextMilestoneDist += 100;
      }
      return;
    }

    const goal = GAME_CONFIG.world.goalDistance;
    if (!this.departureBellPlayed && this.player.distance >= goal - 60) {
      this.departureBellPlayed = true;
      this.sound.playStationDepartureBell();
    }

    if (this.nextMilestoneDist === 100 && this.player.distance >= 100) {
      this.hud.showMilestoneFeedback('100m 通過！ 駅まであと 200m');
      this.sound.playMilestoneChime();
      this.nextMilestoneDist = 200;
    } else if (this.nextMilestoneDist === 200 && this.player.distance >= 200) {
      this.hud.showMilestoneFeedback('200m 通過！ 駅まであと 100m');
      this.sound.playMilestoneChime();
      this.nextMilestoneDist = 250;
    } else if (this.nextMilestoneDist === 250 && this.player.distance >= 250) {
      this.hud.showMilestoneFeedback('あと 50m！ 改札までラストスパート！');
      this.sound.playMilestoneChime();
      this.nextMilestoneDist = 9999;
    }
  }

  private fixedUpdate(dt: number): void {
    const inputState = this.input.sample();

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

    this.updateStormWeather(dt);
    this.player.step(inputState, dt, this.windForceX);
    this.checkMilestones();

    if (this.player.justBumpedWall) {
      this.hud.showWallScrapeFeedback();
      this.sound.playWallScrape();
    } else if (this.player.justBumpedPole) {
      this.hud.showPoleBumpFeedback();
      this.sound.playPoleClank();
    }

    const playerCollider = this.player.getCollider();
    const isEndless = this.selectedMode === 'endless';
    const allowSpawn =
      isEndless || this.player.distance < GAME_CONFIG.world.goalDistance - 24;

    const modeCfg = GAME_CONFIG.modes[this.selectedMode];
    const endlessRamp = isEndless ? Math.min(0.65, this.player.distance / 800) : 0;
    const pedSpawnMult = modeCfg.pedestrianRateMultiplier + endlessRamp;

    // 1. Update oncoming pedestrians
    const { events, nearestUmbrellaClearance, approaching } = this.pedestrians.step(
      this.player.x,
      this.player.lateralVel,
      this.player.z,
      this.player.distance,
      playerCollider,
      dt,
      allowSpawn,
      pedSpawnMult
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
        this.player.triggerRimSparkle(0xef4444, 16);
        this.hud.showBodyHitFeedback(sCfg.bodyHitPenalty);
        this.sound.playBodyBump();
      } else if (ev.type === 'umbrella_hit' && this.hitCooldown <= 0) {
        this.umbrellaHits++;
        this.combo = 0;
        this.penaltyScore += sCfg.umbrellaHitPenalty;
        this.hitCooldown = colCfg.hitInvulnerabilitySeconds;
        this.player.triggerBumpRecoil(ev.pedestrianX, 'umbrella');
        this.player.triggerRimSparkle(0xf97316, 12);
        this.hud.showUmbrellaHitFeedback(sCfg.umbrellaHitPenalty);
        this.sound.playUmbrellaBump();
      } else if (ev.type === 'mirror_start') {
        this.hud.showMirrorStartFeedback();
      } else if (ev.type === 'mirror_dodge') {
        this.combo++;
        this.mirrorCount++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.smartCount++;
        const pts = sCfg.awkwardMirrorDodgePoints + this.combo * sCfg.comboStepPoints;
        this.bonusScore += pts;
        this.player.triggerSpeedBoost(sCfg.smartPassSpeedBoost * 1.25);
        this.player.triggerRimSparkle(0xc084fc, 16);
        this.hud.showMirrorDodgeFeedback(pts);
        this.sound.playSmartPass(this.combo + 1);
      } else if (ev.type === 'smart') {
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.smartCount++;
        this.bonusScore += sCfg.smartPassPoints + this.combo * sCfg.comboStepPoints;
        this.player.triggerSpeedBoost(sCfg.smartPassSpeedBoost);
        this.player.triggerRimSparkle(0x38bdf8, 12);
        this.hud.showSmartFeedback(this.combo);
        this.sound.playSmartPass(this.combo);
      }
    }

    // 2. Update roadway traffic & puddle splash hazard
    const trafficRes = this.traffic.step(
      this.player,
      dt,
      allowSpawn && this.player.distance > 20,
      modeCfg.trafficIntervalMultiplier
    );
    this.splashWarningActive = trafficRes.warningActive;
    this.splashWarningUrgency = trafficRes.warningUrgency;
    this.approachingCars = trafficRes.approachingCars;

    if (trafficRes.splashEvent === 'guard') {
      this.guardCount++;
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.bonusScore += sCfg.splashGuardPoints + this.combo * sCfg.comboStepPoints;
      this.player.triggerSpeedBoost(sCfg.splashGuardSpeedBoost);
      this.player.triggerRimSparkle(0x34d399, 18);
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
      this.player.triggerRimSparkle(0x38bdf8, 20);
      this.hud.showSplashSoakedFeedback(
        sCfg.carSplashPointPenalty,
        Math.round(trafficRes.wetnessDelta)
      );
      this.sound.playSplashSoaked();
    }

    // 3. Finish conditions: 300m Goal (Standard / Storm) or 100% Wetness (Endless)
    if (isEndless) {
      if (this.player.wetness >= GAME_CONFIG.wetness.maxWetness) {
        this.finishRun(false);
      }
    } else if (this.player.distance >= GAME_CONFIG.world.goalDistance) {
      this.finishRun(true);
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
    if (!document.hidden && this.phase !== 'PAUSED') {
      this.lastTimeMs = performance.now();
      this.accumulator = 0;
      this.sound.setPaused(false);
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.sound.setPaused(true);
    } else if (this.phase !== 'PAUSED') {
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

    if (event.code === 'KeyR') {
      if (this.phase === 'PLAYING' || this.phase === 'PAUSED' || this.phase === 'RESULT') {
        event.preventDefault();
        this.startRun();
        return;
      }
    }

    if (event.code === 'Escape' || event.code === 'KeyP') {
      if (this.phase === 'TITLE' && this.hud.isWardrobeOpen()) {
        event.preventDefault();
        this.hud.closeWardrobe();
        return;
      }
      if (this.phase === 'PLAYING') {
        event.preventDefault();
        this.pauseRun();
        return;
      }
      if (this.phase === 'PAUSED') {
        event.preventDefault();
        this.resumeRun();
        return;
      }
    }

    if (
      this.phase === 'TITLE' &&
      !this.hud.isWardrobeOpen() &&
      (event.code === 'Space' || event.code === 'Enter')
    ) {
      event.preventDefault();
      this.startRun();
    } else if (this.phase === 'RESULT' && (event.code === 'Enter' || event.code === 'Space')) {
      event.preventDefault();
      this.startRun();
    }
  };
}
