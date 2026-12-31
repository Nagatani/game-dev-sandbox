import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GAME_CONFIG } from '../config';

/**
 * Lightweight selective Bloom wrapper with automatic low-FPS fallback.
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

    const gCfg = GAME_CONFIG.graphics;
    this.bloomActive = gCfg.enableBloom;

    if (gCfg.enableBloom) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const composer = new EffectComposer(renderer);
      composer.setPixelRatio(
        Math.min(window.devicePixelRatio, GAME_CONFIG.renderer.maxPixelRatio)
      );
      composer.setSize(w, h);

      const renderPass = new RenderPass(scene, camera);
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        gCfg.bloomStrength,
        gCfg.bloomRadius,
        gCfg.bloomThreshold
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

  public resize(width: number, height: number): void {
    if (!this.composer) return;
    this.composer.setSize(width, height);
    this.bloomPass?.setSize(width, height);
  }

  public render(frameDt: number): void {
    const gCfg = GAME_CONFIG.graphics;
    if (this.bloomActive && this.composer) {
      if (gCfg.autoDisableBloomOnLowFps && frameDt > 0) {
        if (1 / frameDt < gCfg.lowFpsThreshold) {
          this.lowFpsTimer += frameDt;
          if (this.lowFpsTimer >= 2.5) {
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
