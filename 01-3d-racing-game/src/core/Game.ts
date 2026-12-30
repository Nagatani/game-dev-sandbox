import * as THREE from 'three';
import { createVehicleRig } from '../assets/AssetFactory';
import { ChaseCamera } from '../camera/ChaseCamera';
import { GAME_CONFIG } from '../config';
import { DEFAULT_CIRCUIT_TRACK, TrackData, TrackDefinition } from '../track/TrackData';
import { createTrackMesh } from '../track/TrackMesh';
import { TrackQuery } from '../track/TrackQuery';
import { HUD } from '../ui/HUD';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';
import { VehicleVisual } from '../vehicle/VehicleVisual';
import { Input } from './Input';
import { Loop } from './Loop';

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly input: Input;
  private readonly loop: Loop;

  private readonly track: TrackData;
  private readonly trackQuery: TrackQuery;
  private readonly vehiclePhysics: VehiclePhysics;
  private readonly vehicleVisual: VehicleVisual;
  private readonly chaseCamera: ChaseCamera;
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
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    // 2. Scene & Theme Lighting
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(theme.skyColor);
    this.scene.fog = new THREE.Fog(theme.fogColor, theme.fogNear, theme.fogFar);

    const hemiLight = new THREE.HemisphereLight(
      theme.hemiSkyColor,
      theme.hemiGroundColor,
      theme.hemiIntensity
    );
    this.scene.add(hemiLight);

    this.sunLight = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
    this.sunLight.position.set(45, 75, 35);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(
      GAME_CONFIG.renderer.shadowMapSize,
      GAME_CONFIG.renderer.shadowMapSize
    );
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    const shadowExtent = 65;
    this.sunLight.shadow.camera.left = -shadowExtent;
    this.sunLight.shadow.camera.right = shadowExtent;
    this.sunLight.shadow.camera.top = shadowExtent;
    this.sunLight.shadow.camera.bottom = -shadowExtent;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // 3. Track
    this.track = new TrackData(trackDefinition);
    this.trackQuery = new TrackQuery(this.track);
    const trackMesh = createTrackMesh(this.track);
    this.scene.add(trackMesh);

    // 4. Player Vehicle
    this.vehiclePhysics = new VehiclePhysics(this.track, this.trackQuery);
    const rig = createVehicleRig({ bodyColor: 0xe11d48, accentColor: 0xf8fafc });
    this.vehicleVisual = new VehicleVisual(rig);
    this.vehicleVisual.sync(this.vehiclePhysics, GAME_CONFIG.loop.fixedTimeStep);
    this.scene.add(rig.root);

    // 5. Camera & HUD
    this.chaseCamera = new ChaseCamera(window.innerWidth / window.innerHeight);
    this.chaseCamera.snapTo(this.vehiclePhysics);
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
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }

  private readonly onFixedUpdate = (fixedDt: number): void => {
    const control = this.input.sample();
    const wasReset = control.reset;

    this.vehiclePhysics.step(control, fixedDt);

    if (wasReset) {
      this.chaseCamera.snapTo(this.vehiclePhysics);
    }
  };

  private readonly onRender = (_alpha: number, frameDt: number): void => {
    const dt = frameDt > 0 ? frameDt : GAME_CONFIG.loop.fixedTimeStep;
    this.vehicleVisual.sync(this.vehiclePhysics, dt);
    this.chaseCamera.update(this.vehiclePhysics, dt);

    // Keep directional shadow frustum centered near the player vehicle
    const pos = this.vehiclePhysics.position;
    this.sunLight.position.set(pos.x + 45, 75, pos.z + 35);
    this.sunLight.target.position.set(pos.x, 0, pos.z);
    this.sunLight.target.updateMatrixWorld();

    this.hud.update(this.vehiclePhysics);
    this.renderer.render(this.scene, this.chaseCamera.camera);
  };

  private readonly handleResize = (): void => {
    this.chaseCamera.resize(window.innerWidth / window.innerHeight);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}
