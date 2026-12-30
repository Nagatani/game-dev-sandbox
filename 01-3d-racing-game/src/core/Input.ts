/**
 * Normalized vehicle control input.
 * Designed with analog ranges so Gamepad / Touch adapters can feed into it later.
 */
export interface ControlInput {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** -1 (right) .. +1 (left) in Three.js right-handed Y-up yaw convention */
  steer: number;
  /** Hold to initiate / maintain arcade drift */
  drift: boolean;
  /** One-shot trigger to respawn on track */
  reset: boolean;
}

const PREVENT_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

export class Input {
  private readonly pressedKeys = new Set<string>();
  private resetQueued = false;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  public sample(): ControlInput {
    const throttle =
      this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0;
    const brake =
      this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0;
    const left =
      this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0;
    const right =
      this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0;
    const drift =
      this.isDown('Space') || this.isDown('ShiftLeft') || this.isDown('ShiftRight');

    const reset = this.resetQueued;
    this.resetQueued = false;

    return {
      throttle,
      brake,
      steer: left - right,
      drift,
      reset,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }

  private isDown(code: string): boolean {
    return this.pressedKeys.has(code);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (PREVENT_DEFAULT_CODES.has(event.code)) {
      event.preventDefault();
    }
    if (!event.repeat && event.code === 'KeyR') {
      this.resetQueued = true;
    }
    this.pressedKeys.add(event.code);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleBlur = (): void => {
    this.pressedKeys.clear();
    this.resetQueued = false;
  };
}
