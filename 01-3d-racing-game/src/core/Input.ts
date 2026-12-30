import { ControlMode, loadControlModePreference, saveControlModePreference } from './Storage';

/**
 * Normalized vehicle control input fed by keyboard and/or standard Gamepad.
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

export interface GamepadMenuActions {
  confirm: boolean;
  back: boolean;
}

export interface GamepadStatus {
  connected: boolean;
  name: string;
}

const PREVENT_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

const STICK_DEADZONE = 0.14;

function applyDeadzone(raw: number, deadzone: number): number {
  const abs = Math.abs(raw);
  if (abs <= deadzone) return 0;
  const scaled = (abs - deadzone) / (1 - deadzone);
  // Gentle quadratic blend for fine center control + full lock at edge
  const curved = scaled * (0.65 + 0.35 * scaled);
  return Math.sign(raw) * Math.min(1, curved);
}

function getButtonValue(gp: Gamepad, index: number): number {
  const btn = gp.buttons[index];
  if (!btn) return 0;
  return typeof btn.value === 'number' ? btn.value : btn.pressed ? 1 : 0;
}

function isButtonPressed(gp: Gamepad, index: number): boolean {
  const btn = gp.buttons[index];
  return Boolean(btn && (btn.pressed || btn.value > 0.5));
}

export class Input {
  private readonly pressedKeys = new Set<string>();
  private resetQueued = false;
  private mode: ControlMode;

  private prevPadReset = false;
  private prevPadConfirm = false;
  private prevPadBack = false;
  private onGamepadStatusChange: ((status: GamepadStatus) => void) | null = null;

  constructor(onGamepadStatusChange?: (status: GamepadStatus) => void) {
    this.mode = loadControlModePreference();
    this.onGamepadStatusChange = onGamepadStatusChange ?? null;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('gamepadconnected', this.handleGamepadEvent);
    window.addEventListener('gamepaddisconnected', this.handleGamepadEvent);
  }

  public getMode(): ControlMode {
    return this.mode;
  }

  public setMode(mode: ControlMode): void {
    this.mode = mode;
    saveControlModePreference(mode);
  }

  public getGamepadStatus(): GamepadStatus {
    const gp = this.getActiveGamepad();
    if (!gp) {
      return { connected: false, name: '' };
    }
    return { connected: true, name: gp.id };
  }

  public sample(): ControlInput {
    const allowKeyboard = this.mode === 'auto' || this.mode === 'keyboard';
    const allowGamepad = this.mode === 'auto' || this.mode === 'gamepad';

    let throttle = 0;
    let brake = 0;
    let steer = 0;
    let drift = false;
    let reset = false;

    if (allowKeyboard) {
      const kbThrottle = this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0;
      const kbBrake = this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0;
      const kbLeft = this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0;
      const kbRight = this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0;
      const kbDrift =
        this.isDown('Space') || this.isDown('ShiftLeft') || this.isDown('ShiftRight');

      throttle = Math.max(throttle, kbThrottle);
      brake = Math.max(brake, kbBrake);
      steer = kbLeft - kbRight;
      drift = drift || kbDrift;
    }

    if (this.resetQueued) {
      if (allowKeyboard) reset = true;
      this.resetQueued = false;
    }

    const gp = allowGamepad ? this.getActiveGamepad() : null;
    if (gp) {
      // Standard mapping: RT(7) or A/Cross(0) for throttle, LT(6) or X/Square(2) for brake
      const padThrottle = Math.max(getButtonValue(gp, 7), isButtonPressed(gp, 0) ? 1 : 0);
      const padBrake = Math.max(getButtonValue(gp, 6), isButtonPressed(gp, 2) ? 1 : 0);

      // Left stick X (axis 0: -1 left, +1 right) -> negate for Three.js (+1 left, -1 right)
      const stickX = gp.axes.length > 0 ? -applyDeadzone(gp.axes[0], STICK_DEADZONE) : 0;
      const dpadSteer =
        (isButtonPressed(gp, 14) ? 1 : 0) - (isButtonPressed(gp, 15) ? 1 : 0);
      const padSteer = Math.abs(stickX) > Math.abs(dpadSteer) ? stickX : dpadSteer;

      // Drift: B/Circle(1), LB/L1(4), RB/R1(5)
      const padDrift =
        isButtonPressed(gp, 1) || isButtonPressed(gp, 4) || isButtonPressed(gp, 5);

      // Reset: Y/Triangle(3) or Back/Select(8) (edge-triggered)
      const padResetNow = isButtonPressed(gp, 3) || isButtonPressed(gp, 8);
      if (padResetNow && !this.prevPadReset) {
        reset = true;
      }
      this.prevPadReset = padResetNow;

      throttle = Math.max(throttle, padThrottle);
      brake = Math.max(brake, padBrake);
      if (Math.abs(padSteer) > Math.abs(steer)) {
        steer = padSteer;
      }
      drift = drift || padDrift;
    } else {
      this.prevPadReset = false;
    }

    return {
      throttle,
      brake,
      steer,
      drift,
      reset,
    };
  }

  /**
   * Samples one-shot menu navigation actions from the active Gamepad (Start/A to confirm, B/Select to go back).
   */
  public sampleMenuActions(): GamepadMenuActions {
    const allowGamepad = this.mode === 'auto' || this.mode === 'gamepad';
    const gp = allowGamepad ? this.getActiveGamepad() : null;
    if (!gp) {
      this.prevPadConfirm = false;
      this.prevPadBack = false;
      return { confirm: false, back: false };
    }

    const confirmNow = isButtonPressed(gp, 9) || isButtonPressed(gp, 0);
    const backNow = isButtonPressed(gp, 1) || isButtonPressed(gp, 8);

    const confirm = confirmNow && !this.prevPadConfirm;
    const back = backNow && !this.prevPadBack;

    this.prevPadConfirm = confirmNow;
    this.prevPadBack = backNow;

    return { confirm, back };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('gamepadconnected', this.handleGamepadEvent);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadEvent);
  }

  private getActiveGamepad(): Gamepad | null {
    if (typeof navigator.getGamepads !== 'function') return null;
    const pads = navigator.getGamepads();
    for (const pad of pads) {
      if (pad && pad.connected) return pad;
    }
    return null;
  }

  private isDown(code: string): boolean {
    return this.pressedKeys.has(code);
  }

  private readonly handleGamepadEvent = (): void => {
    this.onGamepadStatusChange?.(this.getGamepadStatus());
  };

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
