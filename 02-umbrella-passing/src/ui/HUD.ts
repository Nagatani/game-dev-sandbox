import { GAME_CONFIG } from '../config';
import { BestRecord, RankGrade } from '../core/Storage';

export type GamePhase = 'TITLE' | 'PLAYING' | 'RESULT';

export interface HudSnapshot {
  elapsedTime: number;
  distance: number;
  dryDistance: number;
  walkSpeed: number;
  wetness: number;
  umbrellaHits: number;
  bodyHits: number;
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
  clearTimeSec: number;
  rank: RankGrade;
  score: number;
  dryDistance: number;
  maxCombo: number;
  smartCount: number;
  guardCount: number;
  umbrellaHits: number;
  bodyHits: number;
  wetness: number;
  isNewBestScore: boolean;
  isNewBestTime: boolean;
  bestRecord: BestRecord;
}

const UMBRELLA_HIT_LINES = [
  'コツン！ 傘が当たった',
  '「あ、傘がすみません…」',
  'コツン！ 傘の縁が接触',
];
const BODY_HIT_LINES = [
  'ドスン！ 人とぶつかった',
  '「あっ、ごめんなさい！」',
];
const SMART_LINES = ['スマート！', 'お見事！', 'スッ…！'];
const GUARD_LINES = ['ナイスガード！ ☂✨', '完璧ブロック！ ☂✨'];

export function formatTime(sec: number | null): string {
  if (sec === null) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  const centis = Math.floor((sec * 100) % 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export class HUD {
  private readonly titleOverlay: HTMLElement | null;
  private readonly titleBestScore: HTMLElement | null;
  private readonly titleBestTime: HTMLElement | null;
  private readonly titleBestRank: HTMLElement | null;
  private readonly startBtn: HTMLButtonElement | null;

  private readonly resultOverlay: HTMLElement | null;
  private readonly resultHeadline: HTMLElement | null;
  private readonly resultTime: HTMLElement | null;
  private readonly resultRank: HTMLElement | null;
  private readonly resultScore: HTMLElement | null;
  private readonly resultNewBest: HTMLElement | null;
  private readonly resultDryDist: HTMLElement | null;
  private readonly resultHits: HTMLElement | null;
  private readonly resultSmart: HTMLElement | null;
  private readonly resultGuard: HTMLElement | null;
  private readonly retryBtn: HTMLButtonElement | null;

  private readonly hudMainEl: HTMLElement | null;
  private readonly debugPanelEl: HTMLElement | null;
  private readonly touchControlsEl: HTMLElement | null;

  private readonly timeEl: HTMLElement | null;
  private readonly speedEl: HTMLElement | null;
  private readonly distTextEl: HTMLElement | null;
  private readonly distFillEl: HTMLElement | null;
  private readonly wetTextEl: HTMLElement | null;
  private readonly wetFillEl: HTMLElement | null;
  private readonly scoreEl: HTMLElement | null;
  private readonly comboEl: HTMLElement | null;

  private readonly splashWarnEl: HTMLElement | null;
  private readonly popupEl: HTMLElement | null;
  private readonly hitFlashEl: HTMLElement | null;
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
    this.titleBestTime = document.getElementById('title-best-time');
    this.titleBestRank = document.getElementById('title-best-rank');
    this.startBtn = document.getElementById('start-walk-btn') as HTMLButtonElement | null;

    this.resultOverlay = document.getElementById('result-overlay');
    this.resultHeadline = document.getElementById('result-headline');
    this.resultTime = document.getElementById('result-time');
    this.resultRank = document.getElementById('result-rank');
    this.resultScore = document.getElementById('result-score');
    this.resultNewBest = document.getElementById('result-new-best');
    this.resultDryDist = document.getElementById('result-dry-dist');
    this.resultHits = document.getElementById('result-hits');
    this.resultSmart = document.getElementById('result-smart');
    this.resultGuard = document.getElementById('result-guard');
    this.retryBtn = document.getElementById('retry-walk-btn') as HTMLButtonElement | null;

    this.hudMainEl = document.getElementById('hud-main');
    this.debugPanelEl = document.getElementById('debug-panel');
    this.touchControlsEl = document.getElementById('touch-controls');

    this.timeEl = document.getElementById('hud-time');
    this.speedEl = document.getElementById('hud-speed');
    this.distTextEl = document.getElementById('hud-dist-text');
    this.distFillEl = document.getElementById('hud-dist-fill');
    this.wetTextEl = document.getElementById('hud-wet-text');
    this.wetFillEl = document.getElementById('hud-wet-fill');
    this.scoreEl = document.getElementById('hud-score');
    this.comboEl = document.getElementById('hud-combo');

    this.splashWarnEl = document.getElementById('splash-warning');
    this.popupEl = document.getElementById('feedback-popup');
    this.hitFlashEl = document.getElementById('hit-flash');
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
    if (this.touchControlsEl) this.touchControlsEl.hidden = !showPlayHud;
    if (!showPlayHud) {
      if (this.splashWarnEl) this.splashWarnEl.hidden = true;
      if (this.popupEl) this.popupEl.hidden = true;
      this.popupTimer = 0;
    }

    if (phase === 'TITLE' && bestRecord) {
      if (this.titleBestScore) {
        this.titleBestScore.textContent =
          bestRecord.bestScore > 0 ? `${bestRecord.bestScore.toLocaleString()} pt` : '—';
      }
      if (this.titleBestTime) {
        this.titleBestTime.textContent = formatTime(bestRecord.bestTimeSec);
      }
      if (this.titleBestRank) {
        this.titleBestRank.textContent = bestRecord.bestRank ?? '—';
      }
    }
  }

  public showResult(summary: RunResultSummary): void {
    const sCfg = GAME_CONFIG.scoring;
    if (this.resultHeadline) {
      if (summary.clearTimeSec <= sCfg.targetClearTimeSec) {
        this.resultHeadline.textContent = '電車に間に合った！';
      } else if (summary.clearTimeSec <= sCfg.lateClearTimeSec) {
        this.resultHeadline.textContent = '駆け込み乗車セーフ！';
      } else {
        this.resultHeadline.textContent = '乗り遅れた…（次の電車待ち）';
      }
    }
    if (this.resultTime) {
      this.resultTime.textContent = `タイム ${formatTime(summary.clearTimeSec)}（目標 ${formatTime(sCfg.targetClearTimeSec)} 以内）`;
    }
    if (this.resultRank) {
      this.resultRank.textContent = summary.rank;
      this.resultRank.dataset.rank = summary.rank;
    }
    if (this.resultScore) {
      this.resultScore.textContent = `${summary.score.toLocaleString()} pt`;
    }
    if (this.resultNewBest) {
      const hasNew = summary.isNewBestScore || summary.isNewBestTime;
      this.resultNewBest.hidden = !hasNew;
      if (hasNew) {
        this.resultNewBest.textContent = summary.isNewBestTime
          ? 'NEW BEST TIME!'
          : 'NEW BEST SCORE!';
      }
    }
    if (this.resultDryDist) {
      this.resultDryDist.textContent = `${Math.round(summary.dryDistance)} / ${GAME_CONFIG.world.goalDistance}m`;
    }
    if (this.resultHits) {
      this.resultHits.textContent = `傘 ${summary.umbrellaHits} / 体 ${summary.bodyHits}`;
    }
    if (this.resultSmart) {
      this.resultSmart.textContent = `${summary.smartCount} 回 (Max ${summary.maxCombo})`;
    }
    if (this.resultGuard) {
      this.resultGuard.textContent = `${summary.guardCount} 回`;
    }
  }

  public showUmbrellaHitFeedback(penalty: number): void {
    this.triggerFlash('hit');
    const line = UMBRELLA_HIT_LINES[Math.floor(Math.random() * UMBRELLA_HIT_LINES.length)];
    this.showPopup(`${line} (-${penalty}pt)`, 'hit', 1.1);
  }

  public showBodyHitFeedback(penalty: number): void {
    this.triggerFlash('hit');
    const line = BODY_HIT_LINES[Math.floor(Math.random() * BODY_HIT_LINES.length)];
    this.showPopup(`${line} (-${penalty}pt)`, 'body', 1.25);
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

  public showMirrorStartFeedback(): void {
    if (this.popupTimer > 0.35) return;
    this.showPopup('あっ、同じ方向に…！（お見合い！）', 'mirror', 0.85);
  }

  public showMirrorDodgeFeedback(points: number): void {
    this.showPopup(`お見合い回避！ +${points}pt`, 'smart', 1.05);
  }

  public showWallScrapeFeedback(): void {
    if (this.popupTimer > 0.3) return;
    this.showPopup('ガサッ！（壁に擦れて減速）', 'wall', 0.7);
  }

  public showPoleBumpFeedback(): void {
    if (this.popupTimer > 0.3) return;
    this.showPopup('カンッ！（街灯に当たって減速）', 'wall', 0.75);
  }

  public update(snapshot: HudSnapshot, dt: number): void {
    const goal = GAME_CONFIG.world.goalDistance;
    const clampedDist = Math.min(snapshot.distance, goal);
    const distPct = (clampedDist / goal) * 100;

    if (this.timeEl) {
      this.timeEl.textContent = formatTime(snapshot.elapsedTime);
    }
    if (this.speedEl) {
      this.speedEl.textContent = `${snapshot.walkSpeed.toFixed(1)} m/s`;
    }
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

    if (this.scoreEl) {
      this.scoreEl.textContent = `${Math.max(0, Math.round(snapshot.score)).toLocaleString()} pt`;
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

    // Bottom-right compact debug panel
    if (this.dbgDistEl) {
      this.dbgDistEl.textContent = `${snapshot.distance.toFixed(1)}m (Dry ${Math.floor(snapshot.dryDistance)}m)`;
    }
    if (this.dbgWetEl) this.dbgWetEl.textContent = `${snapshot.wetness.toFixed(1)} %`;
    if (this.dbgHitsEl) {
      this.dbgHitsEl.textContent = `傘:${snapshot.umbrellaHits} 体:${snapshot.bodyHits} (Smart:${snapshot.smartCount})`;
    }
    if (this.dbgAngleEl) {
      const shrinkTag = snapshot.isShrinking ? ' [SHRINK]' : '';
      this.dbgAngleEl.textContent = `${snapshot.tiltDeg >= 0 ? '+' : ''}${snapshot.tiltDeg.toFixed(1)}°${shrinkTag}`;
    }
    if (this.dbgHeightEl) {
      this.dbgHeightEl.textContent = `${snapshot.canopyHeight.toFixed(2)}m (r=${snapshot.umbrellaRadius.toFixed(2)}m)`;
    }
    if (this.dbgFpsEl) this.dbgFpsEl.textContent = `${Math.round(snapshot.fps)}`;
  }

  public dispose(): void {
    this.startBtn?.removeEventListener('click', this.onStart);
    this.retryBtn?.removeEventListener('click', this.onRetry);
    this.muteBtn?.removeEventListener('click', this.onToggleMute);
  }

  private showPopup(
    text: string,
    type: 'smart' | 'hit' | 'body' | 'guard' | 'wall' | 'mirror',
    duration: number
  ): void {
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
