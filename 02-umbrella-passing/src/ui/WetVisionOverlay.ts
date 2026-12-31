interface ScreenDroplet {
  x: number; // Normalized 0..1
  y: number; // Normalized 0..1
  radius: number; // px
  speed: number; // Normalized y/s
  trailLen: number;
  alpha: number;
}

const MAX_DROPLETS = 72;

/**
 * Renders animated water droplets sliding down the viewport + subtle wet-film blur
 * proportional to the player's wetness (0..100%).
 */
export class WetVisionOverlay {
  private readonly canvas: HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly blurLayer: HTMLElement | null;
  private readonly droplets: ScreenDroplet[] = [];

  constructor() {
    this.canvas = document.getElementById('wet-vision-canvas') as HTMLCanvasElement | null;
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.blurLayer = document.getElementById('wet-blur-layer');

    for (let i = 0; i < MAX_DROPLETS; i++) {
      this.droplets.push(this.createDroplet(true));
    }
    this.resize();
  }

  public resize(): void {
    if (!this.canvas) return;
    // Half-res canvas is crisp enough for glossy droplets while staying super lightweight
    this.canvas.width = Math.max(320, Math.floor(window.innerWidth * 0.6));
    this.canvas.height = Math.max(240, Math.floor(window.innerHeight * 0.6));
  }

  public clear(): void {
    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    if (this.blurLayer) {
      this.blurLayer.style.opacity = '0';
      this.blurLayer.style.backdropFilter = 'blur(0px)';
    }
  }

  public update(wetness: number, dt: number): void {
    if (!this.canvas || !this.ctx) return;

    const wetRatio = Math.max(0, Math.min(1, wetness / 100));
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    ctx.clearRect(0, 0, w, h);

    // Subtle wet-lens blur & cool tint only when noticeably wet (> 20%)
    if (this.blurLayer) {
      const filmIntensity = Math.max(0, (wetRatio - 0.18) / 0.82);
      const blurPx = filmIntensity * 2.2;
      this.blurLayer.style.opacity = (filmIntensity * 0.85).toFixed(2);
      this.blurLayer.style.backdropFilter = `blur(${blurPx.toFixed(2)}px)`;
    }

    if (wetRatio < 0.04) return;

    const activeCount = Math.floor(wetRatio * MAX_DROPLETS);

    for (let i = 0; i < activeCount; i++) {
      const d = this.droplets[i];
      d.y += d.speed * (0.45 + wetRatio * 0.9) * dt;
      if (d.y > 1.06) {
        const fresh = this.createDroplet(false);
        d.x = fresh.x;
        d.y = fresh.y;
        d.radius = fresh.radius;
        d.speed = fresh.speed;
        d.trailLen = fresh.trailLen;
        d.alpha = fresh.alpha;
      }

      const px = d.x * w;
      const py = d.y * h;
      const r = d.radius * (0.75 + wetRatio * 0.45);
      const a = d.alpha * (0.35 + wetRatio * 0.65);

      // Subtle downward water streak behind sliding droplet
      if (d.trailLen > 0) {
        const grad = ctx.createLinearGradient(px, py - d.trailLen, px, py);
        grad.addColorStop(0, 'rgba(186, 230, 253, 0)');
        grad.addColorStop(1, `rgba(186, 230, 253, ${(a * 0.35).toFixed(3)})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = r * 0.65;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, py - d.trailLen);
        ctx.lineTo(px, py);
        ctx.stroke();
      }

      // Glossy droplet body
      ctx.beginPath();
      ctx.ellipse(px, py, r * 0.86, r * 1.15, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(186, 230, 253, ${(a * 0.34).toFixed(3)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(224, 242, 254, ${(a * 0.55).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Tiny specular highlight dot
      ctx.beginPath();
      ctx.arc(px - r * 0.25, py - r * 0.3, Math.max(1, r * 0.24), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 255, 255, ${(a * 0.8).toFixed(3)})`;
      ctx.fill();
    }
  }

  private createDroplet(randomY: boolean): ScreenDroplet {
    return {
      x: Math.random(),
      y: randomY ? Math.random() : -0.05 - Math.random() * 0.15,
      radius: 2.5 + Math.random() * 5.0,
      speed: 0.04 + Math.random() * 0.14,
      trailLen: 12 + Math.random() * 26,
      alpha: 0.45 + Math.random() * 0.45,
    };
  }
}
