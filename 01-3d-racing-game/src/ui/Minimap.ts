import { TrackData } from '../track/TrackData';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';

export interface MinimapRacer {
  vehicle: VehiclePhysics;
  color: string;
  isPlayer: boolean;
}

/**
 * Lightweight Canvas 2D minimap showing the closed track silhouette
 * and live positions of the player & AI rivals.
 */
export class Minimap {
  private readonly canvas: HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly trackPoints: { x: number; y: number }[] = [];
  private readonly scale: number;
  private readonly offsetX: number;
  private readonly offsetY: number;

  constructor(track: TrackData) {
    this.canvas = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const s of track.samples) {
      if (s.position.x < minX) minX = s.position.x;
      if (s.position.x > maxX) maxX = s.position.x;
      if (s.position.z < minZ) minZ = s.position.z;
      if (s.position.z > maxZ) maxZ = s.position.z;
    }

    const width = this.canvas?.width ?? 148;
    const height = this.canvas?.height ?? 148;
    const pad = 16;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);

    this.scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
    this.offsetX = (width - spanX * this.scale) * 0.5 - minX * this.scale;
    this.offsetY = (height - spanZ * this.scale) * 0.5 - minZ * this.scale;

    for (let i = 0; i < track.samples.length; i += 4) {
      const p = track.samples[i].position;
      this.trackPoints.push({
        x: p.x * this.scale + this.offsetX,
        y: p.z * this.scale + this.offsetY,
      });
    }
  }

  public update(racers: MinimapRacer[]): void {
    if (!this.canvas || !this.ctx || this.trackPoints.length === 0) return;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Track outline
    ctx.beginPath();
    ctx.moveTo(this.trackPoints[0].x, this.trackPoints[0].y);
    for (let i = 1; i < this.trackPoints.length; i++) {
      ctx.lineTo(this.trackPoints[i].x, this.trackPoints[i].y);
    }
    ctx.closePath();

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Start line marker
    const startPt = this.trackPoints[0];
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(startPt.x - 3, startPt.y - 3, 6, 6);

    // Draw AI dots first, then player dot on top
    for (const r of racers) {
      if (r.isPlayer) continue;
      this.drawDot(ctx, r.vehicle.position.x, r.vehicle.position.z, r.color, 3.6, false);
    }
    for (const r of racers) {
      if (!r.isPlayer) continue;
      this.drawDot(ctx, r.vehicle.position.x, r.vehicle.position.z, r.color, 5.0, true);
    }
  }

  private drawDot(
    ctx: CanvasRenderingContext2D,
    wx: number,
    wz: number,
    color: string,
    radius: number,
    highlight: boolean
  ): void {
    const x = wx * this.scale + this.offsetX;
    const y = wz * this.scale + this.offsetY;

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    if (highlight) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }
}
