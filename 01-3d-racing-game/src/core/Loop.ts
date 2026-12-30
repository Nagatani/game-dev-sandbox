export type FixedUpdateCallback = (fixedDt: number) => void;
export type RenderCallback = (alpha: number, frameDt: number) => void;

/**
 * Fixed-timestep simulation loop with variable-rate rendering.
 * Keeps arcade vehicle physics deterministic regardless of display refresh rate.
 */
export class Loop {
  private readonly fixedDt: number;
  private readonly maxFrameDelta: number;
  private readonly onFixedUpdate: FixedUpdateCallback;
  private readonly onRender: RenderCallback;

  private rafId: number | null = null;
  private lastTimeMs = 0;
  private accumulator = 0;

  constructor(
    fixedDt: number,
    maxFrameDelta: number,
    onFixedUpdate: FixedUpdateCallback,
    onRender: RenderCallback
  ) {
    this.fixedDt = fixedDt;
    this.maxFrameDelta = maxFrameDelta;
    this.onFixedUpdate = onFixedUpdate;
    this.onRender = onRender;
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTimeMs = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  public stop(): void {
    if (this.rafId === null) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }

  private readonly tick = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.tick);

    const rawDt = (nowMs - this.lastTimeMs) / 1000;
    this.lastTimeMs = nowMs;

    const frameDt = Math.min(Math.max(rawDt, 0), this.maxFrameDelta);
    this.accumulator += frameDt;

    while (this.accumulator >= this.fixedDt) {
      this.onFixedUpdate(this.fixedDt);
      this.accumulator -= this.fixedDt;
    }

    const alpha = this.accumulator / this.fixedDt;
    this.onRender(alpha, frameDt);
  };
}
