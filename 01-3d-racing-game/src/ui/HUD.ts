import { VehiclePhysics } from '../vehicle/VehiclePhysics';

export class HUD {
  private readonly speedEl: HTMLElement | null;
  private readonly progressEl: HTMLElement | null;
  private readonly statusEl: HTMLElement | null;
  private readonly trackNameEl: HTMLElement | null;

  constructor(trackName: string) {
    this.speedEl = document.getElementById('hud-speed');
    this.progressEl = document.getElementById('hud-progress');
    this.statusEl = document.getElementById('hud-status');
    this.trackNameEl = document.getElementById('hud-track-name');

    if (this.trackNameEl) {
      this.trackNameEl.textContent = trackName;
    }
  }

  public update(vehicle: VehiclePhysics): void {
    if (this.speedEl) {
      const kmh = Math.round(Math.abs(vehicle.forwardSpeed) * 3.6);
      this.speedEl.textContent = `${kmh}`;
    }

    if (this.progressEl && vehicle.lastQuery) {
      const pct = Math.round(vehicle.lastQuery.progress * 100);
      this.progressEl.textContent = `${pct}%`;
    }

    if (this.statusEl) {
      if (vehicle.isDrifting) {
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
  }
}
