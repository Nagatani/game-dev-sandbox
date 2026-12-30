import { GamepadStatus } from '../core/Input';
import { ControlMode, TrackRecord } from '../core/Storage';
import { TimeOfDay, TimeOfDayOption, WeatherOption, WeatherType } from '../environment/Atmosphere';
import { CourseMetadata, TRACK_CATALOG } from '../track/TrackCatalog';

export type GamePhase = 'TITLE' | 'COUNTDOWN' | 'RACING' | 'RESULT';
export type CourseOption = string | 'random';

export interface RaceSelection {
  courseOption: CourseOption;
  timeOption: TimeOfDayOption;
  weatherOption: WeatherOption;
}

export interface RaceResultSummary {
  courseName: string;
  atmosphereLabel: string;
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

export function formatAtmosphereLabel(time: TimeOfDay, weather: WeatherType): string {
  const timeLabel = time === 'day' ? 'DAY' : time === 'sunset' ? 'SUNSET' : 'NIGHT';
  const weatherLabel = weather === 'clear' ? 'CLEAR' : weather === 'fog' ? 'FOG' : 'RAIN';
  return `${timeLabel} · ${weatherLabel}`;
}

function formatOrdinal(rank: number): string {
  if (rank === 1) return '1ST';
  if (rank === 2) return '2ND';
  if (rank === 3) return '3RD';
  return `${rank}TH`;
}

/**
 * Manages full-screen phase overlays & course/time/weather selection controls.
 */
export class GameStateUI {
  private readonly titleOverlay: HTMLElement | null;
  private readonly titleTrackName: HTMLElement | null;
  private readonly titleTrackMeta: HTMLElement | null;
  private readonly titleBestLap: HTMLElement | null;
  private readonly titleBestTotal: HTMLElement | null;
  private readonly courseSelect: HTMLSelectElement | null;
  private readonly timeSelect: HTMLSelectElement | null;
  private readonly weatherSelect: HTMLSelectElement | null;
  private readonly controlsSelect: HTMLSelectElement | null;
  private readonly gamepadStatusBar: HTMLElement | null;
  private readonly gamepadStatusText: HTMLElement | null;
  private readonly startBtn: HTMLButtonElement | null;

  private readonly countdownBanner: HTMLElement | null;
  private readonly countdownText: HTMLElement | null;

  private readonly resultOverlay: HTMLElement | null;
  private readonly resultCourseMeta: HTMLElement | null;
  private readonly resultRank: HTMLElement | null;
  private readonly resultTotalTime: HTMLElement | null;
  private readonly resultBestLap: HTMLElement | null;
  private readonly resultLapsList: HTMLElement | null;
  private readonly resultRecordBadge: HTMLElement | null;
  private readonly retryBtn: HTMLButtonElement | null;
  private readonly backToTitleBtn: HTMLButtonElement | null;

  private readonly raceHudElements: HTMLElement[];
  private readonly onStart: () => void;
  private readonly onRetry: () => void;
  private readonly onBackToTitle: () => void;
  private readonly onSelectionChange: (selection: RaceSelection) => void;
  private readonly onControlModeChange: (mode: ControlMode) => void;

  constructor(
    initialControlMode: ControlMode,
    onStart: () => void,
    onRetry: () => void,
    onBackToTitle: () => void,
    onSelectionChange: (selection: RaceSelection) => void,
    onControlModeChange: (mode: ControlMode) => void
  ) {
    this.onStart = onStart;
    this.onRetry = onRetry;
    this.onBackToTitle = onBackToTitle;
    this.onSelectionChange = onSelectionChange;
    this.onControlModeChange = onControlModeChange;

    this.titleOverlay = document.getElementById('title-overlay');
    this.titleTrackName = document.getElementById('title-track-name');
    this.titleTrackMeta = document.getElementById('title-track-meta');
    this.titleBestLap = document.getElementById('title-best-lap');
    this.titleBestTotal = document.getElementById('title-best-total');
    this.courseSelect = document.getElementById('select-course') as HTMLSelectElement | null;
    this.timeSelect = document.getElementById('select-time') as HTMLSelectElement | null;
    this.weatherSelect = document.getElementById('select-weather') as HTMLSelectElement | null;
    this.controlsSelect = document.getElementById('select-controls') as HTMLSelectElement | null;
    this.gamepadStatusBar = document.getElementById('gamepad-status-bar');
    this.gamepadStatusText = document.getElementById('gamepad-status-text');
    this.startBtn = document.getElementById('start-race-btn') as HTMLButtonElement | null;

    this.countdownBanner = document.getElementById('countdown-banner');
    this.countdownText = document.getElementById('countdown-text');

    this.resultOverlay = document.getElementById('result-overlay');
    this.resultCourseMeta = document.getElementById('result-course-meta');
    this.resultRank = document.getElementById('result-rank');
    this.resultTotalTime = document.getElementById('result-total-time');
    this.resultBestLap = document.getElementById('result-best-lap');
    this.resultLapsList = document.getElementById('result-laps-list');
    this.resultRecordBadge = document.getElementById('result-record-badge');
    this.retryBtn = document.getElementById('retry-race-btn') as HTMLButtonElement | null;
    this.backToTitleBtn = document.getElementById('back-title-btn') as HTMLButtonElement | null;

    this.raceHudElements = ['hud-race', 'hud-speedo', 'minimap-wrap', 'debug-panel']
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);

    this.populateCourseOptions();
    if (this.controlsSelect) {
      this.controlsSelect.value = initialControlMode;
    }

    this.startBtn?.addEventListener('click', this.onStart);
    this.retryBtn?.addEventListener('click', this.onRetry);
    this.backToTitleBtn?.addEventListener('click', this.onBackToTitle);
    this.courseSelect?.addEventListener('change', this.handleSelectChange);
    this.timeSelect?.addEventListener('change', this.handleSelectChange);
    this.weatherSelect?.addEventListener('change', this.handleSelectChange);
    this.controlsSelect?.addEventListener('change', this.handleControlModeChange);
  }

  public updateGamepadStatus(status: GamepadStatus, mode: ControlMode): void {
    if (this.gamepadStatusBar) {
      this.gamepadStatusBar.dataset.connected = status.connected ? 'true' : 'false';
    }
    if (this.gamepadStatusText) {
      if (status.connected) {
        const shortName =
          status.name.length > 34 ? `${status.name.slice(0, 34)}…` : status.name;
        this.gamepadStatusText.textContent = `GAMEPAD CONNECTED: ${shortName}`;
      } else if (mode === 'gamepad') {
        this.gamepadStatusText.textContent =
          'GAMEPAD: 未接続 — コントローラーのボタンを押してください';
      } else {
        this.gamepadStatusText.textContent = 'GAMEPAD: 未接続（接続＆ボタン押下で認識）';
      }
    }
  }

  public getSelection(): RaceSelection {
    return {
      courseOption: (this.courseSelect?.value as CourseOption) || TRACK_CATALOG[0].id,
      timeOption: (this.timeSelect?.value as TimeOfDayOption) || 'sunset',
      weatherOption: (this.weatherSelect?.value as WeatherOption) || 'clear',
    };
  }

  public updateTitlePreview(
    course: CourseMetadata,
    time: TimeOfDay,
    weather: WeatherType,
    record: TrackRecord
  ): void {
    if (this.titleTrackName) {
      this.titleTrackName.textContent = course.name;
    }
    if (this.titleTrackMeta) {
      this.titleTrackMeta.textContent = `${course.subtitle}  |  ${course.difficulty}  |  ${formatAtmosphereLabel(time, weather)}`;
    }
    if (this.titleBestLap) {
      this.titleBestLap.textContent = formatRaceTime(record.bestLapTime);
    }
    if (this.titleBestTotal) {
      this.titleBestTotal.textContent = formatRaceTime(record.bestTotalTime);
    }
  }

  public setPhase(phase: GamePhase): void {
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
    if (this.resultCourseMeta) {
      this.resultCourseMeta.textContent = `${summary.courseName} — ${summary.atmosphereLabel}`;
    }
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

  public dispose(): void {
    this.startBtn?.removeEventListener('click', this.onStart);
    this.retryBtn?.removeEventListener('click', this.onRetry);
    this.backToTitleBtn?.removeEventListener('click', this.onBackToTitle);
    this.courseSelect?.removeEventListener('change', this.handleSelectChange);
    this.timeSelect?.removeEventListener('change', this.handleSelectChange);
    this.weatherSelect?.removeEventListener('change', this.handleSelectChange);
    this.controlsSelect?.removeEventListener('change', this.handleControlModeChange);
  }

  private readonly handleControlModeChange = (): void => {
    const val = this.controlsSelect?.value as ControlMode | undefined;
    if (val === 'auto' || val === 'keyboard' || val === 'gamepad') {
      this.onControlModeChange(val);
    }
  };

  private populateCourseOptions(): void {
    if (!this.courseSelect) return;
    this.courseSelect.innerHTML = '';

    for (const c of TRACK_CATALOG) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.name} (${c.difficulty})`;
      this.courseSelect.appendChild(opt);
    }

    const randOpt = document.createElement('option');
    randOpt.value = 'random';
    randOpt.textContent = 'RANDOM COURSE';
    this.courseSelect.appendChild(randOpt);
  }

  private readonly handleSelectChange = (): void => {
    this.onSelectionChange(this.getSelection());
  };
}
