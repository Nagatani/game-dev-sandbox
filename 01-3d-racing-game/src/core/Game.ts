import * as THREE from 'three';
import { createVehicleRig } from '../assets/AssetFactory';
import { SoundEngine } from '../audio/SoundEngine';
import { ChaseCamera } from '../camera/ChaseCamera';
import { GAME_CONFIG } from '../config';
import { VehicleEffects } from '../effects/VehicleEffects';
import { createEnvironment, EnvironmentRig } from '../environment/SkyAndLighting';
import { DEFAULT_CIRCUIT_TRACK, TrackData, TrackDefinition } from '../track/TrackData';
import { LapTracker } from '../track/LapTracker';
import { createTrackMesh } from '../track/TrackMesh';
import { createTrackScenery } from '../track/TrackScenery';
import { TrackQuery } from '../track/TrackQuery';
import { GamePhase, GameStateUI } from '../ui/GameStateUI';
import { HUD } from '../ui/HUD';
import { Minimap, MinimapRacer } from '../ui/Minimap';
import { AIController } from '../vehicle/AIController';
import { resolveVehicleCollisions } from '../vehicle/VehicleCollision';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';
import { VehicleVisual } from '../vehicle/VehicleVisual';
import { disposeObject3D } from './Dispose';
import { ControlInput, Input } from './Input';
import { Loop } from './Loop';
import { PostProcessing } from './PostProcessing';
import { loadTrackRecord, saveTrackRecord, TrackRecord } from './Storage';

interface RacerEntry {
  name: string;
  isPlayer: boolean;
  colorHex: string;
  physics: VehiclePhysics;
  visual: VehicleVisual;
  lapTracker: LapTracker;
  ai?: AIController;
  finishOrder: number | null;
}

const NEUTRAL_INPUT: ControlInput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  drift: false,
  reset: false,
};

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly environment: EnvironmentRig;
  private readonly input: Input;
  private readonly loop: Loop;
  private readonly sound: SoundEngine;

  private readonly track: TrackData;
  private readonly trackQuery: TrackQuery;
  private readonly trackMesh: THREE.Group;
  private readonly trackScenery: THREE.Group;
  private readonly racers: RacerEntry[] = [];
  private readonly player: RacerEntry;
  private readonly playerEffects: VehicleEffects;
  private readonly minimapRacers: MinimapRacer[] = [];

  private readonly chaseCamera: ChaseCamera;
  private readonly postProcessing: PostProcessing;
  private readonly hud: HUD;
  private readonly minimap: Minimap;
  private readonly stateUI: GameStateUI;

  private phase: GamePhase = 'TITLE';
  private trackRecord: TrackRecord;
  private elapsedSeconds = 0;
  private raceElapsedSeconds = 0;
  private countdownTimer = 0;
  private lastCountdownInt = -1;
  private goBannerTimer = 0;
  private finishedCount = 0;
  private smoothedFps = 60;

  constructor(
    container: HTMLElement,
    trackDefinition: TrackDefinition = DEFAULT_CIRCUIT_TRACK
  ) {
    const theme = trackDefinition.theme;

    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, GAME_CONFIG.renderer.maxPixelRatio)
    );
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = GAME_CONFIG.renderer.toneMappingExposure;
    container.appendChild(this.renderer.domElement);

    // 2. Track & Coastal Sunset Environment
    this.track = new TrackData(trackDefinition);
    this.trackQuery = new TrackQuery(this.track);
    this.trackRecord = loadTrackRecord(trackDefinition.id);

    this.scene = new THREE.Scene();
    this.environment = createEnvironment(
      this.renderer,
      this.scene,
      theme,
      this.track.center,
      this.track.boundingRadius + 40
    );

    const anisotropy = Math.min(
      this.renderer.capabilities.getMaxAnisotropy(),
      GAME_CONFIG.renderer.maxAnisotropy
    );
    this.trackMesh = createTrackMesh(this.track, anisotropy);
    this.trackScenery = createTrackScenery(this.track);
    this.scene.add(this.trackMesh, this.trackScenery);

    // 3. Player + AI Rival Vehicles
    const playerPhysics = new VehiclePhysics(this.track, this.trackQuery);
    const playerRig = createVehicleRig({ bodyColor: 0xe11d48, accentColor: 0xf8fafc });
    const playerVisual = new VehicleVisual(playerRig);
    this.scene.add(playerRig.root);

    this.player = {
      name: 'PLAYER',
      isPlayer: true,
      colorHex: '#ef4444',
      physics: playerPhysics,
      visual: playerVisual,
      lapTracker: new LapTracker(this.track),
      finishOrder: null,
    };
    this.racers.push(this.player);

    GAME_CONFIG.ai.rivals.forEach((rivalCfg, index) => {
      const physics = new VehiclePhysics(this.track, this.trackQuery);
      const rig = createVehicleRig({
        bodyColor: rivalCfg.bodyColor,
        accentColor: rivalCfg.accentColor,
      });
      const visual = new VehicleVisual(rig);
      this.scene.add(rig.root);

      this.racers.push({
        name: rivalCfg.name,
        isPlayer: false,
        colorHex: `#${rivalCfg.bodyColor.toString(16).padStart(6, '0')}`,
        physics,
        visual,
        lapTracker: new LapTracker(this.track),
        ai: new AIController(this.track, {
          name: rivalCfg.name,
          skill: rivalCfg.skill,
          laneOffset: rivalCfg.laneOffset,
          phase: index * 2.1,
        }),
        finishOrder: null,
      });
    });

    for (const r of this.racers) {
      this.minimapRacers.push({
        vehicle: r.physics,
        color: r.colorHex,
        isPlayer: r.isPlayer,
      });
    }

    this.playerEffects = new VehicleEffects();
    this.scene.add(this.playerEffects.group);

    // 4. Camera, Post-Processing, Audio & UI
    this.chaseCamera = new ChaseCamera(window.innerWidth / window.innerHeight);
    this.postProcessing = new PostProcessing(
      this.renderer,
      this.scene,
      this.chaseCamera.camera
    );

    this.sound = new SoundEngine();
    this.hud = new HUD(() => {
      this.sound.unlock();
      const muted = this.sound.toggleMute();
      this.hud.setMutedState(muted);
    }, this.sound.isMuted());

    this.minimap = new Minimap(this.track);
    this.stateUI = new GameStateUI(
      trackDefinition.name,
      () => this.beginCountdown(),
      () => this.beginCountdown()
    );

    // Place cars on the starting grid & enter TITLE screen
    this.placeGrid();
    this.stateUI.setPhase('TITLE', this.trackRecord);

    // 5. Input & Loop
    this.input = new Input();
    this.loop = new Loop(
      GAME_CONFIG.loop.fixedTimeStep,
      GAME_CONFIG.loop.maxFrameDelta,
      this.onFixedUpdate,
      this.onRender
    );

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleGlobalKeyDown);
    window.addEventListener('pointerdown', this.handlePointerUnlock);
  }

  public start(): void {
    this.loop.start();
  }

  public dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.sound.dispose();
    this.hud.dispose();
    this.stateUI.dispose();
    this.playerEffects.dispose();
    this.postProcessing.dispose();
    this.environment.dispose();

    disposeObject3D(this.trackMesh);
    disposeObject3D(this.trackScenery);
    for (const r of this.racers) {
      disposeObject3D(r.visual.rig.root);
    }

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleGlobalKeyDown);
    window.removeEventListener('pointerdown', this.handlePointerUnlock);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private placeGrid(): void {
    const total = this.racers.length;
    const rowSpacing = GAME_CONFIG.race.gridRowSpacing;
    const latOffset = GAME_CONFIG.race.gridLateralOffset;
    this.finishedCount = 0;

    // Place AI cars ahead and player at the back of the 2x2 grid for exciting overtakes
    const orderedGrid = [...this.racers.slice(1), this.player];

    orderedGrid.forEach((racer, slot) => {
      const distBehindStart = 8 + slot * (rowSpacing * 0.65);
      const progressOffset = 1 - distBehindStart / this.track.totalLength;
      const side = slot % 2 === 0 ? -latOffset : latOffset;

      const spawn = this.track.getSpawnTransform(side, progressOffset);
      racer.physics.placeAt(spawn.position, spawn.heading, spawn.normal);
      racer.visual.snap(racer.physics);
      racer.lapTracker.reset(racer.physics.lastQuery?.progress ?? progressOffset);
      racer.finishOrder = null;
    });

    this.playerEffects.resetTrails();
    this.chaseCamera.snapTo(this.player.physics);
    this.hud.hideWrongWay();
    void total;
  }

  private beginCountdown(): void {
    this.sound.unlock();
    this.placeGrid();

    this.phase = 'COUNTDOWN';
    this.raceElapsedSeconds = 0;
    this.countdownTimer = GAME_CONFIG.race.countdownSeconds;
    this.lastCountdownInt = Math.ceil(this.countdownTimer) + 1;
    this.goBannerTimer = 0;

    this.stateUI.setPhase('COUNTDOWN');
  }

  private computePlayerRank(): number {
    const playerScore = this.getRankingScore(this.player);
    let rank = 1;
    for (const r of this.racers) {
      if (r.isPlayer) continue;
      if (this.getRankingScore(r) > playerScore) {
        rank++;
      }
    }
    return rank;
  }

  private getRankingScore(racer: RacerEntry): number {
    if (racer.finishOrder !== null) {
      // Finished racers always rank strictly by finish order ahead of unfinished racers
      return 1000 - racer.finishOrder;
    }
    return racer.lapTracker.getState().raceProgress;
  }

  private readonly onFixedUpdate = (fixedDt: number): void => {
    if (this.phase === 'TITLE') {
      return;
    }

    if (this.phase === 'COUNTDOWN') {
      // Consume queued reset inputs during countdown
      this.input.sample();

      this.countdownTimer -= fixedDt;
      const countInt = Math.ceil(this.countdownTimer);
      if (countInt > 0 && countInt !== this.lastCountdownInt) {
        this.lastCountdownInt = countInt;
        this.stateUI.showCountdown(String(countInt), false);
        this.sound.playCountdownBeep(false);
      }

      if (this.countdownTimer <= 0) {
        this.phase = 'RACING';
        this.goBannerTimer = 0.85;
        this.stateUI.showCountdown('GO!', true);
        this.sound.playCountdownBeep(true);
      }
      return;
    }

    if (this.goBannerTimer > 0) {
      this.goBannerTimer = Math.max(0, this.goBannerTimer - fixedDt);
      if (this.goBannerTimer === 0) {
        this.stateUI.showCountdown(null);
      }
    }

    this.raceElapsedSeconds += fixedDt;

    // 1. Step player vehicle (or gentle cruise after finishing)
    const playerControl =
      this.phase === 'RACING' ? this.input.sample() : NEUTRAL_INPUT;
    const wasReset = playerControl.reset;

    this.player.physics.step(playerControl, fixedDt);
    const playerLap = this.player.lapTracker.update(
      this.player.physics,
      fixedDt,
      this.phase === 'RACING'
    );

    if (wasReset) {
      this.player.visual.snap(this.player.physics);
      this.chaseCamera.snapTo(this.player.physics);
      this.playerEffects.resetTrails();
    }

    // 2. Step AI rival vehicles
    for (const racer of this.racers) {
      if (racer.isPlayer || !racer.ai) continue;
      const aiState = racer.lapTracker.getState();
      const aiInput = racer.ai.computeInput(
        racer.physics,
        aiState.raceProgress,
        playerLap.raceProgress,
        this.raceElapsedSeconds
      );
      racer.physics.step(aiInput, fixedDt);
      const updatedAiLap = racer.lapTracker.update(racer.physics, fixedDt, true);

      if (
        racer.finishOrder === null &&
        updatedAiLap.lap > GAME_CONFIG.race.totalLaps
      ) {
        this.finishedCount++;
        racer.finishOrder = this.finishedCount;
      }
    }

    // 3. Car-to-car collisions & impact sound
    const carImpact = resolveVehicleCollisions(this.racers.map((r) => r.physics));
    const maxImpact = Math.max(this.player.physics.lastWallImpact, carImpact);
    if (this.phase === 'RACING' && maxImpact > 1.8) {
      this.sound.playImpact(maxImpact);
    }

    // 4. Lap completion & race finish handling for player
    if (this.phase === 'RACING' && playerLap.justCompletedLap) {
      if (playerLap.lap > GAME_CONFIG.race.totalLaps) {
        this.finishedCount++;
        this.player.finishOrder = this.finishedCount;
        this.finishRace();
      } else {
        this.sound.playLapChime(playerLap.lap === GAME_CONFIG.race.totalLaps);
      }
    }
  };

  private finishRace(): void {
    this.phase = 'RESULT';
    this.stateUI.showCountdown(null);
    this.hud.hideWrongWay();
    this.sound.playFinishFanfare();

    const lapState = this.player.lapTracker.getState();
    const saved = saveTrackRecord(
      this.track.definition.id,
      lapState.bestLapTime,
      lapState.totalRaceTime
    );
    this.trackRecord = saved.record;

    this.stateUI.setPhase('RESULT', this.trackRecord);
    this.stateUI.showResult({
      rank: this.player.finishOrder ?? this.computePlayerRank(),
      totalRacers: this.racers.length,
      totalTime: lapState.totalRaceTime,
      lapTimes: lapState.lapTimes,
      bestLapTime: lapState.bestLapTime,
      savedRecord: saved.record,
      isNewBestLap: saved.isNewBestLap,
      isNewBestTotal: saved.isNewBestTotal,
    });
  }

  private readonly onRender = (_alpha: number, frameDt: number): void => {
    const dt = frameDt > 0 ? frameDt : GAME_CONFIG.loop.fixedTimeStep;
    this.elapsedSeconds += dt;

    const instantFps = 1 / dt;
    this.smoothedFps = THREE.MathUtils.lerp(this.smoothedFps, instantFps, 0.1);

    for (const racer of this.racers) {
      racer.visual.sync(racer.physics, dt);
    }

    if (this.phase === 'TITLE') {
      this.chaseCamera.updateTitleOrbit(this.track, this.elapsedSeconds);
      this.environment.update(this.chaseCamera.camera.position, this.elapsedSeconds);
      this.sound.update(this.player.physics, false);
    } else {
      this.playerEffects.update(this.player.physics, dt);
      this.chaseCamera.update(this.player.physics, dt, this.trackQuery);
      this.environment.update(this.player.physics.position, this.elapsedSeconds);

      const isDrivingAudio = this.phase === 'RACING' || this.phase === 'COUNTDOWN';
      this.sound.update(this.player.physics, isDrivingAudio);

      if (this.phase === 'COUNTDOWN' || this.phase === 'RACING') {
        const rank = this.computePlayerRank();
        this.hud.update(
          this.player.physics,
          this.player.lapTracker.getState(),
          rank,
          this.racers.length,
          this.trackRecord.bestLapTime,
          this.smoothedFps,
          this.phase === 'RACING'
        );
        this.minimap.update(this.minimapRacers);
      }
    }

    this.postProcessing.render(dt);
  };

  private readonly handleResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.chaseCamera.resize(width / height);
    this.renderer.setSize(width, height);
    this.postProcessing.resize(width, height);
  };

  private readonly handlePointerUnlock = (): void => {
    this.sound.unlock();
  };

  private readonly handleGlobalKeyDown = (event: KeyboardEvent): void => {
    this.sound.unlock();

    if (event.repeat) return;

    if (event.code === 'KeyM') {
      const muted = this.sound.toggleMute();
      this.hud.setMutedState(muted);
      return;
    }

    if (this.phase === 'TITLE' && (event.code === 'Enter' || event.code === 'Space')) {
      event.preventDefault();
      this.beginCountdown();
      return;
    }

    if (this.phase === 'RESULT' && (event.code === 'Enter' || event.code === 'KeyR' || event.code === 'Space')) {
      event.preventDefault();
      this.beginCountdown();
    }
  };
}
