import { TrackRecord } from '../core/Storage';

export type GamePhase = 'TITLE' | 'COUNTDOWN' | 'RACING' | 'RESULT';

export interface RaceResultSummary {
  rank: number;
  totalRacers: number;
  totalTime: number;
  lapTimes: number[];
  bestLapTime: number | null;
  savedRecord: TrackRecord;
  isNewBestLap: boolean;
  isNewBestTotal: boolean;
}

export function formatRaceTime(seconds: number | null): string {
  if (seconds === null) return '--:--.--';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const centis = Math.floor((seconds * 100) % 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function formatOrdinal(rank: number): string {
  if (rank === 1) return '1ST';
  if (rank === 2) return '2ND';
  if (rank === 3) return '3RD';
  return `${rank}TH`;
}

/**
 * Manages full-screen phase overlays:
 * - TITLE screen with saved track records & start action
 * - COUNTDOWN (3 - 2 - 1 - GO!) banner
 * - RESULT screen with rank, lap splits, localStorage record badges & instant retry
 */
export class GameStateUI {
  private readonly titleOverlay: HTMLElement | null;
  private readonly titleTrackName: HTMLElement | null;
  private readonly titleBestLap: HTMLElement | null;
  private readonly titleBestTotal: HTMLElement | null;
  private readonly startBtn: HTMLButtonElement | null;

  private readonly countdownBanner: HTMLElement | null;
  private readonly countdownText: HTMLElement | null;

  private readonly resultOverlay: HTMLElement | null;
  private readonly resultRank: HTMLElement | null;
  private readonly resultTotalTime: HTMLElement | null;
  private readonly resultBestLap: HTMLElement | null;
  private readonly resultLapsList: HTMLElement | null;
  private readonly resultRecordBadge: HTMLElement | null;
  private readonly retryBtn: HTMLButtonElement | null;

  private readonly raceHudElements: HTMLElement[];
  private readonly onStart: () => void;
  private readonly onRetry: () => void;

  constructor(
    trackName: string,
    onStart: () => void,
    onRetry: () => void
  ) {
    this.onStart = onStart;
    this.onRetry = onRetry;
    this.titleOverlay = document.getElementById('title-overlay');
    this.titleTrackName = document.getElementById('title-track-name');
    this.titleBestLap = document.getElementById('title-best-lap');
    this.titleBestTotal = document.getElementById('title-best-total');
    this.startBtn = document.getElementById('start-race-btn') as HTMLButtonElement | null;

    this.countdownBanner = document.getElementById('countdown-banner');
    this.countdownText = document.getElementById('countdown-text');

    this.resultOverlay = document.getElementById('result-overlay');
    this.resultRank = document.getElementById('result-rank');
    this.resultTotalTime = document.getElementById('result-total-time');
    this.resultBestLap = document.getElementById('result-best-lap');
    this.resultLapsList = document.getElementById('result-laps-list');
    this.resultRecordBadge = document.getElementById('result-record-badge');
    this.retryBtn = document.getElementById('retry-race-btn') as HTMLButtonElement | null;

    this.raceHudElements = ['hud-race', 'hud-speedo', 'minimap-wrap', 'debug-panel']
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);

    if (this.titleTrackName) {
      this.titleTrackName.textContent = trackName;
    }

    this.startBtn?.addEventListener('click', this.onStart);
    this.retryBtn?.addEventListener('click', this.onRetry);
  }

  public dispose(): void {
    this.startBtn?.removeEventListener('click', this.onStart);
    this.retryBtn?.removeEventListener('click', this.onRetry);
  }

  public setPhase(phase: GamePhase, record?: TrackRecord): void {
    if (this.titleOverlay) {
      this.titleOverlay.hidden = phase !== 'TITLE';
    }
    if (this.resultOverlay) {
      this.resultOverlay.hidden = phase !== 'RESULT';
    }
    if (this.countdownBanner && phase !== 'COUNTDOWN' && phase !== 'RACING') {
      this.countdownBanner.hidden = true;
    }

    const showRaceHud = phase === 'COUNTDOWN' || phase === 'RACING';
    for (const el of this.raceHudElements) {
      el.hidden = !showRaceHud;
    }

    if (phase === 'TITLE' && record) {
      this.updateTitleRecords(record);
    }
  }

  public updateTitleRecords(record: TrackRecord): void {
    if (this.titleBestLap) {
      this.titleBestLap.textContent = formatRaceTime(record.bestLapTime);
    }
    if (this.titleBestTotal) {
      this.titleBestTotal.textContent = formatRaceTime(record.bestTotalTime);
    }
  }

  public showCountdown(text: string | null, isGo = false): void {
    if (!this.countdownBanner || !this.countdownText) return;
    if (!text) {
      this.countdownBanner.hidden = true;
      return;
    }
    this.countdownBanner.hidden = false;
    this.countdownText.textContent = text;
    this.countdownText.dataset.go = isGo ? 'true' : 'false';
  }

  public showResult(summary: RaceResultSummary): void {
    if (this.resultRank) {
      this.resultRank.textContent = `${formatOrdinal(summary.rank)} / ${summary.totalRacers}`;
    }
    if (this.resultTotalTime) {
      this.resultTotalTime.textContent = formatRaceTime(summary.totalTime);
    }
    if (this.resultBestLap) {
      this.resultBestLap.textContent = formatRaceTime(summary.savedRecord.bestLapTime);
    }
    if (this.resultRecordBadge) {
      const isNew = summary.isNewBestLap || summary.isNewBestTotal;
      this.resultRecordBadge.hidden = !isNew;
      if (isNew) {
        this.resultRecordBadge.textContent = summary.isNewBestTotal
          ? 'NEW COURSE RECORD!'
          : 'NEW BEST LAP!';
      }
    }
    if (this.resultLapsList) {
      this.resultLapsList.innerHTML = summary.lapTimes
        .map(
          (t, idx) =>
            `<div class="result-lap-row"><span>LAP ${idx + 1}</span><strong>${formatRaceTime(t)}</strong></div>`
        )
        .join('');
    }
  }
}
