export interface PlayerInputState {
  /** Keyboard lateral strafe: -1 (left) .. +1 (right) */
  strafe: number;
  /** Direct touch target X in [-1 (left), +1 (right)], or null when not touching pad */
  touchTargetX: number | null;
  /** Normalized cursor / touch X in [-1 (left), +1 (right)] for umbrella tilt */
  aimX: number;
  /** Normalized cursor / touch Y in [-1 (bottom), +1 (top)] for umbrella height */
  aimY: number;
  /** Hold Space, Left Mouse Button, or Mobile Shrink Button */
  shrink: boolean;
  /** Hold Right Mouse Button or Mobile Guard Button */
  guard: boolean;
  /** One-shot R key trigger to retry */
  retry: boolean;
}

const PREVENT_DEFAULT_CODES = new Set(['ArrowLeft', 'ArrowRight', 'Space']);

/**
 * Unified PC (Keyboard + Mouse) & Mobile (Bottom Control Deck: Steer/Umbrella Pad + Guard/Shrink Buttons) input.
 */
export class Input {
  private readonly pressedKeys = new Set<string>();
  private aimX = 0;
  private aimY = 0;
  private mouseDown = false;
  private rightMouseDown = false;
  private retryQueued = false;

  // Multi-touch state scoped strictly to the bottom control deck
  private padPointerId: number | null = null;
  private touchTargetX: number | null = null;
  private touchShrinkActive = false;
  private touchGuardActive = false;

  private readonly steerPad: HTMLElement | null;
  private readonly padThumb: HTMLElement | null;
  private readonly shrinkBtn: HTMLElement | null;
  private readonly guardBtn: HTMLElement | null;

  constructor() {
    this.steerPad = document.getElementById('touch-steer-pad');
    this.padThumb = document.getElementById('touch-pad-thumb');
    this.shrinkBtn = document.getElementById('touch-shrink-btn');
    this.guardBtn = document.getElementById('touch-guard-area');

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);

    // Bottom steer/umbrella pad (supports tap & drag with visual thumb feedback)
    if (this.steerPad) {
      this.steerPad.addEventListener('pointerdown', this.handlePadDown);
      this.steerPad.addEventListener('pointermove', this.handlePadMove);
      this.steerPad.addEventListener('pointerup', this.handlePadUp);
      this.steerPad.addEventListener('pointercancel', this.handlePadUp);
    }

    // Dedicated hold buttons inside the bottom control deck
    this.bindHoldControl(this.shrinkBtn, (active) => {
      this.touchShrinkActive = active;
    });
    this.bindHoldControl(this.guardBtn, (active) => {
      this.touchGuardActive = active;
    });
  }

  public sample(): PlayerInputState {
    const left = this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0;
    const right = this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0;
    const shrink = this.isDown('Space') || this.mouseDown || this.touchShrinkActive;
    const guard = this.rightMouseDown || this.touchGuardActive;

    const retry = this.retryQueued;
    this.retryQueued = false;

    return {
      strafe: right - left,
      touchTargetX: this.touchTargetX,
      aimX: this.aimX,
      aimY: this.aimY,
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

    if (this.steerPad) {
      this.steerPad.removeEventListener('pointerdown', this.handlePadDown);
      this.steerPad.removeEventListener('pointermove', this.handlePadMove);
      this.steerPad.removeEventListener('pointerup', this.handlePadUp);
      this.steerPad.removeEventListener('pointercancel', this.handlePadUp);
    }
  }

  private bindHoldControl(el: HTMLElement | null, onChange: (active: boolean) => void): void {
    if (!el) return;
    let activePointerId: number | null = null;

    const down = (e: PointerEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      activePointerId = e.pointerId;
      el.setPointerCapture?.(e.pointerId);
      el.dataset.active = 'true';
      onChange(true);
    };
    const up = (e: PointerEvent): void => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      activePointerId = null;
      el.dataset.active = 'false';
      onChange(false);
    };

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  private updateFromPadPointer(e: PointerEvent): void {
    if (!this.steerPad) return;
    const rect = this.steerPad.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    this.aimX = normX * 2 - 1;
    // Top of pad = +1 (raise umbrella), bottom of pad = -1 (lower umbrella)
    this.aimY = 1 - normY * 2;
    this.touchTargetX = this.aimX;

    if (this.padThumb) {
      this.padThumb.style.left = `${(normX * 100).toFixed(1)}%`;
      this.padThumb.style.top = `${(normY * 100).toFixed(1)}%`;
    }
  }

  private readonly handlePadDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (this.padPointerId !== null) return;
    this.padPointerId = e.pointerId;
    this.steerPad?.setPointerCapture?.(e.pointerId);
    if (this.steerPad) this.steerPad.dataset.active = 'true';
    this.updateFromPadPointer(e);
  };

  private readonly handlePadMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.padPointerId) return;
    e.preventDefault();
    this.updateFromPadPointer(e);
  };

  private readonly handlePadUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.padPointerId) return;
    e.preventDefault();
    this.padPointerId = null;
    this.touchTargetX = null;
    if (this.steerPad) this.steerPad.dataset.active = 'false';
  };

  private isDown(code: string): boolean {
    return this.pressedKeys.has(code);
  }

  private isInteractiveUiTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('button, #touch-controls, .overlay-card'));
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
    // Ignore synthetic mouse events while touch pad is active
    if (this.padPointerId !== null) return;
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    this.aimX = Math.max(-1, Math.min(1, (event.clientX / w) * 2 - 1));
    this.aimY = Math.max(-1, Math.min(1, 1 - (event.clientY / h) * 2));
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (this.isInteractiveUiTarget(event.target)) return;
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
    this.touchShrinkActive = false;
    this.touchGuardActive = false;
    this.padPointerId = null;
    this.touchTargetX = null;
    this.retryQueued = false;
    if (this.steerPad) this.steerPad.dataset.active = 'false';
  };
}
