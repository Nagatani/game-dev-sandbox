export interface PlayerInputState {
  /** Keyboard lateral strafe: -1 (left) .. +1 (right) */
  strafe: number;
  /** Direct touch target X in [-1 (left), +1 (right)], or null when not touching steering area */
  touchTargetX: number | null;
  /** Normalized cursor / touch X in [-1 (left), +1 (right)] for umbrella tilt */
  aimX: number;
  /** Normalized cursor / touch Y in [-1 (bottom), +1 (top)] for umbrella height */
  aimY: number;
  /** Hold Space, Left Mouse Button, or Mobile Shrink Button */
  shrink: boolean;
  /** Hold Right Mouse Button or Mobile Guard Area */
  guard: boolean;
  /** One-shot R key trigger to retry */
  retry: boolean;
}

const PREVENT_DEFAULT_CODES = new Set(['ArrowLeft', 'ArrowRight', 'Space']);

/**
 * Unified PC (Keyboard + Mouse) & Mobile (Multi-touch direct drag + Shrink/Guard buttons) input.
 * W/S manual speed keys are removed so both PC and mobile share the same auto-acceleration rules.
 */
export class Input {
  private readonly pressedKeys = new Set<string>();
  private aimX = 0;
  private aimY = 0;
  private mouseDown = false;
  private rightMouseDown = false;
  private retryQueued = false;

  // Multi-touch state
  private steerTouchId: number | null = null;
  private touchTargetX: number | null = null;
  private touchShrinkActive = false;
  private touchGuardActive = false;

  private readonly shrinkBtn: HTMLElement | null;
  private readonly guardArea: HTMLElement | null;

  constructor() {
    this.shrinkBtn = document.getElementById('touch-shrink-btn');
    this.guardArea = document.getElementById('touch-guard-area');

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);

    // Touch steering on main viewport
    window.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    window.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    window.addEventListener('touchend', this.handleTouchEnd);
    window.addEventListener('touchcancel', this.handleTouchEnd);

    // Dedicated touch action buttons (support holding while steering with another finger)
    this.bindHoldControl(this.shrinkBtn, (active) => {
      this.touchShrinkActive = active;
    });
    this.bindHoldControl(this.guardArea, (active) => {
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
    window.removeEventListener('touchstart', this.handleTouchStart);
    window.removeEventListener('touchmove', this.handleTouchMove);
    window.removeEventListener('touchend', this.handleTouchEnd);
    window.removeEventListener('touchcancel', this.handleTouchEnd);
  }

  private bindHoldControl(el: HTMLElement | null, onChange: (active: boolean) => void): void {
    if (!el) return;
    const down = (e: Event): void => {
      e.preventDefault();
      e.stopPropagation();
      el.dataset.active = 'true';
      onChange(true);
    };
    const up = (e: Event): void => {
      e.preventDefault();
      e.stopPropagation();
      el.dataset.active = 'false';
      onChange(false);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  }

  private isDown(code: string): boolean {
    return this.pressedKeys.has(code);
  }

  private isInteractiveUiTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(
      target.closest('button, #touch-shrink-btn, #touch-guard-area, .overlay-card')
    );
  }

  private updateAimFromClient(clientX: number, clientY: number): void {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    this.aimX = Math.max(-1, Math.min(1, (clientX / w) * 2 - 1));
    // Up on screen = +1 (raise umbrella), Down on screen = -1 (lower umbrella)
    this.aimY = Math.max(-1, Math.min(1, 1 - (clientY / h) * 2));
  }

  private readonly handleTouchStart = (event: TouchEvent): void => {
    if (this.isInteractiveUiTarget(event.target)) return;
    if (this.steerTouchId === null && event.changedTouches.length > 0) {
      const t = event.changedTouches[0];
      this.steerTouchId = t.identifier;
      this.updateAimFromClient(t.clientX, t.clientY);
      this.touchTargetX = this.aimX;
    }
  };

  private readonly handleTouchMove = (event: TouchEvent): void => {
    if (this.steerTouchId === null) return;
    for (let i = 0; i < event.changedTouches.length; i++) {
      const t = event.changedTouches[i];
      if (t.identifier === this.steerTouchId) {
        event.preventDefault();
        this.updateAimFromClient(t.clientX, t.clientY);
        this.touchTargetX = this.aimX;
        break;
      }
    }
  };

  private readonly handleTouchEnd = (event: TouchEvent): void => {
    if (this.steerTouchId === null) return;
    for (let i = 0; i < event.changedTouches.length; i++) {
      if (event.changedTouches[i].identifier === this.steerTouchId) {
        this.steerTouchId = null;
        this.touchTargetX = null;
        break;
      }
    }
  };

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
    this.updateAimFromClient(event.clientX, event.clientY);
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
    this.steerTouchId = null;
    this.touchTargetX = null;
    this.retryQueued = false;
  };
}
