import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { PedestrianManager } from '../entities/PedestrianManager';
import { PlayerUmbrella } from '../player/PlayerUmbrella';
import { HUD } from '../ui/HUD';
import { SidewalkWorld } from '../world/SidewalkWorld';
import { Input } from './Input';

type RunState = 'PLAYING' | 'CLEARED' | 'GAMEOVER';

/**
 * Phase 1 Core Game Loop (60Hz fixed timestep + variable render rate).
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly input: Input;
  private readonly player: PlayerUmbrella;
  private readonly world: SidewalkWorld;
  private readonly pedestrians: PedestrianManager;
  private readonly hud: HUD;

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private accumulator = 0;
  private smoothedFps = 60;

  private state: RunState = 'PLAYING';
  private lives: number = GAME_CONFIG.player.maxLives;
  private hits = 0;
  private combo = 0;
  private smartCount = 0;
  private hitCooldown = 0;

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
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    // 2. Scene & Rainy-Evening Base Lighting (Phase 1 minimal atmosphere)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1526);
    this.scene.fog = new THREE.FogExp2(0x0c1526, 0.024);

    const hemi = new THREE.HemisphereLight(0x7ca2d6, 0x1e293b, 0.95);
    this.scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xffddb0, 0.85);
    dirLight.position.set(10, 18, 12);
    this.scene.add(dirLight);

    // 3. World, Player Umbrella & Oncoming Pedestrians
    this.world = new SidewalkWorld();
    this.scene.add(this.world.group);

    this.player = new PlayerUmbrella(window.innerWidth / window.innerHeight);
    this.scene.add(this.player.umbrellaGroup);

    this.pedestrians = new PedestrianManager();
    this.scene.add(this.pedestrians.group);

    // 4. Input & HUD
    this.input = new Input();
    this.hud = new HUD();
    this.resetRun();

    window.addEventListener('resize', this.handleResize);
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
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resetRun(): void {
    this.state = 'PLAYING';
    this.lives = GAME_CONFIG.player.maxLives;
    this.hits = 0;
    this.combo = 0;
    this.smartCount = 0;
    this.hitCooldown = 0;
    this.player.reset();
    this.pedestrians.reset();
    this.hud.hideEndState();
  }

  private readonly tick = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.tick);

    const rawDt = (nowMs - this.lastTimeMs) / 1000;
    this.lastTimeMs = nowMs;
    const frameDt = Math.min(Math.max(rawDt, 0), GAME_CONFIG.loop.maxFrameDelta);

    if (frameDt > 0) {
      this.smoothedFps = THREE.MathUtils.lerp(this.smoothedFps, 1 / frameDt, 0.1);
    }

    const fixedDt = GAME_CONFIG.loop.fixedTimeStep;
    this.accumulator += frameDt;
    while (this.accumulator >= fixedDt) {
      this.fixedUpdate(fixedDt);
      this.accumulator -= fixedDt;
    }

    this.hud.update(
      {
        distance: this.player.distance,
        wetness: this.player.wetness,
        lives: this.lives,
        hits: this.hits,
        combo: this.combo,
        smartCount: this.smartCount,
        tiltDeg: this.player.getTiltDegrees(),
        canopyHeight: this.player.getCanopyHeight(),
        umbrellaRadius: this.player.currentRadius,
        isShrinking: this.player.shrinkAmount > 0.25,
        fps: this.smoothedFps,
      },
      frameDt
    );

    this.renderer.render(this.scene, this.player.camera);
  };

  private fixedUpdate(dt: number): void {
    const inputState = this.input.sample();

    if (inputState.retry) {
      this.resetRun();
      return;
    }

    if (this.state !== 'PLAYING') {
      return;
    }

    if (this.hitCooldown > 0) {
      this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    }

    this.player.step(inputState, dt);

    const playerCollider = this.player.getCollider();
    const allowSpawn =
      this.player.distance < GAME_CONFIG.world.goalDistance - 24;
    const events = this.pedestrians.step(
      this.player.z,
      playerCollider,
      dt,
      allowSpawn
    );

    for (const ev of events) {
      if (ev.type === 'hit' && this.hitCooldown <= 0) {
        this.hits++;
        this.lives = Math.max(0, this.lives - 1);
        this.combo = 0;
        this.hitCooldown = GAME_CONFIG.collision.hitInvulnerabilitySeconds;
        this.player.triggerBumpRecoil(ev.pedestrianX);
        this.hud.showHitFeedback();
        console.debug(
          `[UmbrellaPassing] BUMP! clearance=${ev.clearance.toFixed(3)}m lives=${this.lives}`
        );
      } else if (ev.type === 'smart') {
        this.combo++;
        this.smartCount++;
        this.hud.showSmartFeedback(this.combo);
        console.debug(
          `[UmbrellaPassing] SMART PASS! clearance=${ev.clearance.toFixed(3)}m combo=${this.combo}`
        );
      }
    }

    // Check clear / game-over conditions
    if (this.lives <= 0) {
      this.state = 'GAMEOVER';
      this.hud.showEndState(
        '気まずくて引き返した…',
        `接触 ${this.hits}回 / 進行 ${Math.floor(this.player.distance)}m — Rキーでリトライ`
      );
    } else if (this.player.wetness >= GAME_CONFIG.wetness.maxWetness) {
      this.state = 'GAMEOVER';
      this.hud.showEndState(
        'ずぶ濡れリタイア…',
        `濡れ率 100% / 進行 ${Math.floor(this.player.distance)}m — Rキーでリトライ`
      );
    } else if (this.player.distance >= GAME_CONFIG.world.goalDistance) {
      this.state = 'CLEARED';
      this.hud.showEndState(
        '駅に到着！',
        `スマート回避 ${this.smartCount}回 / 濡れ率 ${Math.round(this.player.wetness)}% — Rキーでもう一度`
      );
    }
  }

  private readonly handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.player.resize(w / h);
    this.renderer.setSize(w, h);
  };
}
