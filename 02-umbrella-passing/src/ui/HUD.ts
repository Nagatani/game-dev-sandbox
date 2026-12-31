import { GAME_CONFIG } from '../config';
import {
  DailyMission,
  GameMode,
  getCommuterTitle,
  PlayerProfile,
  RankGrade,
} from '../core/Storage';
import { ApproachingPedestrianCue, PedestrianType } from '../entities/PedestrianManager';
import { ApproachingCarCue } from '../entities/TrafficManager';
import { getUmbrellaSkin, UMBRELLA_SKINS, UmbrellaSkinId } from '../player/UmbrellaSkins';

export type GamePhase = 'TITLE' | 'PLAYING' | 'PAUSED' | 'RESULT';

export interface HudCallbacks {
  onStart: () => void;
  onRetry: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onResume: () => void;
  onReturnToTitle: () => void;
  onSelectMode: (mode: GameMode) => void;
  onSelectSkin: (skinId: UmbrellaSkinId) => void;
}

export interface HudSnapshot {
  mode: GameMode;
  elapsedTime: number;
  targetTimeSec: number;
  pbTimeSec: number | null;
  pbDistance: number;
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
  windForceX: number;
  splashWarningActive: boolean;
  splashWarningUrgency: number;
  approachingPedestrians: ApproachingPedestrianCue[];
  approachingCars: ApproachingCarCue[];
  fps: number;
}

export interface RunResultSummary {
  mode: GameMode;
  reachedGoal: boolean;
  clearTimeSec: number;
  targetTimeSec: number;
  distance: number;
  rank: RankGrade;
  score: number;
  timeBonus: number;
  wetnessPenalty: number;
  carSplashPenalty: number;
  hitPenalty: number;
  bonusScore: number;
  dryDistance: number;
  maxCombo: number;
  smartCount: number;
  guardCount: number;
  splashHits: number;
  umbrellaHits: number;
  bodyHits: number;
  wetness: number;
  isNewBestScore: boolean;
  isNewBestTime: boolean;
  isNewBestDistance: boolean;
  earnedShizuku: number;
  missionBonusShizuku: number;
  streakBonusShizuku: number;
  newlyCompletedMissions: DailyMission[];
  newlyUnlockedSkins: UmbrellaSkinId[];
  profile: PlayerProfile;
}

const PED_NOTE_ICON: Record<PedestrianType, string> = {
  standard: '☂',
  tall: '↑高',
  short: '↓低',
  phone: '📱',
  pair: '👥',
};

const MODE_DESCRIPTIONS: Record<GameMode, string> = {
  standard: 'どしゃ降りの歩道300m、傘をさばいて駅改札へ急げ！',
  storm: '突風が吹き荒れる暴風雨の300m！スコア1.35倍のハードモード！',
  endless: '濡れ度100%で終了！終わらない雨の夜道をどこまで進めるか挑戦！',
};

const MODE_START_LABELS: Record<GameMode, string> = {
  standard: '駅へ向かう (START)',
  storm: '豪雨へ挑む (START)',
  endless: '夜道へ出発 (START)',
};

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
  private readonly titleCareerRank: HTMLElement | null;
  private readonly titleShizuku: HTMLElement | null;
  private readonly titleStreak: HTMLElement | null;
  private readonly titleModeDesc: HTMLElement | null;
  private readonly titleBestPrimaryLabel: HTMLElement | null;
  private readonly titleBestScore: HTMLElement | null;
  private readonly titleBestTime: HTMLElement | null;
  private readonly titleBestRank: HTMLElement | null;
  private readonly titleMissionsHeading: HTMLElement | null;
  private readonly titleEquippedSkin: HTMLElement | null;
  private readonly titleMissionsList: HTMLElement | null;
  private readonly modeTabBtns: HTMLButtonElement[];
  private readonly startBtn: HTMLButtonElement | null;
  private readonly openWardrobeBtn: HTMLButtonElement | null;

  private readonly wardrobeOverlay: HTMLElement | null;
  private readonly wardrobeShizuku: HTMLElement | null;
  private readonly wardrobeGrid: HTMLElement | null;
  private readonly closeWardrobeBtn: HTMLButtonElement | null;

  private readonly pauseOverlay: HTMLElement | null;
  private readonly pauseBtn: HTMLButtonElement | null;
  private readonly resumeBtn: HTMLButtonElement | null;
  private readonly pauseRetryBtn: HTMLButtonElement | null;
  private readonly pauseTitleBtn: HTMLButtonElement | null;

  private readonly resultOverlay: HTMLElement | null;
  private readonly resultModeKicker: HTMLElement | null;
  private readonly resultHeadline: HTMLElement | null;
  private readonly resultTime: HTMLElement | null;
  private readonly resultRank: HTMLElement | null;
  private readonly resultScore: HTMLElement | null;
  private readonly resultNewBest: HTMLElement | null;
  private readonly resultDryLabel: HTMLElement | null;
  private readonly resultDryDist: HTMLElement | null;
  private readonly resultSmart: HTMLElement | null;
  private readonly resultBdTimeLabel: HTMLElement | null;
  private readonly resultBdTime: HTMLElement | null;
  private readonly resultBdWetLabel: HTMLElement | null;
  private readonly resultBdWet: HTMLElement | null;
  private readonly resultBdSplashLabel: HTMLElement | null;
  private readonly resultBdSplash: HTMLElement | null;
  private readonly resultBdHitLabel: HTMLElement | null;
  private readonly resultBdHit: HTMLElement | null;
  private readonly resultCareerTitle: HTMLElement | null;
  private readonly resultShizukuGain: HTMLElement | null;
  private readonly resultUnlockBanner: HTMLElement | null;
  private readonly resultMissionClears: HTMLElement | null;
  private readonly retryBtn: HTMLButtonElement | null;
  private readonly resultTitleBtn: HTMLButtonElement | null;

  private readonly hudMainEl: HTMLElement | null;
  private readonly debugPanelEl: HTMLElement | null;
  private readonly touchControlsEl: HTMLElement | null;
  private readonly edgeLanesEl: HTMLElement | null;
  private readonly edgeLaneRightEl: HTMLElement | null;
  private readonly leftPedPool: HTMLDivElement[] = [];
  private readonly rightPedPool: HTMLDivElement[] = [];
  private readonly rightCarPool: HTMLDivElement[] = [];

  private readonly timeEl: HTMLElement | null;
  private readonly speedEl: HTMLElement | null;
  private readonly countdownEl: HTMLElement | null;
  private readonly paceEl: HTMLElement | null;
  private readonly distLabelEl: HTMLElement | null;
  private readonly distTextEl: HTMLElement | null;
  private readonly distFillEl: HTMLElement | null;
  private readonly wetTextEl: HTMLElement | null;
  private readonly wetPenaltyEl: HTMLElement | null;
  private readonly wetFillEl: HTMLElement | null;
  private readonly scoreEl: HTMLElement | null;
  private readonly comboEl: HTMLElement | null;

  private readonly windBannerEl: HTMLElement | null;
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

  private readonly callbacks: HudCallbacks;
  private readonly modeTabCleanups: (() => void)[] = [];

  private popupTimer = 0;
  private hitFlashTimer = 0;
  private wardrobeOpen = false;
  private lastProfile: PlayerProfile | null = null;
  private currentMode: GameMode = 'standard';

  constructor(callbacks: HudCallbacks, initialMuted: boolean) {
    this.callbacks = callbacks;

    this.titleOverlay = document.getElementById('title-overlay');
    this.titleCareerRank = document.getElementById('title-career-rank');
    this.titleShizuku = document.getElementById('title-shizuku');
    this.titleStreak = document.getElementById('title-streak');
    this.titleModeDesc = document.getElementById('title-mode-desc');
    this.titleBestPrimaryLabel = document.getElementById('title-best-primary-label');
    this.titleBestScore = document.getElementById('title-best-score');
    this.titleBestTime = document.getElementById('title-best-time');
    this.titleBestRank = document.getElementById('title-best-rank');
    this.titleMissionsHeading = document.getElementById('title-missions-heading');
    this.titleEquippedSkin = document.getElementById('title-equipped-skin');
    this.titleMissionsList = document.getElementById('title-missions-list');
    this.modeTabBtns = Array.from(
      document.querySelectorAll<HTMLButtonElement>('.mode-tab')
    );
    this.startBtn = document.getElementById('start-walk-btn') as HTMLButtonElement | null;
    this.openWardrobeBtn = document.getElementById(
      'open-wardrobe-btn'
    ) as HTMLButtonElement | null;

    this.wardrobeOverlay = document.getElementById('wardrobe-overlay');
    this.wardrobeShizuku = document.getElementById('wardrobe-shizuku');
    this.wardrobeGrid = document.getElementById('wardrobe-grid');
    this.closeWardrobeBtn = document.getElementById(
      'close-wardrobe-btn'
    ) as HTMLButtonElement | null;

    this.pauseOverlay = document.getElementById('pause-overlay');
    this.pauseBtn = document.getElementById('pause-btn') as HTMLButtonElement | null;
    this.resumeBtn = document.getElementById('resume-walk-btn') as HTMLButtonElement | null;
    this.pauseRetryBtn = document.getElementById(
      'pause-retry-btn'
    ) as HTMLButtonElement | null;
    this.pauseTitleBtn = document.getElementById(
      'pause-title-btn'
    ) as HTMLButtonElement | null;

    this.resultOverlay = document.getElementById('result-overlay');
    this.resultModeKicker = document.getElementById('result-mode-kicker');
    this.resultHeadline = document.getElementById('result-headline');
    this.resultTime = document.getElementById('result-time');
    this.resultRank = document.getElementById('result-rank');
    this.resultScore = document.getElementById('result-score');
    this.resultNewBest = document.getElementById('result-new-best');
    this.resultDryLabel = document.getElementById('result-dry-label');
    this.resultDryDist = document.getElementById('result-dry-dist');
    this.resultSmart = document.getElementById('result-smart');
    this.resultBdTimeLabel = document.getElementById('result-bd-time-label');
    this.resultBdTime = document.getElementById('result-bd-time');
    this.resultBdWetLabel = document.getElementById('result-bd-wet-label');
    this.resultBdWet = document.getElementById('result-bd-wet');
    this.resultBdSplashLabel = document.getElementById('result-bd-splash-label');
    this.resultBdSplash = document.getElementById('result-bd-splash');
    this.resultBdHitLabel = document.getElementById('result-bd-hit-label');
    this.resultBdHit = document.getElementById('result-bd-hit');
    this.resultCareerTitle = document.getElementById('result-career-title');
    this.resultShizukuGain = document.getElementById('result-shizuku-gain');
    this.resultUnlockBanner = document.getElementById('result-unlock-banner');
    this.resultMissionClears = document.getElementById('result-mission-clears');
    this.retryBtn = document.getElementById('retry-walk-btn') as HTMLButtonElement | null;
    this.resultTitleBtn = document.getElementById(
      'result-title-btn'
    ) as HTMLButtonElement | null;

    this.hudMainEl = document.getElementById('hud-main');
    this.debugPanelEl = document.getElementById('debug-panel');
    this.touchControlsEl = document.getElementById('touch-controls');
    this.edgeLanesEl = document.getElementById('edge-lanes');
    this.edgeLaneRightEl = document.getElementById('edge-lane-right');

    const leftNotesHost = document.getElementById('edge-notes-left');
    const rightNotesHost = document.getElementById('edge-notes-right');
    if (leftNotesHost) {
      for (let i = 0; i < 10; i++) {
        const el = document.createElement('div');
        el.className = 'edge-note edge-note-ped';
        el.hidden = true;
        leftNotesHost.appendChild(el);
        this.leftPedPool.push(el);
      }
    }
    if (rightNotesHost) {
      for (let i = 0; i < 10; i++) {
        const el = document.createElement('div');
        el.className = 'edge-note edge-note-ped';
        el.hidden = true;
        rightNotesHost.appendChild(el);
        this.rightPedPool.push(el);
      }
      for (let i = 0; i < 3; i++) {
        const el = document.createElement('div');
        el.className = 'edge-note edge-note-car';
        el.textContent = '🚗💦';
        el.hidden = true;
        rightNotesHost.appendChild(el);
        this.rightCarPool.push(el);
      }
    }

    this.timeEl = document.getElementById('hud-time');
    this.speedEl = document.getElementById('hud-speed');
    this.countdownEl = document.getElementById('hud-countdown');
    this.paceEl = document.getElementById('hud-pace');
    this.distLabelEl = document.getElementById('hud-dist-label');
    this.distTextEl = document.getElementById('hud-dist-text');
    this.distFillEl = document.getElementById('hud-dist-fill');
    this.wetTextEl = document.getElementById('hud-wet-text');
    this.wetPenaltyEl = document.getElementById('hud-wet-penalty');
    this.wetFillEl = document.getElementById('hud-wet-fill');
    this.scoreEl = document.getElementById('hud-score');
    this.comboEl = document.getElementById('hud-combo');

    this.windBannerEl = document.getElementById('wind-banner');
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

    this.startBtn?.addEventListener('click', this.callbacks.onStart);
    this.retryBtn?.addEventListener('click', this.callbacks.onRetry);
    this.muteBtn?.addEventListener('click', this.callbacks.onToggleMute);
    this.pauseBtn?.addEventListener('click', this.callbacks.onPause);
    this.resumeBtn?.addEventListener('click', this.callbacks.onResume);
    this.pauseRetryBtn?.addEventListener('click', this.callbacks.onRetry);
    this.pauseTitleBtn?.addEventListener('click', this.callbacks.onReturnToTitle);
    this.resultTitleBtn?.addEventListener('click', this.callbacks.onReturnToTitle);
    this.openWardrobeBtn?.addEventListener('click', this.handleOpenWardrobe);
    this.closeWardrobeBtn?.addEventListener('click', this.handleCloseWardrobe);

    for (const btn of this.modeTabBtns) {
      const handler = (): void => {
        const mode = btn.dataset.mode as GameMode | undefined;
        if (mode === 'standard' || mode === 'storm' || mode === 'endless') {
          this.callbacks.onSelectMode(mode);
        }
      };
      btn.addEventListener('click', handler);
      this.modeTabCleanups.push(() => btn.removeEventListener('click', handler));
    }
  }

  public isWardrobeOpen(): boolean {
    return this.wardrobeOpen;
  }

  public closeWardrobe(): void {
    this.wardrobeOpen = false;
    if (this.wardrobeOverlay) this.wardrobeOverlay.hidden = true;
  }

  public setMutedState(muted: boolean): void {
    if (!this.muteBtn) return;
    this.muteBtn.textContent = muted ? '🔇 MUTE' : '🔊 SOUND';
    this.muteBtn.dataset.muted = muted ? 'true' : 'false';
  }

  public setPhase(phase: GamePhase, profile?: PlayerProfile, mode?: GameMode): void {
    if (profile) this.lastProfile = profile;
    if (mode) this.currentMode = mode;

    if (phase !== 'TITLE') {
      this.closeWardrobe();
    }

    if (this.titleOverlay) this.titleOverlay.hidden = phase !== 'TITLE';
    if (this.pauseOverlay) this.pauseOverlay.hidden = phase !== 'PAUSED';
    if (this.resultOverlay) this.resultOverlay.hidden = phase !== 'RESULT';

    const showPlayHud = phase === 'PLAYING' || phase === 'PAUSED';
    if (this.hudMainEl) this.hudMainEl.hidden = !showPlayHud;
    if (this.debugPanelEl) this.debugPanelEl.hidden = !showPlayHud;
    if (this.touchControlsEl) this.touchControlsEl.hidden = phase !== 'PLAYING';
    if (this.edgeLanesEl) this.edgeLanesEl.hidden = phase !== 'PLAYING';
    if (this.pauseBtn) this.pauseBtn.hidden = phase !== 'PLAYING';

    if (phase !== 'PLAYING') {
      if (this.splashWarnEl) this.splashWarnEl.hidden = true;
      if (this.windBannerEl) this.windBannerEl.hidden = true;
      if (this.popupEl && phase !== 'PAUSED') this.popupEl.hidden = true;
      this.clearEdgeNotes();
      if (phase !== 'PAUSED') this.popupTimer = 0;
    }

    if (phase === 'TITLE' && this.lastProfile) {
      this.renderTitleMeta(this.lastProfile, this.currentMode);
    }
  }

  public renderTitleMeta(profile: PlayerProfile, mode: GameMode): void {
    this.lastProfile = profile;
    this.currentMode = mode;

    const titleInfo = getCommuterTitle(profile.lifetimeShizuku);
    if (this.titleCareerRank) {
      this.titleCareerRank.textContent = `Lv.${titleInfo.level} ${titleInfo.title}`;
    }
    if (this.titleShizuku) {
      this.titleShizuku.textContent = `💧 ${profile.shizuku.toLocaleString()}`;
    }
    if (this.titleStreak) {
      this.titleStreak.hidden = profile.streakDays <= 0;
      this.titleStreak.textContent = `🔥 ${profile.streakDays}日連続`;
    }

    if (this.titleModeDesc) {
      this.titleModeDesc.textContent = MODE_DESCRIPTIONS[mode];
    }
    if (this.startBtn) {
      this.startBtn.textContent = MODE_START_LABELS[mode];
    }

    for (const btn of this.modeTabBtns) {
      btn.dataset.active = btn.dataset.mode === mode ? 'true' : 'false';
    }

    const rec = profile.records[mode];
    if (this.titleBestPrimaryLabel) {
      this.titleBestPrimaryLabel.textContent = mode === 'endless' ? 'BEST DIST' : 'BEST TIME';
    }
    if (this.titleBestTime) {
      this.titleBestTime.textContent =
        mode === 'endless'
          ? rec.bestDistance > 0
            ? `${rec.bestDistance}m`
            : '—'
          : formatTime(rec.bestTimeSec);
    }
    if (this.titleBestScore) {
      this.titleBestScore.textContent =
        rec.bestScore > 0 ? `${rec.bestScore.toLocaleString()} pt` : '—';
    }
    if (this.titleBestRank) {
      this.titleBestRank.textContent = rec.bestRank ?? '—';
    }

    if (this.titleMissionsHeading) {
      this.titleMissionsHeading.textContent =
        profile.missionRound > 0
          ? `ボーナスミッション #${profile.missionRound + 1}`
          : '今日のミッション';
    }
    if (this.titleEquippedSkin) {
      const skin = getUmbrellaSkin(profile.equippedSkin);
      this.titleEquippedSkin.textContent = `装備: ${skin.name}`;
    }

    if (this.titleMissionsList) {
      this.titleMissionsList.innerHTML = '';
      for (const m of profile.missions) {
        const li = document.createElement('li');
        li.className = 'mission-item';
        li.dataset.done = m.completed ? 'true' : 'false';

        const titleSpan = document.createElement('span');
        titleSpan.textContent = m.completed ? `✓ ${m.title}` : `• ${m.title}`;

        const meta = document.createElement('span');
        meta.className = 'mission-meta';
        const progText =
          m.kind === 'dry_clear' || m.kind === 'no_body_hit' || m.kind === 'storm_clear'
            ? m.completed
              ? '達成'
              : '未達成'
            : `${Math.min(m.progress, m.target)}/${m.target}`;
        meta.innerHTML = `${progText} <strong class="mission-reward">+${m.reward}💧</strong>`;

        li.append(titleSpan, meta);
        this.titleMissionsList.appendChild(li);
      }
    }

    if (this.wardrobeOpen) {
      this.renderWardrobe(profile);
    }
  }

  public showResult(summary: RunResultSummary): void {
    const sCfg = GAME_CONFIG.scoring;
    const modeLabel = GAME_CONFIG.modes[summary.mode].label;
    if (this.resultModeKicker) {
      this.resultModeKicker.textContent =
        summary.mode === 'endless'
          ? `${modeLabel} — ENDLESS RUN`
          : `${modeLabel} — STATION ARRIVED!`;
    }

    if (this.resultHeadline) {
      if (summary.mode === 'endless') {
        this.resultHeadline.textContent =
          summary.distance >= 400 ? '雨夜の達人ラン！' : 'ずぶ濡れ限界到達！';
      } else if (summary.clearTimeSec <= summary.targetTimeSec) {
        this.resultHeadline.textContent =
          summary.mode === 'storm' ? '豪雨を突破した！' : '電車に間に合った！';
      } else if (summary.clearTimeSec <= sCfg.lateClearTimeSec) {
        this.resultHeadline.textContent = '駆け込み乗車セーフ！';
      } else {
        this.resultHeadline.textContent = '乗り遅れた…（次の電車待ち）';
      }
    }

    if (this.resultTime) {
      if (summary.mode === 'endless') {
        this.resultTime.textContent = `到達距離 ${Math.round(summary.distance)}m ・ タイム ${formatTime(summary.clearTimeSec)}`;
      } else {
        this.resultTime.textContent = `タイム ${formatTime(summary.clearTimeSec)}（目標 ${formatTime(summary.targetTimeSec)} 以内）`;
      }
    }

    if (this.resultRank) {
      this.resultRank.textContent = summary.rank;
      this.resultRank.dataset.rank = summary.rank;
    }
    if (this.resultScore) {
      this.resultScore.textContent = `${summary.score.toLocaleString()} pt`;
    }
    if (this.resultNewBest) {
      const hasNew =
        summary.isNewBestScore || summary.isNewBestTime || summary.isNewBestDistance;
      this.resultNewBest.hidden = !hasNew;
      if (hasNew) {
        this.resultNewBest.textContent = summary.isNewBestDistance
          ? 'NEW BEST DISTANCE!'
          : summary.isNewBestTime
            ? 'NEW BEST TIME!'
            : 'NEW BEST SCORE!';
      }
    }

    if (this.resultDryLabel) {
      this.resultDryLabel.textContent =
        summary.mode === 'endless' ? '到達距離 / 乾歩距離' : '濡れずに歩いた距離';
    }
    if (this.resultDryDist) {
      this.resultDryDist.textContent =
        summary.mode === 'endless'
          ? `${Math.round(summary.distance)}m (${Math.round(summary.dryDistance)}m)`
          : `${Math.round(summary.dryDistance)} / ${GAME_CONFIG.world.goalDistance}m`;
    }
    if (this.resultSmart) {
      this.resultSmart.textContent = `${summary.smartCount} / ${summary.guardCount} 回`;
    }

    if (this.resultBdTimeLabel) {
      this.resultBdTimeLabel.textContent =
        summary.mode === 'endless'
          ? 'コンボ・回避ボーナス'
          : summary.mode === 'storm'
            ? 'タイムボーナス（豪雨1.35x込）'
            : 'タイムボーナス';
    }
    if (this.resultBdTime) {
      const val = summary.mode === 'endless' ? summary.bonusScore : summary.timeBonus;
      this.resultBdTime.textContent = `+${val.toLocaleString()} pt`;
    }

    if (this.resultBdWetLabel) {
      this.resultBdWetLabel.textContent =
        summary.mode === 'endless'
          ? '最終濡れ度（100%で終了）'
          : `濡れ減点（濡れ度 ${Math.round(summary.wetness)}%）`;
    }
    if (this.resultBdWet) {
      if (summary.mode === 'endless') {
        this.resultBdWet.textContent = `${Math.round(summary.wetness)}%`;
        this.resultBdWet.dataset.zero = 'false';
      } else {
        this.resultBdWet.textContent = `-${summary.wetnessPenalty.toLocaleString()} pt`;
        this.resultBdWet.dataset.zero = summary.wetnessPenalty === 0 ? 'true' : 'false';
      }
    }
    if (this.resultBdSplashLabel) {
      this.resultBdSplashLabel.textContent = `車水しぶき被弾（${summary.splashHits}回）`;
    }
    if (this.resultBdSplash) {
      this.resultBdSplash.textContent = `-${summary.carSplashPenalty.toLocaleString()} pt`;
      this.resultBdSplash.dataset.zero = summary.carSplashPenalty === 0 ? 'true' : 'false';
    }
    if (this.resultBdHitLabel) {
      this.resultBdHitLabel.textContent = `接触減点（傘 ${summary.umbrellaHits} / 体 ${summary.bodyHits}）`;
    }
    if (this.resultBdHit) {
      this.resultBdHit.textContent = `-${summary.hitPenalty.toLocaleString()} pt`;
      this.resultBdHit.dataset.zero = summary.hitPenalty === 0 ? 'true' : 'false';
    }

    // Progression & Mission Rewards
    const titleInfo = getCommuterTitle(summary.profile.lifetimeShizuku);
    if (this.resultCareerTitle) {
      this.resultCareerTitle.textContent = `Lv.${titleInfo.level} ${titleInfo.title}（所持 ${summary.profile.shizuku.toLocaleString()}💧）`;
    }
    if (this.resultShizukuGain) {
      const extras: string[] = [];
      if (summary.streakBonusShizuku > 0) extras.push(`連続+${summary.streakBonusShizuku}`);
      if (summary.missionBonusShizuku > 0) extras.push(`任務+${summary.missionBonusShizuku}`);
      this.resultShizukuGain.textContent =
        extras.length > 0
          ? `+${summary.earnedShizuku} 💧 (${extras.join(' / ')})`
          : `+${summary.earnedShizuku} 💧`;
    }

    if (this.resultUnlockBanner) {
      if (summary.newlyUnlockedSkins.length > 0) {
        const names = summary.newlyUnlockedSkins
          .map((id) => getUmbrellaSkin(id).name)
          .join(' / ');
        this.resultUnlockBanner.textContent = `☂ 新しい傘を解放！ 「${names}」`;
        this.resultUnlockBanner.hidden = false;
      } else {
        this.resultUnlockBanner.hidden = true;
      }
    }

    if (this.resultMissionClears) {
      if (summary.newlyCompletedMissions.length > 0) {
        this.resultMissionClears.innerHTML = '';
        for (const m of summary.newlyCompletedMissions) {
          const li = document.createElement('li');
          li.textContent = `🎉 ミッション達成: ${m.title} (+${m.reward}💧)`;
          this.resultMissionClears.appendChild(li);
        }
        this.resultMissionClears.hidden = false;
      } else {
        this.resultMissionClears.hidden = true;
      }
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

  public showSplashSoakedFeedback(penalty: number, wetnessDelta: number): void {
    this.triggerFlash('splash');
    this.showPopup(
      `バシャッ！ 水しぶき直撃！ -${penalty}pt (濡れ+${wetnessDelta}%)`,
      'splash_hit',
      1.5
    );
  }

  public showMirrorStartFeedback(): void {
    if (this.popupTimer > 0.35) return;
    this.showPopup('あっ、同じ方向に…！（お見合い！）', 'mirror', 0.85);
  }

  public showMirrorDodgeFeedback(points: number): void {
    this.showPopup(`お見合い回避！ +${points}pt`, 'smart', 1.05);
  }

  public showMilestoneFeedback(label: string): void {
    this.showPopup(label, 'milestone', 1.45);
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
    const isEndless = snapshot.mode === 'endless';
    const goal = GAME_CONFIG.world.goalDistance;
    const clampedDist = isEndless ? snapshot.distance : Math.min(snapshot.distance, goal);
    const distPct = isEndless ? ((snapshot.distance % 100) / 100) * 100 : (clampedDist / goal) * 100;

    if (this.timeEl) {
      this.timeEl.textContent = formatTime(snapshot.elapsedTime);
    }
    if (this.speedEl) {
      this.speedEl.textContent = `${snapshot.walkSpeed.toFixed(1)} m/s`;
    }

    // Train departure countdown & Personal Best pace comparison
    if (this.countdownEl) {
      if (isEndless) {
        this.countdownEl.textContent =
          snapshot.pbDistance > 0
            ? `自己ベスト ${snapshot.pbDistance}m`
            : '濡れ度100%で終了';
        this.countdownEl.dataset.urgent = snapshot.wetness >= 80 ? 'true' : 'false';
      } else {
        const rem = snapshot.targetTimeSec - snapshot.elapsedTime;
        if (rem >= 0) {
          this.countdownEl.textContent = `発車まで ${rem.toFixed(1)}s`;
          this.countdownEl.dataset.urgent = rem <= 10 ? 'true' : 'false';
        } else {
          this.countdownEl.textContent = `発車超過 +${Math.abs(rem).toFixed(1)}s`;
          this.countdownEl.dataset.urgent = 'true';
        }
      }
    }

    if (this.paceEl) {
      if (!isEndless && snapshot.pbTimeSec !== null && snapshot.distance >= 15) {
        const expectedAtDist = snapshot.pbTimeSec * (clampedDist / goal);
        const delta = snapshot.elapsedTime - expectedAtDist;
        this.paceEl.hidden = false;
        this.paceEl.dataset.ahead = delta <= 0 ? 'true' : 'false';
        this.paceEl.textContent = `PB ${delta <= 0 ? '' : '+'}${delta.toFixed(1)}s`;
      } else {
        this.paceEl.hidden = true;
      }
    }

    if (this.distLabelEl) {
      this.distLabelEl.textContent = isEndless ? '歩行距離' : '駅改札まで';
    }
    if (this.distTextEl) {
      this.distTextEl.textContent = isEndless
        ? `${Math.floor(snapshot.distance)}m`
        : `${Math.floor(clampedDist)} / ${goal}m`;
    }
    if (this.distFillEl) {
      this.distFillEl.style.width = `${distPct.toFixed(1)}%`;
    }

    const wetPct = Math.round(snapshot.wetness);
    if (this.wetTextEl) {
      this.wetTextEl.textContent = `${wetPct}%`;
    }
    if (this.wetPenaltyEl) {
      if (isEndless) {
        this.wetPenaltyEl.textContent = wetPct >= 75 ? '危険!' : '';
      } else {
        const estPen = Math.round(
          snapshot.wetness * GAME_CONFIG.scoring.wetnessPenaltyPerPercent
        );
        this.wetPenaltyEl.textContent = estPen > 0 ? `(-${estPen}pt)` : '';
      }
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

    // Storm wind gust banner
    if (this.windBannerEl) {
      if (Math.abs(snapshot.windForceX) > 0.25) {
        this.windBannerEl.hidden = false;
        this.windBannerEl.textContent =
          snapshot.windForceX > 0
            ? '💨 強風！ 右へ流される →'
            : '💨 強風！ ← 左へ流される';
      } else {
        this.windBannerEl.hidden = true;
      }
    }

    if (this.splashWarnEl) {
      this.splashWarnEl.hidden = !snapshot.splashWarningActive;
    }

    this.updateEdgeLanes(
      snapshot.approachingPedestrians,
      snapshot.approachingCars,
      snapshot.splashWarningUrgency
    );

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
    this.startBtn?.removeEventListener('click', this.callbacks.onStart);
    this.retryBtn?.removeEventListener('click', this.callbacks.onRetry);
    this.muteBtn?.removeEventListener('click', this.callbacks.onToggleMute);
    this.pauseBtn?.removeEventListener('click', this.callbacks.onPause);
    this.resumeBtn?.removeEventListener('click', this.callbacks.onResume);
    this.pauseRetryBtn?.removeEventListener('click', this.callbacks.onRetry);
    this.pauseTitleBtn?.removeEventListener('click', this.callbacks.onReturnToTitle);
    this.resultTitleBtn?.removeEventListener('click', this.callbacks.onReturnToTitle);
    this.openWardrobeBtn?.removeEventListener('click', this.handleOpenWardrobe);
    this.closeWardrobeBtn?.removeEventListener('click', this.handleCloseWardrobe);
    for (const cleanup of this.modeTabCleanups) {
      cleanup();
    }
    this.modeTabCleanups.length = 0;
  }

  private readonly handleOpenWardrobe = (): void => {
    this.wardrobeOpen = true;
    if (this.wardrobeOverlay) this.wardrobeOverlay.hidden = false;
    if (this.lastProfile) {
      this.renderWardrobe(this.lastProfile);
    }
  };

  private readonly handleCloseWardrobe = (): void => {
    this.closeWardrobe();
  };

  private renderWardrobe(profile: PlayerProfile): void {
    if (this.wardrobeShizuku) {
      this.wardrobeShizuku.textContent = `💧 ${profile.shizuku.toLocaleString()}`;
    }
    if (!this.wardrobeGrid) return;

    this.wardrobeGrid.innerHTML = '';
    for (const skin of UMBRELLA_SKINS) {
      const unlocked = profile.unlockedSkins.includes(skin.id);
      const equipped = profile.equippedSkin === skin.id;
      const canBuy = !unlocked && profile.shizuku >= skin.cost;

      const card = document.createElement('div');
      card.className = 'skin-card';
      card.dataset.equipped = equipped ? 'true' : 'false';

      const top = document.createElement('div');
      top.className = 'skin-top';

      const swatch = document.createElement('div');
      swatch.className = 'skin-swatch';
      swatch.style.background = skin.swatch;

      const info = document.createElement('div');
      const nameEl = document.createElement('div');
      nameEl.className = 'skin-name';
      nameEl.textContent = skin.name;
      const subEl = document.createElement('div');
      subEl.className = 'skin-sub';
      subEl.textContent = skin.subtitle;
      info.append(nameEl, subEl);
      top.append(swatch, info);

      const hintEl = document.createElement('div');
      hintEl.className = 'skin-hint';
      hintEl.textContent = unlocked ? '✓ 解放済み' : `条件: ${skin.unlockHint}`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'skin-action-btn';
      if (equipped) {
        btn.textContent = '装備中';
        btn.dataset.state = 'equipped';
        btn.disabled = true;
      } else if (unlocked) {
        btn.textContent = 'この傘を使う';
        btn.addEventListener('click', () => this.callbacks.onSelectSkin(skin.id));
      } else if (canBuy) {
        btn.textContent = `💧 ${skin.cost.toLocaleString()} で解放＆装備`;
        btn.addEventListener('click', () => this.callbacks.onSelectSkin(skin.id));
      } else {
        btn.textContent = `🔒 💧 ${skin.cost.toLocaleString()}`;
        btn.disabled = true;
      }

      card.append(top, hintEl, btn);
      this.wardrobeGrid.appendChild(card);
    }
  }

  private showPopup(
    text: string,
    type:
      | 'smart'
      | 'hit'
      | 'body'
      | 'guard'
      | 'wall'
      | 'mirror'
      | 'splash_hit'
      | 'milestone',
    duration: number
  ): void {
    if (!this.popupEl) return;
    this.popupEl.textContent = text;
    this.popupEl.dataset.type = type;
    this.popupEl.hidden = false;
    this.popupTimer = duration;
  }

  private clearEdgeNotes(): void {
    for (const el of this.leftPedPool) el.hidden = true;
    for (const el of this.rightPedPool) el.hidden = true;
    for (const el of this.rightCarPool) el.hidden = true;
    if (this.edgeLaneRightEl) {
      this.edgeLaneRightEl.dataset.carAlert = 'false';
      this.edgeLaneRightEl.style.setProperty('--car-urgency', '0');
    }
  }

  private updateEdgeLanes(
    peds: ApproachingPedestrianCue[],
    cars: ApproachingCarCue[],
    carUrgency: number
  ): void {
    let lIdx = 0;
    let rIdx = 0;

    for (const p of peds) {
      const topPct = 4 + p.progress * 80;
      const icon = PED_NOTE_ICON[p.kind];

      if ((p.side === 'left' || p.side === 'both') && lIdx < this.leftPedPool.length) {
        const el = this.leftPedPool[lIdx++];
        el.hidden = false;
        el.style.top = `${topPct.toFixed(1)}%`;
        el.dataset.kind = p.kind;
        el.dataset.urgent = p.urgent ? 'true' : 'false';
        el.textContent = icon;
      }
      if ((p.side === 'right' || p.side === 'both') && rIdx < this.rightPedPool.length) {
        const el = this.rightPedPool[rIdx++];
        el.hidden = false;
        el.style.top = `${topPct.toFixed(1)}%`;
        el.dataset.kind = p.kind;
        el.dataset.urgent = p.urgent ? 'true' : 'false';
        el.textContent = icon;
      }
    }

    for (let i = lIdx; i < this.leftPedPool.length; i++) {
      this.leftPedPool[i].hidden = true;
    }
    for (let i = rIdx; i < this.rightPedPool.length; i++) {
      this.rightPedPool[i].hidden = true;
    }

    let cIdx = 0;
    for (const car of cars) {
      if (cIdx >= this.rightCarPool.length) break;
      const el = this.rightCarPool[cIdx++];
      const topPct = 4 + car.progress * 80;
      el.hidden = false;
      el.style.top = `${topPct.toFixed(1)}%`;
      el.dataset.urgent = car.urgent ? 'true' : 'false';
    }
    for (let i = cIdx; i < this.rightCarPool.length; i++) {
      this.rightCarPool[i].hidden = true;
    }

    if (this.edgeLaneRightEl) {
      const hasCar = cars.length > 0;
      this.edgeLaneRightEl.dataset.carAlert = hasCar ? 'true' : 'false';
      this.edgeLaneRightEl.style.setProperty(
        '--car-urgency',
        hasCar ? Math.max(0.25, carUrgency).toFixed(2) : '0'
      );
    }
  }

  private triggerFlash(kind: 'hit' | 'splash'): void {
    if (!this.hitFlashEl) return;
    this.hitFlashEl.dataset.kind = kind;
    this.hitFlashEl.classList.add('active');
    this.hitFlashTimer = 0.16;
  }
}
