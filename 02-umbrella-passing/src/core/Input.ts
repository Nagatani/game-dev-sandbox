export interface PlayerInputState {
  /** Keyboard lateral strafe: -1 (left) .. +1 (right) */
  strafe: number;
  /** Direct touch or tilt-sensor target X in [-1 (left), +1 (right)], or null */
  touchTargetX: number | null;
  /** Normalized cursor / touch / tilt X in [-1 (left), +1 (right)] for umbrella tilt */
  aimX: number;
  /** Normalized cursor / touch / tilt Y in [-1 (bottom), +1 (top)] for umbrella height */
  aimY: number;
  /** Hold Space, Left Mouse Button, or Mobile Shrink Button */
  shrink: boolean;
  /** Hold Right Mouse Button or Mobile Guard Button */
  guard: boolean;
}

const PREVENT_DEFAULT_CODES = new Set(['ArrowLeft', 'ArrowRight', 'Space']);

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function normalizeTilt(deltaDeg: number, deadzoneDeg: number, maxDeg: number): number {
  const abs = Math.abs(deltaDeg);
  if (abs <= deadzoneDeg) return 0;
  const scaled = Math.min(1, (abs - deadzoneDeg) / (maxDeg - deadzoneDeg));
  return Math.sign(deltaDeg) * scaled;
}

/**
 * Unified PC (Keyboard + Mouse) & Mobile (Tilt Sensor auto-enabled when available,
 * with seamless fallback to Bottom Control Deck touch pad + Guard/Shrink buttons).
 */
export class Input {
  private readonly pressedKeys = new Set<string>();
  private aimX = 0;
  private aimY = 0;
  private mouseDown = false;
  private rightMouseDown = false;

  // Multi-touch state scoped strictly to the bottom control deck
  private padPointerId: number | null = null;
  private touchTargetX: number | null = null;
  private touchShrinkActive = false;
  private touchGuardActive = false;

  // Mobile Tilt Sensor (DeviceOrientationEvent) state
  private sensorListening = false;
  private sensorAvailable = false;
  private sensorEnabled = true; // Default ON when available
  private neutralBeta: number | null = null;
  private sensorAimX = 0;
  private sensorAimY = 0;

  private readonly steerPad: HTMLElement | null;
  private readonly padThumb: HTMLElement | null;
  private readonly sensorBadge: HTMLButtonElement | null;
  private readonly shrinkBtn: HTMLElement | null;
  private readonly guardBtn: HTMLElement | null;
  private readonly holdCleanups: (() => void)[] = [];

  constructor() {
    this.steerPad = document.getElementById('touch-steer-pad');
    this.padThumb = document.getElementById('touch-pad-thumb');
    this.sensorBadge = document.getElementById('sensor-toggle-btn') as HTMLButtonElement | null;
    this.shrinkBtn = document.getElementById('touch-shrink-btn');
    this.guardBtn = document.getElementById('touch-guard-area');

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);

    // Bottom steer/umbrella pad (used directly when sensor is unavailable or toggled off)
    if (this.steerPad) {
      this.steerPad.addEventListener('pointerdown', this.handlePadDown);
      this.steerPad.addEventListener('pointermove', this.handlePadMove);
      this.steerPad.addEventListener('pointerup', this.handlePadUp);
      this.steerPad.addEventListener('pointercancel', this.handlePadUp);
    }

    this.sensorBadge?.addEventListener('click', this.handleSensorToggleClick);

    this.bindHoldControl(this.shrinkBtn, (active) => {
      this.touchShrinkActive = active;
    });
    this.bindHoldControl(this.guardBtn, (active) => {
      this.touchGuardActive = active;
    });

    // On Android / non-iOS browsers that don't require explicit permission, attach early
    const doe = window.DeviceOrientationEvent as unknown as
      | DeviceOrientationEventWithPermission
      | undefined;
    if (doe && typeof doe.requestPermission !== 'function') {
      this.startSensorListener();
    }
  }

  /**
   * Call from a user gesture (START / RETRY click) so iOS 13+ permission prompt can succeed.
   * Also recalibrates the neutral holding angle for the new run.
   */
  public requestTiltSensorAndCalibrate(): void {
    this.neutralBeta = null; // Recalibrate to current holding posture on start

    if (typeof window.DeviceOrientationEvent === 'undefined') {
      this.updateSensorBadgeUI();
      return;
    }

    const doe = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof doe.requestPermission === 'function') {
      doe
        .requestPermission()
        .then((res) => {
          if (res === 'granted') {
            this.startSensorListener();
          } else {
            this.sensorAvailable = false;
            this.sensorEnabled = false;
            this.updateSensorBadgeUI();
          }
        })
        .catch(() => {
          this.sensorAvailable = false;
          this.sensorEnabled = false;
          this.updateSensorBadgeUI();
        });
    } else {
      this.startSensorListener();
    }
  }

  public sample(): PlayerInputState {
    const left = this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0;
    const right = this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0;
    const shrink = this.isDown('Space') || this.mouseDown || this.touchShrinkActive;
    const guard = this.rightMouseDown || this.touchGuardActive;

    const useSensor =
      this.sensorAvailable && this.sensorEnabled && this.padPointerId === null;

    const finalAimX = useSensor ? this.sensorAimX : this.aimX;
    const finalAimY = useSensor ? this.sensorAimY : this.aimY;
    const finalTargetX = useSensor ? this.sensorAimX : this.touchTargetX;

    // Reflect live sensor tilt onto the pad thumb indicator so the player sees feedback
    if (useSensor && this.padThumb) {
      this.padThumb.style.left = `${((finalAimX * 0.5 + 0.5) * 100).toFixed(1)}%`;
      this.padThumb.style.top = `${((0.5 - finalAimY * 0.5) * 100).toFixed(1)}%`;
    }

    return {
      strafe: right - left,
      touchTargetX: finalTargetX,
      aimX: finalAimX,
      aimY: finalAimY,
      shrink,
      guard,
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
    if (this.sensorListening) {
      window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
      this.sensorListening = false;
    }

    if (this.steerPad) {
      this.steerPad.removeEventListener('pointerdown', this.handlePadDown);
      this.steerPad.removeEventListener('pointermove', this.handlePadMove);
      this.steerPad.removeEventListener('pointerup', this.handlePadUp);
      this.steerPad.removeEventListener('pointercancel', this.handlePadUp);
    }
    this.sensorBadge?.removeEventListener('click', this.handleSensorToggleClick);
    for (const cleanup of this.holdCleanups) {
      cleanup();
    }
    this.holdCleanups.length = 0;
  }

  private startSensorListener(): void {
    if (this.sensorListening) return;
    this.sensorListening = true;
    window.addEventListener('deviceorientation', this.handleDeviceOrientation);
  }

  private readonly handleDeviceOrientation = (event: DeviceOrientationEvent): void => {
    if (typeof event.beta !== 'number' || typeof event.gamma !== 'number') {
      return;
    }

    // Only treat as a real mobile tilt sensor when device is touch/coarse or values are non-zero
    if (!this.sensorAvailable) {
      const isTouchDevice =
        window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
      if (!isTouchDevice) return;
      this.sensorAvailable = true;
      this.updateSensorBadgeUI();
    }

    // Adapt axes if phone is held in landscape orientation
    const orientAngle =
      typeof window.screen?.orientation?.angle === 'number'
        ? window.screen.orientation.angle
        : 0;

    let rawTiltLR = event.gamma;
    let rawTiltFB = event.beta;
    if (orientAngle === 90) {
      rawTiltLR = event.beta;
      rawTiltFB = -event.gamma;
    } else if (orientAngle === -90 || orientAngle === 270) {
      rawTiltLR = -event.beta;
      rawTiltFB = event.gamma;
    }

    // Calibrate comfortable holding pitch on first reading after start
    if (this.neutralBeta === null) {
      this.neutralBeta = Math.max(-10, Math.min(80, rawTiltFB));
    }

    const deltaBeta = rawTiltFB - this.neutralBeta;
    this.sensorAimX = normalizeTilt(rawTiltLR, 2.5, 22);
    this.sensorAimY = normalizeTilt(deltaBeta, 2.5, 18);
  };

  private readonly handleSensorToggleClick = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
    if (!this.sensorAvailable) return;
    this.sensorEnabled = !this.sensorEnabled;
    if (this.sensorEnabled) {
      this.neutralBeta = null; // Recalibrate neutral angle on re-enable
    }
    this.updateSensorBadgeUI();
  };

  private updateSensorBadgeUI(): void {
    if (!this.sensorBadge) return;
    if (!this.sensorAvailable) {
      this.sensorBadge.hidden = true;
      return;
    }
    this.sensorBadge.hidden = false;
    this.sensorBadge.dataset.enabled = this.sensorEnabled ? 'true' : 'false';
    this.sensorBadge.textContent = this.sensorEnabled
      ? '🧭 傾き操作 ON'
      : '👆 タッチ操作';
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
    this.holdCleanups.push(() => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    });
  }

  private updateFromPadPointer(e: PointerEvent): void {
    if (!this.steerPad) return;
    const rect = this.steerPad.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    this.aimX = normX * 2 - 1;
    this.aimY = 1 - normY * 2;
    this.touchTargetX = this.aimX;

    if (this.padThumb) {
      this.padThumb.style.left = `${(normX * 100).toFixed(1)}%`;
      this.padThumb.style.top = `${(normY * 100).toFixed(1)}%`;
    }
  }

  private readonly handlePadDown = (e: PointerEvent): void => {
    if (e.target === this.sensorBadge) return;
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
    this.pressedKeys.add(event.code);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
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
    if (this.steerPad) this.steerPad.dataset.active = 'false';
  };
}
