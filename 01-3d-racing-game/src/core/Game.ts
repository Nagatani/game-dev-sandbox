import * as THREE from 'three';
import { createVehicleRig } from '../assets/AssetFactory';
import { ChaseCamera } from '../camera/ChaseCamera';
import { GAME_CONFIG } from '../config';
import { VehicleEffects } from '../effects/VehicleEffects';
import { createEnvironment, EnvironmentRig } from '../environment/SkyAndLighting';
import { DEFAULT_CIRCUIT_TRACK, TrackData, TrackDefinition } from '../track/TrackData';
import { LapTracker } from '../track/LapTracker';
import { createTrackMesh } from '../track/TrackMesh';
import { createTrackScenery } from '../track/TrackScenery';
import { TrackQuery } from '../track/TrackQuery';
import { HUD } from '../ui/HUD';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';
import { VehicleVisual } from '../vehicle/VehicleVisual';
import { Input } from './Input';
import { Loop } from './Loop';
import { PostProcessing } from './PostProcessing';

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly environment: EnvironmentRig;
  private readonly input: Input;
  private readonly loop: Loop;
  private elapsedSeconds = 0;
  private smoothedFps = 60;

  private readonly track: TrackData;
  private readonly trackQuery: TrackQuery;
  private readonly lapTracker: LapTracker;
  private readonly vehiclePhysics: VehiclePhysics;
  private readonly vehicleVisual: VehicleVisual;
  private readonly vehicleEffects: VehicleEffects;
  private readonly chaseCamera: ChaseCamera;
  private readonly postProcessing: PostProcessing;
  private readonly hud: HUD;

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

    // 2. Track data first so coastal island matches track bounds
    this.track = new TrackData(trackDefinition);
    this.trackQuery = new TrackQuery(this.track);
    this.lapTracker = new LapTracker(this.track);

    // 3. Scene, Sky Dome, PMREM Environment & Sunset Lighting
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
    const trackMesh = createTrackMesh(this.track, anisotropy);
    const trackScenery = createTrackScenery(this.track);
    this.scene.add(trackMesh, trackScenery);

    // 4. Player Vehicle & Visual Effects
    this.vehiclePhysics = new VehiclePhysics(this.track, this.trackQuery);
    const rig = createVehicleRig({ bodyColor: 0xe11d48, accentColor: 0xf8fafc });
    this.vehicleVisual = new VehicleVisual(rig);
    this.vehicleVisual.sync(this.vehiclePhysics, GAME_CONFIG.loop.fixedTimeStep);
    this.scene.add(rig.root);

    this.vehicleEffects = new VehicleEffects();
    this.scene.add(this.vehicleEffects.group);

    // 5. Camera, Post-Processing (Selective Bloom) & HUD
    this.chaseCamera = new ChaseCamera(window.innerWidth / window.innerHeight);
    this.chaseCamera.snapTo(this.vehiclePhysics);
    this.postProcessing = new PostProcessing(
      this.renderer,
      this.scene,
      this.chaseCamera.camera
    );
    this.hud = new HUD(trackDefinition.name);

    // 6. Input & Fixed-Timestep Loop
    this.input = new Input();
    this.loop = new Loop(
      GAME_CONFIG.loop.fixedTimeStep,
      GAME_CONFIG.loop.maxFrameDelta,
      this.onFixedUpdate,
      this.onRender
    );

    window.addEventListener('resize', this.handleResize);
  }

  public start(): void {
    this.loop.start();
  }

  public dispose(): void {
    this.loop.stop();
    this.input.dispose();
    this.vehicleEffects.dispose();
    this.postProcessing.dispose();
    this.environment.dispose();
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }

  private readonly onFixedUpdate = (fixedDt: number): void => {
    const control = this.input.sample();
    const wasReset = control.reset;

    this.vehiclePhysics.step(control, fixedDt);
    this.lapTracker.update(this.vehiclePhysics, fixedDt);

    if (wasReset) {
      this.chaseCamera.snapTo(this.vehiclePhysics);
      this.vehicleEffects.resetTrails();
    }
  };

  private readonly onRender = (_alpha: number, frameDt: number): void => {
    const dt = frameDt > 0 ? frameDt : GAME_CONFIG.loop.fixedTimeStep;
    this.elapsedSeconds += dt;

    const instantFps = 1 / dt;
    this.smoothedFps = THREE.MathUtils.lerp(this.smoothedFps, instantFps, 0.1);

    this.vehicleVisual.sync(this.vehiclePhysics, dt);
    this.vehicleEffects.update(this.vehiclePhysics, dt);
    this.chaseCamera.update(this.vehiclePhysics, dt);
    this.environment.update(this.vehiclePhysics.position, this.elapsedSeconds);

    this.hud.update(this.vehiclePhysics, this.lapTracker.getState(), this.smoothedFps);
    this.postProcessing.render(dt);
  };

  private readonly handleResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.chaseCamera.resize(width / height);
    this.renderer.setSize(width, height);
    this.postProcessing.resize(width, height);
  };
}
