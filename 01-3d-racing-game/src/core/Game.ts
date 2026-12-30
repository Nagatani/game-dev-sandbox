import * as THREE from 'three';
import { createVehicleRig } from '../assets/AssetFactory';
import { SoundEngine } from '../audio/SoundEngine';
import { ChaseCamera } from '../camera/ChaseCamera';
import { GAME_CONFIG } from '../config';
import { VehicleEffects } from '../effects/VehicleEffects';
import { WeatherEffects } from '../effects/WeatherEffects';
import {
  pickTimeOfDay,
  pickWeather,
  resolveAtmosphere,
  ResolvedAtmosphere,
  TimeOfDay,
  WeatherType,
} from '../environment/Atmosphere';
import { createEnvironment, EnvironmentRig } from '../environment/SkyAndLighting';
import {
  CourseMetadata,
  getCourseById,
  pickRandomCourse,
  TRACK_CATALOG,
} from '../track/TrackCatalog';
import { TrackData } from '../track/TrackData';
import { LapTracker } from '../track/LapTracker';
import { createTrackMesh } from '../track/TrackMesh';
import { createTrackScenery } from '../track/TrackScenery';
import { TrackQuery } from '../track/TrackQuery';
import {
  formatAtmosphereLabel,
  GamePhase,
  GameStateUI,
  RaceSelection,
} from '../ui/GameStateUI';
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
  skill: number;
  laneOffset: number;
  phase: number;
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
  private readonly input: Input;
  private readonly loop: Loop;
  private readonly sound: SoundEngine;

  private activeCourse: CourseMetadata = TRACK_CATALOG[0];
  private activeAtmosphere!: ResolvedAtmosphere;
  private environment!: EnvironmentRig;
  private track!: TrackData;
  private trackQuery!: TrackQuery;
  private trackMesh!: THREE.Group;
  private trackScenery!: THREE.Group;
  private weatherEffects!: WeatherEffects;
  private minimap!: Minimap;

  private readonly racers: RacerEntry[] = [];
  private readonly player: RacerEntry;
  private readonly playerEffects: VehicleEffects;
  private readonly minimapRacers: MinimapRacer[] = [];

  private readonly chaseCamera: ChaseCamera;
  private readonly postProcessing: PostProcessing;
  private readonly hud: HUD;
  private readonly stateUI: GameStateUI;

  private phase: GamePhase = 'TITLE';
  private trackRecord: TrackRecord = { bestLapTime: null, bestTotalTime: null };
  private elapsedSeconds = 0;
  private raceElapsedSeconds = 0;
  private countdownTimer = 0;
  private lastCountdownInt = -1;
  private goBannerTimer = 0;
  private finishedCount = 0;
  private smoothedFps = 60;

  constructor(container: HTMLElement) {
    // 1. Renderer & Scene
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

    this.scene = new THREE.Scene();

    // 2. Camera, Post-Processing, Audio & UI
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

    this.input = new Input((status) => {
      this.stateUI.updateGamepadStatus(status, this.input.getMode());
      this.hud.setControlsHint(this.input.getMode(), status.connected);
    });

    this.stateUI = new GameStateUI(
      this.input.getMode(),
      () => this.startRaceFromSelection(),
      () => this.startRaceFromSelection(),
      () => this.returnToTitle(),
      (selection) => this.previewSelection(selection),
      (mode) => {
        this.input.setMode(mode);
        const status = this.input.getGamepadStatus();
        this.stateUI.updateGamepadStatus(status, mode);
        this.hud.setControlsHint(mode, status.connected);
      }
    );

    const initialPadStatus = this.input.getGamepadStatus();
    this.stateUI.updateGamepadStatus(initialPadStatus, this.input.getMode());
    this.hud.setControlsHint(this.input.getMode(), initialPadStatus.connected);

    // 3. Create reusable VehicleRigs (player + AI rivals)
    const initialTrack = new TrackData(this.activeCourse);
    const initialQuery = new TrackQuery(initialTrack);

    const playerRig = createVehicleRig({ bodyColor: 0xe11d48, accentColor: 0xf8fafc });
    this.scene.add(playerRig.root);
    this.player = {
      name: 'PLAYER',
      isPlayer: true,
      colorHex: '#ef4444',
      skill: 1,
      laneOffset: 0,
      phase: 0,
      physics: new VehiclePhysics(initialTrack, initialQuery),
      visual: new VehicleVisual(playerRig),
      lapTracker: new LapTracker(initialTrack),
      finishOrder: null,
    };
    this.racers.push(this.player);

    GAME_CONFIG.ai.rivals.forEach((rivalCfg, index) => {
      const rig = createVehicleRig({
        bodyColor: rivalCfg.bodyColor,
        accentColor: rivalCfg.accentColor,
      });
      this.scene.add(rig.root);
      this.racers.push({
        name: rivalCfg.name,
        isPlayer: false,
        colorHex: `#${rivalCfg.bodyColor.toString(16).padStart(6, '0')}`,
        skill: rivalCfg.skill,
        laneOffset: rivalCfg.laneOffset,
        phase: index * 2.1,
        physics: new VehiclePhysics(initialTrack, initialQuery),
        visual: new VehicleVisual(rig),
        lapTracker: new LapTracker(initialTrack),
        finishOrder: null,
      });
    });

    this.playerEffects = new VehicleEffects();
    this.scene.add(this.playerEffects.group);

    // 4. Load initial course & atmosphere for the TITLE screen
    const initialSelection = this.stateUI.getSelection();
    this.loadWorld(
      this.resolveCourse(initialSelection.courseOption),
      pickTimeOfDay(initialSelection.timeOption),
      pickWeather(initialSelection.weatherOption)
    );
    this.stateUI.setPhase('TITLE');

    // 5. Loop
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
    this.disposeCurrentWorld();

    for (const r of this.racers) {
      disposeObject3D(r.visual.rig.root);
    }

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleGlobalKeyDown);
    window.removeEventListener('pointerdown', this.handlePointerUnlock);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resolveCourse(option: string): CourseMetadata {
    if (option === 'random') {
      return pickRandomCourse();
    }
    return getCourseById(option);
  }

  private disposeCurrentWorld(): void {
    if (this.environment) {
      this.environment.dispose();
    }
    if (this.trackMesh) {
      this.scene.remove(this.trackMesh);
      disposeObject3D(this.trackMesh);
    }
    if (this.trackScenery) {
      this.scene.remove(this.trackScenery);
      disposeObject3D(this.trackScenery);
    }
    if (this.weatherEffects) {
      this.scene.remove(this.weatherEffects.group);
      this.weatherEffects.dispose();
    }
  }

  private loadWorld(
    course: CourseMetadata,
    timeOfDay: TimeOfDay,
    weather: WeatherType
  ): void {
    this.disposeCurrentWorld();

    this.activeCourse = course;
    this.activeAtmosphere = resolveAtmosphere(course.theme, timeOfDay, weather);
    this.trackRecord = loadTrackRecord(course.id);

    this.track = new TrackData(course);
    this.trackQuery = new TrackQuery(this.track);

    this.environment = createEnvironment(
      this.renderer,
      this.scene,
      this.activeAtmosphere.theme,
      this.track.center,
      this.track.boundingRadius + 40
    );

    const anisotropy = Math.min(
      this.renderer.capabilities.getMaxAnisotropy(),
      GAME_CONFIG.renderer.maxAnisotropy
    );
    this.trackMesh = createTrackMesh(this.track, anisotropy, this.activeAtmosphere);
    this.trackScenery = createTrackScenery(this.track, this.activeAtmosphere);
    this.weatherEffects = new WeatherEffects(weather);
    this.scene.add(this.trackMesh, this.trackScenery, this.weatherEffects.group);

    // Rebind racers to the newly loaded track
    this.minimapRacers.length = 0;
    for (const r of this.racers) {
      r.physics = new VehiclePhysics(this.track, this.trackQuery);
      r.lapTracker = new LapTracker(this.track);
      if (!r.isPlayer) {
        r.ai = new AIController(this.track, {
          name: r.name,
          skill: r.skill,
          laneOffset: r.laneOffset,
          phase: r.phase,
        });
      }
      this.minimapRacers.push({
        vehicle: r.physics,
        color: r.colorHex,
        isPlayer: r.isPlayer,
      });
    }

    this.minimap = new Minimap(this.track);
    this.placeGrid();

    const atmoLabel = formatAtmosphereLabel(timeOfDay, weather);
    this.hud.setCourseMeta(`${course.name} · ${atmoLabel}`);
    this.stateUI.updateTitlePreview(course, timeOfDay, weather, this.trackRecord);
  }

  private previewSelection(selection: RaceSelection): void {
    const course = this.resolveCourse(selection.courseOption);
    const time = pickTimeOfDay(selection.timeOption);
    const weather = pickWeather(selection.weatherOption);
    this.loadWorld(course, time, weather);
  }

  private startRaceFromSelection(): void {
    this.sound.unlock();
    const selection = this.stateUI.getSelection();

    // Re-roll if any option is set to random; otherwise ensure selected world is loaded
    const needsReload =
      selection.courseOption === 'random' ||
      selection.timeOption === 'random' ||
      selection.weatherOption === 'random' ||
      selection.courseOption !== this.activeCourse.id ||
      selection.timeOption !== this.activeAtmosphere.timeOfDay ||
      selection.weatherOption !== this.activeAtmosphere.weather;

    if (needsReload) {
      this.loadWorld(
        this.resolveCourse(selection.courseOption),
        pickTimeOfDay(selection.timeOption),
        pickWeather(selection.weatherOption)
      );
    } else {
      this.placeGrid();
    }

    this.phase = 'COUNTDOWN';
    this.raceElapsedSeconds = 0;
    this.countdownTimer = GAME_CONFIG.race.countdownSeconds;
    this.lastCountdownInt = Math.ceil(this.countdownTimer) + 1;
    this.goBannerTimer = 0;

    this.stateUI.setPhase('COUNTDOWN');
  }

  private returnToTitle(): void {
    this.phase = 'TITLE';
    this.stateUI.showCountdown(null);
    this.hud.hideWrongWay();
    this.placeGrid();
    this.stateUI.updateTitlePreview(
      this.activeCourse,
      this.activeAtmosphere.timeOfDay,
      this.activeAtmosphere.weather,
      this.trackRecord
    );
    this.stateUI.setPhase('TITLE');
  }

  private placeGrid(): void {
    const rowSpacing = GAME_CONFIG.race.gridRowSpacing;
    const latOffset = Math.min(
      GAME_CONFIG.race.gridLateralOffset,
      this.track.halfRoadWidth - 2.6
    );
    this.finishedCount = 0;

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
      return 1000 - racer.finishOrder;
    }
    return racer.lapTracker.getState().raceProgress;
  }

  private readonly onFixedUpdate = (fixedDt: number): void => {
    if (this.phase === 'TITLE') {
      const menu = this.input.sampleMenuActions();
      if (menu.confirm) {
        this.startRaceFromSelection();
      }
      return;
    }

    if (this.phase === 'RESULT') {
      const menu = this.input.sampleMenuActions();
      if (menu.confirm) {
        this.startRaceFromSelection();
        return;
      }
      if (menu.back) {
        this.returnToTitle();
        return;
      }
    }

    if (this.phase === 'COUNTDOWN') {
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

    // 1. Step player vehicle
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

    // 4. Lap completion & race finish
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
      this.activeCourse.id,
      lapState.bestLapTime,
      lapState.totalRaceTime
    );
    this.trackRecord = saved.record;

    this.stateUI.setPhase('RESULT');
    this.stateUI.showResult({
      courseName: this.activeCourse.name,
      atmosphereLabel: formatAtmosphereLabel(
        this.activeAtmosphere.timeOfDay,
        this.activeAtmosphere.weather
      ),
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
      const padStatus = this.input.getGamepadStatus();
      this.stateUI.updateGamepadStatus(padStatus, this.input.getMode());
      this.chaseCamera.updateTitleOrbit(this.track, this.elapsedSeconds);
      this.environment.update(this.chaseCamera.camera.position, this.elapsedSeconds);
      this.weatherEffects.update(this.chaseCamera.camera.position, dt);
      this.sound.update(this.player.physics, false);
    } else {
      this.playerEffects.update(this.player.physics, dt);
      this.chaseCamera.update(this.player.physics, dt, this.trackQuery);
      this.environment.update(this.player.physics.position, this.elapsedSeconds);
      this.weatherEffects.update(this.player.physics.position, dt);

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

    // Avoid hijacking keyboard navigation while a <select> dropdown is focused
    const targetTag = (event.target as HTMLElement | null)?.tagName;
    if (targetTag === 'SELECT') return;

    if (event.code === 'KeyM') {
      const muted = this.sound.toggleMute();
      this.hud.setMutedState(muted);
      return;
    }

    if (this.phase === 'TITLE' && (event.code === 'Enter' || event.code === 'Space')) {
      event.preventDefault();
      this.startRaceFromSelection();
      return;
    }

    if (
      this.phase === 'RESULT' &&
      (event.code === 'Enter' || event.code === 'KeyR' || event.code === 'Space')
    ) {
      event.preventDefault();
      this.startRaceFromSelection();
    }
  };
}
