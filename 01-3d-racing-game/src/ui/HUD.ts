import { LapState } from '../track/LapTracker';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';

function formatTime(seconds: number | null): string {
  if (seconds === null) return '--:--.--';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const centis = Math.floor((seconds * 100) % 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export class HUD {
  private readonly speedEl: HTMLElement | null;
  private readonly statusEl: HTMLElement | null;
  private readonly trackNameEl: HTMLElement | null;
  private readonly lapEl: HTMLElement | null;
  private readonly cpEl: HTMLElement | null;
  private readonly lapTimeEl: HTMLElement | null;
  private readonly bestTimeEl: HTMLElement | null;
  private readonly wrongWayEl: HTMLElement | null;

  // Bottom-right compact debug panel elements
  private readonly dbgSpeedEl: HTMLElement | null;
  private readonly dbgFpsEl: HTMLElement | null;
  private readonly dbgProgressEl: HTMLElement | null;
  private readonly dbgDriftEl: HTMLElement | null;

  constructor(trackName: string) {
    this.speedEl = document.getElementById('hud-speed');
    this.statusEl = document.getElementById('hud-status');
    this.trackNameEl = document.getElementById('hud-track-name');
    this.lapEl = document.getElementById('hud-lap');
    this.cpEl = document.getElementById('hud-cp');
    this.lapTimeEl = document.getElementById('hud-lap-time');
    this.bestTimeEl = document.getElementById('hud-best-time');
    this.wrongWayEl = document.getElementById('wrong-way-banner');

    this.dbgSpeedEl = document.getElementById('dbg-speed');
    this.dbgFpsEl = document.getElementById('dbg-fps');
    this.dbgProgressEl = document.getElementById('dbg-progress');
    this.dbgDriftEl = document.getElementById('dbg-drift');

    if (this.trackNameEl) {
      this.trackNameEl.textContent = trackName;
    }
  }

  public update(vehicle: VehiclePhysics, lapState: LapState, fps: number): void {
    const kmh = Math.round(Math.abs(vehicle.forwardSpeed) * 3.6);
    const pct = vehicle.lastQuery ? Math.round(vehicle.lastQuery.progress * 100) : 0;

    if (this.speedEl) {
      this.speedEl.textContent = `${kmh}`;
    }

    if (this.lapEl) {
      this.lapEl.textContent = `LAP ${lapState.lap}`;
    }

    if (this.cpEl) {
      this.cpEl.textContent = `CP ${lapState.passedCheckpoints}/${lapState.totalCheckpoints - 1}`;
    }

    if (this.lapTimeEl) {
      this.lapTimeEl.textContent = formatTime(lapState.currentLapTime);
    }

    if (this.bestTimeEl) {
      this.bestTimeEl.textContent = formatTime(lapState.bestLapTime);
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
      this.wrongWayEl.hidden = !lapState.isWrongWay;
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
