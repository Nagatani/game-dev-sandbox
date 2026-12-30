import { GAME_CONFIG } from '../config';
import { ControlMode } from '../core/Storage';
import { LapState } from '../track/LapTracker';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';
import { formatRaceTime } from './GameStateUI';

export class HUD {
  private readonly courseBadgeEl: HTMLElement | null;
  private readonly rankEl: HTMLElement | null;
  private readonly lapEl: HTMLElement | null;
  private readonly lapTimeEl: HTMLElement | null;
  private readonly bestTimeEl: HTMLElement | null;

  private readonly speedEl: HTMLElement | null;
  private readonly speedFillEl: HTMLElement | null;
  private readonly statusEl: HTMLElement | null;
  private readonly wrongWayEl: HTMLElement | null;
  private readonly muteBtn: HTMLButtonElement | null;
  private readonly onToggleMute: () => void;

  // Bottom-right compact debug panel elements
  private readonly dbgSpeedEl: HTMLElement | null;
  private readonly dbgFpsEl: HTMLElement | null;
  private readonly dbgProgressEl: HTMLElement | null;
  private readonly dbgDriftEl: HTMLElement | null;
  private readonly dbgControlsHintEl: HTMLElement | null;

  constructor(onToggleMute: () => void, initialMuted: boolean) {
    this.onToggleMute = onToggleMute;
    this.courseBadgeEl = document.getElementById('hud-course-meta');
    this.rankEl = document.getElementById('hud-rank');
    this.lapEl = document.getElementById('hud-lap');
    this.lapTimeEl = document.getElementById('hud-lap-time');
    this.bestTimeEl = document.getElementById('hud-best-time');

    this.speedEl = document.getElementById('hud-speed');
    this.speedFillEl = document.getElementById('hud-speed-fill');
    this.statusEl = document.getElementById('hud-status');
    this.wrongWayEl = document.getElementById('wrong-way-banner');
    this.muteBtn = document.getElementById('mute-btn') as HTMLButtonElement | null;

    this.dbgSpeedEl = document.getElementById('dbg-speed');
    this.dbgFpsEl = document.getElementById('dbg-fps');
    this.dbgProgressEl = document.getElementById('dbg-progress');
    this.dbgDriftEl = document.getElementById('dbg-drift');
    this.dbgControlsHintEl = document.getElementById('dbg-controls-hint');

    this.setMutedState(initialMuted);
    this.muteBtn?.addEventListener('click', this.onToggleMute);
  }

  public dispose(): void {
    this.muteBtn?.removeEventListener('click', this.onToggleMute);
  }

  public setCourseMeta(label: string): void {
    if (this.courseBadgeEl) {
      this.courseBadgeEl.textContent = label;
    }
  }

  public setControlsHint(mode: ControlMode, gamepadConnected: boolean): void {
    if (!this.dbgControlsHintEl) return;
    if (mode === 'gamepad' || (mode === 'auto' && gamepadConnected)) {
      this.dbgControlsHintEl.innerHTML =
        'Lスティック: ハンドル ・ RT/A: アクセル ・ LT: ブレーキ ・ RB/B: ドリフト ・ <strong>Y: 復帰</strong>';
    } else {
      this.dbgControlsHintEl.innerHTML =
        'WASD/矢印: 走行 ・ Space: ドリフト ・ <strong>R: コース復帰</strong>';
    }
  }

  public setMutedState(muted: boolean): void {
    if (!this.muteBtn) return;
    this.muteBtn.textContent = muted ? '🔇 MUTE' : '🔊 SOUND';
    this.muteBtn.dataset.muted = muted ? 'true' : 'false';
  }

  public hideWrongWay(): void {
    if (this.wrongWayEl) {
      this.wrongWayEl.hidden = true;
    }
  }

  public update(
    vehicle: VehiclePhysics,
    lapState: LapState,
    rank: number,
    totalRacers: number,
    savedBestLap: number | null,
    fps: number,
    showWrongWay: boolean
  ): void {
    const kmh = Math.round(Math.abs(vehicle.forwardSpeed) * 3.6);
    const rawPct = vehicle.lastQuery ? Math.round(vehicle.lastQuery.progress * 100) : 0;
    const pct =
      lapState.lap === 1 && lapState.passedCheckpoints === 0 && rawPct > 80 ? 0 : rawPct;
    const totalLaps = GAME_CONFIG.race.totalLaps;
    const displayLap = Math.min(lapState.lap, totalLaps);

    if (this.rankEl) {
      this.rankEl.textContent = `${rank} / ${totalRacers}`;
    }
    if (this.lapEl) {
      this.lapEl.textContent = `LAP ${displayLap} / ${totalLaps}`;
    }
    if (this.lapTimeEl) {
      this.lapTimeEl.textContent = formatRaceTime(lapState.currentLapTime);
    }
    if (this.bestTimeEl) {
      const best =
        lapState.bestLapTime !== null && savedBestLap !== null
          ? Math.min(lapState.bestLapTime, savedBestLap)
          : lapState.bestLapTime ?? savedBestLap;
      this.bestTimeEl.textContent = formatRaceTime(best);
    }

    if (this.speedEl) {
      this.speedEl.textContent = `${kmh}`;
    }
    if (this.speedFillEl) {
      const maxKmh =
        (GAME_CONFIG.vehicle.maxForwardSpeed + GAME_CONFIG.vehicle.miniTurboSpeedBonus) * 3.6;
      const ratio = Math.min(100, (kmh / maxKmh) * 100);
      this.speedFillEl.style.width = `${ratio.toFixed(1)}%`;
    }

    if (this.statusEl) {
      if (vehicle.isBoosting) {
        this.statusEl.textContent = 'MINI TURBO!';
        this.statusEl.dataset.state = 'boost';
      } else if (vehicle.isDriftCharged) {
        this.statusEl.textContent = 'TURBO READY';
        this.statusEl.dataset.state = 'charged';
      } else if (vehicle.isDrifting) {
        this.statusEl.textContent = 'DRIFT';
        this.statusEl.dataset.state = 'drift';
      } else if (vehicle.isOffRoad) {
        this.statusEl.textContent = 'OFF-ROAD';
        this.statusEl.dataset.state = 'offroad';
      } else {
        this.statusEl.textContent = 'GRIP';
        this.statusEl.dataset.state = 'grip';
      }
    }

    if (this.wrongWayEl) {
      this.wrongWayEl.hidden = !(showWrongWay && lapState.isWrongWay);
    }

    // Bottom-right compact debug panel
    if (this.dbgSpeedEl) {
      this.dbgSpeedEl.textContent = `${kmh} km/h`;
    }
    if (this.dbgFpsEl) {
      this.dbgFpsEl.textContent = `${Math.round(fps)}`;
    }
    if (this.dbgProgressEl) {
      this.dbgProgressEl.textContent = `${pct}%`;
    }
    if (this.dbgDriftEl) {
      if (vehicle.isBoosting) {
        this.dbgDriftEl.textContent = `BOOST (${vehicle.boostTimer.toFixed(1)}s)`;
      } else if (vehicle.isDriftCharged) {
        this.dbgDriftEl.textContent = `CHARGED (${vehicle.driftChargeTime.toFixed(1)}s)`;
      } else if (vehicle.isDrifting) {
        this.dbgDriftEl.textContent = `DRIFT (${vehicle.driftChargeTime.toFixed(1)}s)`;
      } else {
        this.dbgDriftEl.textContent = 'GRIP';
      }
    }
  }
}
