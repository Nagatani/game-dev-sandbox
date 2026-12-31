import { GAME_CONFIG } from '../config';
import { BestRecord, RankGrade } from '../core/Storage';

export type GamePhase = 'TITLE' | 'PLAYING' | 'RESULT';

export interface HudSnapshot {
  distance: number;
  wetness: number;
  lives: number;
  hits: number;
  combo: number;
  smartCount: number;
  guardCount: number;
  score: number;
  tiltDeg: number;
  canopyHeight: number;
  umbrellaRadius: number;
  isShrinking: boolean;
  splashWarningActive: boolean;
  fps: number;
}

export interface RunResultSummary {
  cleared: boolean;
  reasonTitle: string;
  reasonSub: string;
  rank: RankGrade;
  score: number;
  maxCombo: number;
  smartCount: number;
  guardCount: number;
  wetness: number;
  hits: number;
  isNewBestScore: boolean;
  bestRecord: BestRecord;
}

const AWKWARD_LINES = [
  '「あ、すみません…」',
  '「失礼しました…」',
  '「あっ、ごめんなさい…」',
  '「す、すみませんっ」',
];

const SMART_LINES = ['スマート！', 'お見事！', 'スッ…！'];
const GUARD_LINES = ['ナイスガード！ ☂✨', '完璧ブロック！ ☂✨'];

export class HUD {
  private readonly titleOverlay: HTMLElement | null;
  private readonly titleBestScore: HTMLElement | null;
  private readonly titleBestRank: HTMLElement | null;
  private readonly startBtn: HTMLButtonElement | null;

  private readonly resultOverlay: HTMLElement | null;
  private readonly resultTitle: HTMLElement | null;
  private readonly resultSub: HTMLElement | null;
  private readonly resultRank: HTMLElement | null;
  private readonly resultScore: HTMLElement | null;
  private readonly resultNewBest: HTMLElement | null;
  private readonly resultSmart: HTMLElement | null;
  private readonly resultCombo: HTMLElement | null;
  private readonly resultGuard: HTMLElement | null;
  private readonly resultWet: HTMLElement | null;
  private readonly retryBtn: HTMLButtonElement | null;

  private readonly hudMainEl: HTMLElement | null;
  private readonly debugPanelEl: HTMLElement | null;

  private readonly distTextEl: HTMLElement | null;
  private readonly distFillEl: HTMLElement | null;
  private readonly wetTextEl: HTMLElement | null;
  private readonly wetFillEl: HTMLElement | null;
  private readonly livesEl: HTMLElement | null;
  private readonly scoreEl: HTMLElement | null;
  private readonly comboEl: HTMLElement | null;

  private readonly splashWarnEl: HTMLElement | null;
  private readonly popupEl: HTMLElement | null;
  private readonly hitFlashEl: HTMLElement | null;
  private readonly wetDropletsEl: HTMLElement | null;
  private readonly muteBtn: HTMLButtonElement | null;

  private readonly dbgDistEl: HTMLElement | null;
  private readonly dbgWetEl: HTMLElement | null;
  private readonly dbgHitsEl: HTMLElement | null;
  private readonly dbgAngleEl: HTMLElement | null;
  private readonly dbgHeightEl: HTMLElement | null;
  private readonly dbgFpsEl: HTMLElement | null;

  private readonly onStart: () => void;
  private readonly onRetry: () => void;
  private readonly onToggleMute: () => void;

  private popupTimer = 0;
  private hitFlashTimer = 0;

  constructor(
    onStart: () => void,
    onRetry: () => void,
    onToggleMute: () => void,
    initialMuted: boolean
  ) {
    this.onStart = onStart;
    this.onRetry = onRetry;
    this.onToggleMute = onToggleMute;

    this.titleOverlay = document.getElementById('title-overlay');
    this.titleBestScore = document.getElementById('title-best-score');
    this.titleBestRank = document.getElementById('title-best-rank');
    this.startBtn = document.getElementById('start-walk-btn') as HTMLButtonElement | null;

    this.resultOverlay = document.getElementById('result-overlay');
    this.resultTitle = document.getElementById('result-title');
    this.resultSub = document.getElementById('result-sub');
    this.resultRank = document.getElementById('result-rank');
    this.resultScore = document.getElementById('result-score');
    this.resultNewBest = document.getElementById('result-new-best');
    this.resultSmart = document.getElementById('result-smart');
    this.resultCombo = document.getElementById('result-combo');
    this.resultGuard = document.getElementById('result-guard');
    this.resultWet = document.getElementById('result-wet');
    this.retryBtn = document.getElementById('retry-walk-btn') as HTMLButtonElement | null;

    this.hudMainEl = document.getElementById('hud-main');
    this.debugPanelEl = document.getElementById('debug-panel');

    this.distTextEl = document.getElementById('hud-dist-text');
    this.distFillEl = document.getElementById('hud-dist-fill');
    this.wetTextEl = document.getElementById('hud-wet-text');
    this.wetFillEl = document.getElementById('hud-wet-fill');
    this.livesEl = document.getElementById('hud-lives');
    this.scoreEl = document.getElementById('hud-score');
    this.comboEl = document.getElementById('hud-combo');

    this.splashWarnEl = document.getElementById('splash-warning');
    this.popupEl = document.getElementById('feedback-popup');
    this.hitFlashEl = document.getElementById('hit-flash');
    this.wetDropletsEl = document.getElementById('wet-droplets');
    this.muteBtn = document.getElementById('mute-btn') as HTMLButtonElement | null;

    this.dbgDistEl = document.getElementById('dbg-dist');
    this.dbgWetEl = document.getElementById('dbg-wet');
    this.dbgHitsEl = document.getElementById('dbg-hits');
    this.dbgAngleEl = document.getElementById('dbg-angle');
    this.dbgHeightEl = document.getElementById('dbg-height');
    this.dbgFpsEl = document.getElementById('dbg-fps');

    this.setMutedState(initialMuted);
    this.startBtn?.addEventListener('click', this.onStart);
    this.retryBtn?.addEventListener('click', this.onRetry);
    this.muteBtn?.addEventListener('click', this.onToggleMute);
  }

  public setMutedState(muted: boolean): void {
    if (!this.muteBtn) return;
    this.muteBtn.textContent = muted ? '🔇 MUTE' : '🔊 SOUND';
    this.muteBtn.dataset.muted = muted ? 'true' : 'false';
  }

  public setPhase(phase: GamePhase, bestRecord?: BestRecord): void {
    if (this.titleOverlay) this.titleOverlay.hidden = phase !== 'TITLE';
    if (this.resultOverlay) this.resultOverlay.hidden = phase !== 'RESULT';

    const showPlayHud = phase === 'PLAYING';
    if (this.hudMainEl) this.hudMainEl.hidden = !showPlayHud;
    if (this.debugPanelEl) this.debugPanelEl.hidden = !showPlayHud;
    if (!showPlayHud) {
      if (this.splashWarnEl) this.splashWarnEl.hidden = true;
      if (this.popupEl) this.popupEl.hidden = true;
      if (this.wetDropletsEl) this.wetDropletsEl.style.opacity = '0';
      this.popupTimer = 0;
    }

    if (phase === 'TITLE' && bestRecord) {
      if (this.titleBestScore) {
        this.titleBestScore.textContent =
          bestRecord.bestScore > 0 ? `${bestRecord.bestScore.toLocaleString()} pt` : '—';
      }
      if (this.titleBestRank) {
        this.titleBestRank.textContent = bestRecord.bestRank ?? '—';
      }
    }
  }

  public showResult(summary: RunResultSummary): void {
    if (this.resultTitle) this.resultTitle.textContent = summary.reasonTitle;
    if (this.resultSub) this.resultSub.textContent = summary.reasonSub;
    if (this.resultRank) {
      this.resultRank.textContent = summary.cleared ? summary.rank : '—';
      this.resultRank.dataset.rank = summary.cleared ? summary.rank : 'FAIL';
    }
    if (this.resultScore) {
      this.resultScore.textContent = `${summary.score.toLocaleString()} pt`;
    }
    if (this.resultNewBest) {
      this.resultNewBest.hidden = !summary.isNewBestScore;
    }
    if (this.resultSmart) this.resultSmart.textContent = `${summary.smartCount} 回`;
    if (this.resultCombo) this.resultCombo.textContent = `${summary.maxCombo} COMBO`;
    if (this.resultGuard) this.resultGuard.textContent = `${summary.guardCount} 回`;
    if (this.resultWet) this.resultWet.textContent = `${Math.round(summary.wetness)}%`;
  }

  public showHitFeedback(): void {
    this.triggerFlash('hit');
    const line = AWKWARD_LINES[Math.floor(Math.random() * AWKWARD_LINES.length)];
    this.showPopup(`コツン！ ${line}`, 'hit', 1.15);
  }

  public showSmartFeedback(combo: number): void {
    const label = SMART_LINES[Math.floor(Math.random() * SMART_LINES.length)];
    this.showPopup(combo > 1 ? `${label} ${combo} COMBO` : label, 'smart', 0.95);
  }

  public showSplashGuardFeedback(): void {
    const label = GUARD_LINES[Math.floor(Math.random() * GUARD_LINES.length)];
    this.showPopup(label, 'guard', 1.05);
  }

  public showSplashSoakedFeedback(): void {
    this.triggerFlash('splash');
    this.showPopup('バシャッ！ 水しぶきを浴びた…', 'hit', 1.15);
  }

  public showWallScrapeFeedback(): void {
    if (this.popupTimer > 0.3) return; // Don't overwrite major hit/smart popups
    this.showPopup('ガサッ！（壁に傘が擦れた）', 'wall', 0.7);
  }

  public showPoleBumpFeedback(): void {
    if (this.popupTimer > 0.3) return;
    this.showPopup('カンッ！（街灯に傘が当たった）', 'wall', 0.75);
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
    if (this.wetDropletsEl) {
      const dropletOpacity = Math.max(0, Math.min(0.9, (snapshot.wetness - 20) / 80));
      this.wetDropletsEl.style.opacity = dropletOpacity.toFixed(2);
    }

    if (this.livesEl) {
      const filled = '☂'.repeat(Math.max(0, snapshot.lives));
      const empty = '·'.repeat(Math.max(0, GAME_CONFIG.player.maxLives - snapshot.lives));
      this.livesEl.textContent = `${filled}${empty}`;
    }

    if (this.scoreEl) {
      this.scoreEl.textContent = `${snapshot.score.toLocaleString()} pt`;
    }

    if (this.comboEl) {
      this.comboEl.textContent = snapshot.combo > 0 ? `${snapshot.combo} COMBO` : '—';
    }

    if (this.splashWarnEl) {
      this.splashWarnEl.hidden = !snapshot.splashWarningActive;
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
      this.dbgHitsEl.textContent = `${snapshot.hits} (Smart:${snapshot.smartCount} Guard:${snapshot.guardCount})`;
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

  public dispose(): void {
    this.startBtn?.removeEventListener('click', this.onStart);
    this.retryBtn?.removeEventListener('click', this.onRetry);
    this.muteBtn?.removeEventListener('click', this.onToggleMute);
  }

  private showPopup(text: string, type: 'smart' | 'hit' | 'guard' | 'wall', duration: number): void {
    if (!this.popupEl) return;
    this.popupEl.textContent = text;
    this.popupEl.dataset.type = type;
    this.popupEl.hidden = false;
    this.popupTimer = duration;
  }

  private triggerFlash(kind: 'hit' | 'splash'): void {
    if (!this.hitFlashEl) return;
    this.hitFlashEl.dataset.kind = kind;
    this.hitFlashEl.classList.add('active');
    this.hitFlashTimer = 0.16;
  }
}
