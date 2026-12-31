export interface PlayerInputState {
  /** -1 (slow) .. +1 (fast) */
  speedAdjust: number;
  /** -1 (left) .. +1 (right) */
  strafe: number;
  /** Normalized cursor X in [-1 (left), +1 (right)] */
  mouseX: number;
  /** Normalized cursor Y in [-1 (bottom), +1 (top)] */
  mouseY: number;
  /** Hold Space or Left Mouse Button to shrink umbrella */
  shrink: boolean;
  /** Hold Right Mouse Button to shield toward the right-hand roadway */
  guard: boolean;
  /** One-shot R key trigger to retry */
  retry: boolean;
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
  private mouseX = 0;
  private mouseY = 0;
  private mouseDown = false;
  private rightMouseDown = false;
  private retryQueued = false;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);
  }

  public sample(): PlayerInputState {
    const fast = this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0;
    const slow = this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0;
    const left = this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0;
    const right = this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0;
    const shrink = this.isDown('Space') || this.mouseDown;
    const guard = this.rightMouseDown;

    const retry = this.retryQueued;
    this.retryQueued = false;

    return {
      speedAdjust: fast - slow,
      strafe: right - left,
      mouseX: this.mouseX,
      mouseY: this.mouseY,
      shrink,
      guard,
      retry,
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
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
      this.retryQueued = true;
    }
    this.pressedKeys.add(event.code);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    this.mouseX = Math.max(-1, Math.min(1, (event.clientX / w) * 2 - 1));
    // Invert Y so moving mouse UP gives +1 (raise umbrella), DOWN gives -1 (lower umbrella)
    this.mouseY = Math.max(-1, Math.min(1, 1 - (event.clientY / h) * 2));
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (event.button === 0) {
      this.mouseDown = true;
    } else if (event.button === 2) {
      this.rightMouseDown = true;
    }
  };

  private readonly handleMouseUp = (event: MouseEvent): void => {
    if (event.button === 0) {
      this.mouseDown = false;
    } else if (event.button === 2) {
      this.rightMouseDown = false;
    }
  };

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly handleBlur = (): void => {
    this.pressedKeys.clear();
    this.mouseDown = false;
    this.rightMouseDown = false;
    this.retryQueued = false;
  };
}
