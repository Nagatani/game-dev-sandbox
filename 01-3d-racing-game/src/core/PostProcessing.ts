import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GAME_CONFIG } from '../config';

/**
 * Lightweight selective Bloom wrapper using EffectComposer + UnrealBloomPass.
 * Only high-emissive surfaces (brake lights, street lamps, sun disc, sparks) glow,
 * and it automatically falls back to direct rendering if FPS drops below threshold.
 */
export class PostProcessing {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer | null;
  private readonly bloomPass: UnrealBloomPass | null;

  private bloomActive: boolean;
  private lowFpsTimer = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const cfg = GAME_CONFIG.postProcessing;
    this.bloomActive = cfg.enableBloom;

    if (cfg.enableBloom) {
      const width = window.innerWidth;
      const height = window.innerHeight;

      const composer = new EffectComposer(renderer);
      composer.setPixelRatio(
        Math.min(window.devicePixelRatio, GAME_CONFIG.renderer.maxPixelRatio)
      );
      composer.setSize(width, height);

      const renderPass = new RenderPass(scene, camera);
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        cfg.bloomStrength,
        cfg.bloomRadius,
        cfg.bloomThreshold
      );
      const outputPass = new OutputPass();

      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);

      this.composer = composer;
      this.bloomPass = bloomPass;
    } else {
      this.composer = null;
      this.bloomPass = null;
    }
  }

  public isBloomEnabled(): boolean {
    return this.bloomActive;
  }

  public resize(width: number, height: number): void {
    if (!this.composer) return;
    this.composer.setSize(width, height);
    this.bloomPass?.setSize(width, height);
  }

  public render(frameDt: number): void {
    const cfg = GAME_CONFIG.postProcessing;

    if (this.bloomActive && this.composer) {
      if (cfg.autoDisableBloomOnLowFps && frameDt > 0) {
        const fps = 1 / frameDt;
        if (fps < cfg.lowFpsThreshold) {
          this.lowFpsTimer += frameDt;
          if (this.lowFpsTimer >= cfg.lowFpsGraceSeconds) {
            this.bloomActive = false;
            this.renderer.render(this.scene, this.camera);
            return;
          }
        } else {
          this.lowFpsTimer = Math.max(0, this.lowFpsTimer - frameDt * 0.5);
        }
      }

      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public dispose(): void {
    this.bloomPass?.dispose();
    this.composer?.dispose();
  }
}
