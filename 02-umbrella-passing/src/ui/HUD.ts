import { GAME_CONFIG } from '../config';

export interface HudSnapshot {
  distance: number;
  wetness: number;
  lives: number;
  hits: number;
  combo: number;
  smartCount: number;
  tiltDeg: number;
  canopyHeight: number;
  umbrellaRadius: number;
  isShrinking: boolean;
  fps: number;
}

const AWKWARD_LINES = ['「あ、すみません…」', '「あっ、失礼しました…」', '「す、すみませんっ」'];

export class HUD {
  private readonly distTextEl: HTMLElement | null;
  private readonly distFillEl: HTMLElement | null;
  private readonly wetTextEl: HTMLElement | null;
  private readonly wetFillEl: HTMLElement | null;
  private readonly livesEl: HTMLElement | null;
  private readonly comboEl: HTMLElement | null;

  private readonly popupEl: HTMLElement | null;
  private readonly hitFlashEl: HTMLElement | null;
  private readonly endBannerEl: HTMLElement | null;
  private readonly endTitleEl: HTMLElement | null;
  private readonly endSubEl: HTMLElement | null;

  // Bottom-right tuning debug panel
  private readonly dbgDistEl: HTMLElement | null;
  private readonly dbgWetEl: HTMLElement | null;
  private readonly dbgHitsEl: HTMLElement | null;
  private readonly dbgAngleEl: HTMLElement | null;
  private readonly dbgHeightEl: HTMLElement | null;
  private readonly dbgFpsEl: HTMLElement | null;

  private popupTimer = 0;
  private hitFlashTimer = 0;

  constructor() {
    this.distTextEl = document.getElementById('hud-dist-text');
    this.distFillEl = document.getElementById('hud-dist-fill');
    this.wetTextEl = document.getElementById('hud-wet-text');
    this.wetFillEl = document.getElementById('hud-wet-fill');
    this.livesEl = document.getElementById('hud-lives');
    this.comboEl = document.getElementById('hud-combo');

    this.popupEl = document.getElementById('feedback-popup');
    this.hitFlashEl = document.getElementById('hit-flash');
    this.endBannerEl = document.getElementById('end-banner');
    this.endTitleEl = document.getElementById('end-title');
    this.endSubEl = document.getElementById('end-sub');

    this.dbgDistEl = document.getElementById('dbg-dist');
    this.dbgWetEl = document.getElementById('dbg-wet');
    this.dbgHitsEl = document.getElementById('dbg-hits');
    this.dbgAngleEl = document.getElementById('dbg-angle');
    this.dbgHeightEl = document.getElementById('dbg-height');
    this.dbgFpsEl = document.getElementById('dbg-fps');
  }

  public showHitFeedback(): void {
    if (this.hitFlashEl) {
      this.hitFlashEl.classList.add('active');
      this.hitFlashTimer = 0.14;
    }
    if (!this.popupEl) return;
    const line = AWKWARD_LINES[Math.floor(Math.random() * AWKWARD_LINES.length)];
    this.popupEl.textContent = `コツン！ ${line}`;
    this.popupEl.dataset.type = 'hit';
    this.popupEl.hidden = false;
    this.popupTimer = 1.15;
  }

  public showSmartFeedback(combo: number): void {
    if (!this.popupEl) return;
    this.popupEl.textContent = combo > 1 ? `スマート！ ${combo} COMBO` : 'スマート！';
    this.popupEl.dataset.type = 'smart';
    this.popupEl.hidden = false;
    this.popupTimer = 0.95;
  }

  public showEndState(title: string, subtitle: string): void {
    if (!this.endBannerEl) return;
    if (this.endTitleEl) this.endTitleEl.textContent = title;
    if (this.endSubEl) this.endSubEl.textContent = subtitle;
    this.endBannerEl.hidden = false;
  }

  public hideEndState(): void {
    if (this.endBannerEl) {
      this.endBannerEl.hidden = true;
    }
    if (this.popupEl) {
      this.popupEl.hidden = true;
    }
    this.popupTimer = 0;
  }

  public update(snapshot: HudSnapshot, dt: number): void {
    const goal = GAME_CONFIG.world.goalDistance;
    const clampedDist = Math.min(snapshot.distance, goal);
    const distPct = (clampedDist / goal) * 100;

    if (this.distTextEl) {
      this.distTextEl.textContent = `${Math.floor(clampedDist)} / ${goal}m`;
    }
    if (this.distFillEl) {
      this.distFillEl.style.width = `${distPct.toFixed(1)}%`;
    }

    const wetPct = Math.round(snapshot.wetness);
    if (this.wetTextEl) {
      this.wetTextEl.textContent = `${wetPct}%`;
    }
    if (this.wetFillEl) {
      this.wetFillEl.style.width = `${wetPct}%`;
      this.wetFillEl.dataset.level =
        wetPct >= 75 ? 'danger' : wetPct >= 45 ? 'warn' : 'safe';
    }

    if (this.livesEl) {
      const filled = '☂'.repeat(Math.max(0, snapshot.lives));
      const empty = '·'.repeat(Math.max(0, GAME_CONFIG.player.maxLives - snapshot.lives));
      this.livesEl.textContent = `${filled}${empty}`;
    }

    if (this.comboEl) {
      this.comboEl.textContent = snapshot.combo > 0 ? `${snapshot.combo} COMBO` : '—';
    }

    if (this.popupTimer > 0) {
      this.popupTimer = Math.max(0, this.popupTimer - dt);
      if (this.popupTimer === 0 && this.popupEl) {
        this.popupEl.hidden = true;
      }
    }

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      if (this.hitFlashTimer === 0 && this.hitFlashEl) {
        this.hitFlashEl.classList.remove('active');
      }
    }

    // Bottom-right tuning debug panel
    if (this.dbgDistEl) this.dbgDistEl.textContent = `${snapshot.distance.toFixed(1)} m`;
    if (this.dbgWetEl) this.dbgWetEl.textContent = `${snapshot.wetness.toFixed(1)} %`;
    if (this.dbgHitsEl) {
      this.dbgHitsEl.textContent = `${snapshot.hits} (Smart: ${snapshot.smartCount})`;
    }
    if (this.dbgAngleEl) {
      const shrinkTag = snapshot.isShrinking ? ' [SHRINK]' : '';
      this.dbgAngleEl.textContent = `${snapshot.tiltDeg >= 0 ? '+' : ''}${snapshot.tiltDeg.toFixed(1)}°${shrinkTag}`;
    }
    if (this.dbgHeightEl) {
      this.dbgHeightEl.textContent = `${snapshot.canopyHeight.toFixed(2)} m (r=${snapshot.umbrellaRadius.toFixed(2)}m)`;
    }
    if (this.dbgFpsEl) this.dbgFpsEl.textContent = `${Math.round(snapshot.fps)}`;
  }
}
