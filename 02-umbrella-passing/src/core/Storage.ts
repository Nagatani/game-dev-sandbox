import { getUmbrellaSkin, UMBRELLA_SKINS, UmbrellaSkinId } from '../player/UmbrellaSkins';

export type GameMode = 'standard' | 'storm' | 'endless';
export type RankGrade = 'S+' | 'S' | 'A' | 'B' | 'C';

export interface ModeRecord {
  bestScore: number;
  bestTimeSec: number | null;
  bestDistance: number;
  bestRank: RankGrade | null;
  bestMaxCombo: number;
  clears: number;
}

export interface CareerStats {
  totalRuns: number;
  totalDistanceM: number;
  totalSmartPasses: number;
  totalSplashGuards: number;
  totalMirrorDodges: number;
}

export type MissionKind =
  | 'smart_run'
  | 'guard_run'
  | 'combo_run'
  | 'dry_clear'
  | 'no_body_hit'
  | 'mirror_run'
  | 'storm_clear'
  | 'endless_dist'
  | 'total_dist_day'
  | 'total_smart_day';

export interface DailyMission {
  id: string;
  kind: MissionKind;
  title: string;
  target: number;
  progress: number;
  reward: number;
  completed: boolean;
}

export interface PlayerProfile {
  version: 3;
  records: Record<GameMode, ModeRecord>;
  stats: CareerStats;
  shizuku: number;
  lifetimeShizuku: number;
  unlockedSkins: UmbrellaSkinId[];
  equippedSkin: UmbrellaSkinId;
  streakDays: number;
  lastPlayDate: string | null;
  missionDate: string;
  missionRound: number;
  missions: DailyMission[];
}

/** Backwards-compatible alias for single-mode display */
export interface BestRecord {
  bestScore: number;
  bestTimeSec: number | null;
  bestDistance: number;
  bestRank: RankGrade | null;
  bestMaxCombo: number;
}

export interface RunStatsInput {
  mode: GameMode;
  score: number;
  clearTimeSec: number;
  distance: number;
  rank: RankGrade;
  maxCombo: number;
  smartCount: number;
  guardCount: number;
  mirrorCount: number;
  bodyHits: number;
  wetness: number;
  reachedGoal: boolean;
}

export interface RunCommitOutcome {
  profile: PlayerProfile;
  isNewBestScore: boolean;
  isNewBestTime: boolean;
  isNewBestDistance: boolean;
  earnedShizuku: number;
  missionBonusShizuku: number;
  streakBonusShizuku: number;
  newlyCompletedMissions: DailyMission[];
  newlyUnlockedSkins: UmbrellaSkinId[];
  allMissionsRefreshed: boolean;
}

export interface CommuterTitleInfo {
  level: number;
  title: string;
  nextThreshold: number | null;
  progressRatio: number;
}

const STORAGE_KEY_V3 = 'umbrella_passing_profile_v3';
const LEGACY_STORAGE_KEY_V2 = 'umbrella_passing_best_v2';
const MUTE_KEY = 'umbrella_passing_muted_v1';

const RANK_ORDER: Record<RankGrade, number> = { C: 1, B: 2, A: 3, S: 4, 'S+': 5 };

const COMMUTER_TITLES: { threshold: number; title: string }[] = [
  { threshold: 0, title: '雨宿り見習い' },
  { threshold: 500, title: '傘さし通勤者' },
  { threshold: 1500, title: '歩道のさばき手' },
  { threshold: 3200, title: 'すれ違いの達人' },
  { threshold: 6000, title: '雨夜の舞踏家' },
  { threshold: 10000, title: '終電の伝説' },
];

export function getCommuterTitle(lifetimeShizuku: number): CommuterTitleInfo {
  let idx = 0;
  for (let i = 0; i < COMMUTER_TITLES.length; i++) {
    if (lifetimeShizuku >= COMMUTER_TITLES[i].threshold) {
      idx = i;
    }
  }
  const current = COMMUTER_TITLES[idx];
  const next = COMMUTER_TITLES[idx + 1] ?? null;
  const progressRatio = next
    ? Math.max(
        0,
        Math.min(
          1,
          (lifetimeShizuku - current.threshold) / (next.threshold - current.threshold)
        )
      )
    : 1;
  return {
    level: idx + 1,
    title: current.title,
    nextThreshold: next ? next.threshold : null,
    progressRatio,
  };
}

export function getLocalDateString(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPreviousDateString(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) - 1);
  return getLocalDateString(dt);
}

function emptyModeRecord(): ModeRecord {
  return {
    bestScore: 0,
    bestTimeSec: null,
    bestDistance: 0,
    bestRank: null,
    bestMaxCombo: 0,
    clears: 0,
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

const MISSION_TEMPLATES: Omit<DailyMission, 'id' | 'progress' | 'completed'>[] = [
  { kind: 'smart_run', title: '1プレイでスマート回避を5回決める', target: 5, reward: 220 },
  { kind: 'guard_run', title: '1プレイで水しぶきを2回ガードする', target: 2, reward: 240 },
  { kind: 'combo_run', title: '最大5コンボ以上を達成する', target: 5, reward: 250 },
  { kind: 'dry_clear', title: '濡れ度15%以下で駅に到着する', target: 15, reward: 280 },
  { kind: 'no_body_hit', title: '体接触0回で駅に到着する', target: 1, reward: 240 },
  { kind: 'mirror_run', title: 'お見合い回避を1回決める', target: 1, reward: 230 },
  { kind: 'storm_clear', title: '豪雨タイムアタックを完走する', target: 1, reward: 320 },
  { kind: 'endless_dist', title: 'エンドレス夜道で250m以上歩く', target: 250, reward: 300 },
  { kind: 'total_dist_day', title: '今日の累計歩行距離 600m 達成', target: 600, reward: 260 },
  { kind: 'total_smart_day', title: '今日の累計スマート回避 10回達成', target: 10, reward: 280 },
];

export function generateDailyMissions(dateStr: string, round: number): DailyMission[] {
  let seed = hashSeed(`${dateStr}#r${round}`);
  const nextRand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const pool = [...MISSION_TEMPLATES];
  const picked: DailyMission[] = [];
  for (let i = 0; i < 3 && pool.length > 0; i++) {
    const idx = Math.floor(nextRand() * pool.length);
    const tpl = pool.splice(idx, 1)[0];
    picked.push({
      id: `${dateStr}_r${round}_${tpl.kind}`,
      kind: tpl.kind,
      title: tpl.title,
      target: tpl.target,
      progress: 0,
      reward: tpl.reward + round * 40,
      completed: false,
    });
  }
  return picked;
}

function createDefaultProfile(today: string): PlayerProfile {
  return {
    version: 3,
    records: {
      standard: emptyModeRecord(),
      storm: emptyModeRecord(),
      endless: emptyModeRecord(),
    },
    stats: {
      totalRuns: 0,
      totalDistanceM: 0,
      totalSmartPasses: 0,
      totalSplashGuards: 0,
      totalMirrorDodges: 0,
    },
    shizuku: 0,
    lifetimeShizuku: 0,
    unlockedSkins: ['clear_vinyl'],
    equippedSkin: 'clear_vinyl',
    streakDays: 0,
    lastPlayDate: null,
    missionDate: today,
    missionRound: 0,
    missions: generateDailyMissions(today, 0),
  };
}

function finiteNonNeg(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : fallback;
}

function sanitizeRank(val: unknown): RankGrade | null {
  if (val === 'S+' || val === 'S' || val === 'A' || val === 'B' || val === 'C') {
    return val;
  }
  return null;
}

function sanitizeModeRecord(raw: Partial<ModeRecord> | undefined): ModeRecord {
  return {
    bestScore: finiteNonNeg(raw?.bestScore),
    bestTimeSec:
      typeof raw?.bestTimeSec === 'number' &&
      Number.isFinite(raw.bestTimeSec) &&
      raw.bestTimeSec > 0
        ? raw.bestTimeSec
        : null,
    bestDistance: finiteNonNeg(raw?.bestDistance),
    bestRank: sanitizeRank(raw?.bestRank),
    bestMaxCombo: finiteNonNeg(raw?.bestMaxCombo),
    clears: finiteNonNeg(raw?.clears),
  };
}

const VALID_MISSION_KINDS = new Set<MissionKind>(MISSION_TEMPLATES.map((t) => t.kind));

function sanitizeMissions(raw: unknown): DailyMission[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: DailyMission[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const m = item as Partial<DailyMission>;
    if (
      typeof m.id !== 'string' ||
      typeof m.title !== 'string' ||
      !VALID_MISSION_KINDS.has(m.kind as MissionKind) ||
      typeof m.target !== 'number' ||
      !Number.isFinite(m.target) ||
      m.target <= 0
    ) {
      return null;
    }
    out.push({
      id: m.id,
      kind: m.kind as MissionKind,
      title: m.title,
      target: m.target,
      progress: finiteNonNeg(m.progress),
      reward: finiteNonNeg(m.reward, 200),
      completed: Boolean(m.completed),
    });
  }
  return out;
}

function isValidSkinId(id: unknown): id is UmbrellaSkinId {
  return UMBRELLA_SKINS.some((s) => s.id === id);
}

export function loadProfile(now: Date = new Date()): PlayerProfile {
  const today = getLocalDateString(now);
  const fallback = createDefaultProfile(today);

  try {
    const rawV3 = localStorage.getItem(STORAGE_KEY_V3);
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<PlayerProfile>;
      const unlocked = Array.isArray(parsed.unlockedSkins)
        ? parsed.unlockedSkins.filter(isValidSkinId)
        : [];
      if (!unlocked.includes('clear_vinyl')) unlocked.unshift('clear_vinyl');

      const equipped: UmbrellaSkinId =
        isValidSkinId(parsed.equippedSkin) && unlocked.includes(parsed.equippedSkin)
          ? parsed.equippedSkin
          : 'clear_vinyl';

      const sameDay = parsed.missionDate === today;
      const missionRound = sameDay ? Math.floor(finiteNonNeg(parsed.missionRound)) : 0;
      const sanitizedMissions = sameDay ? sanitizeMissions(parsed.missions) : null;
      const missions = sanitizedMissions ?? generateDailyMissions(today, missionRound);

      // Reset streak if player skipped more than 1 day
      let streakDays = Math.floor(finiteNonNeg(parsed.streakDays));
      const lastPlayDate = typeof parsed.lastPlayDate === 'string' ? parsed.lastPlayDate : null;
      if (
        lastPlayDate &&
        lastPlayDate !== today &&
        lastPlayDate !== getPreviousDateString(today)
      ) {
        streakDays = 0;
      }

      return {
        version: 3,
        records: {
          standard: sanitizeModeRecord(parsed.records?.standard),
          storm: sanitizeModeRecord(parsed.records?.storm),
          endless: sanitizeModeRecord(parsed.records?.endless),
        },
        stats: {
          totalRuns: finiteNonNeg(parsed.stats?.totalRuns),
          totalDistanceM: finiteNonNeg(parsed.stats?.totalDistanceM),
          totalSmartPasses: finiteNonNeg(parsed.stats?.totalSmartPasses),
          totalSplashGuards: finiteNonNeg(parsed.stats?.totalSplashGuards),
          totalMirrorDodges: finiteNonNeg(parsed.stats?.totalMirrorDodges),
        },
        shizuku: finiteNonNeg(parsed.shizuku),
        lifetimeShizuku: finiteNonNeg(parsed.lifetimeShizuku),
        unlockedSkins: unlocked,
        equippedSkin: equipped,
        streakDays,
        lastPlayDate,
        missionDate: today,
        missionRound,
        missions,
      };
    }

    // Migrate legacy v2 best record into standard mode seamlessly
    const rawV2 = localStorage.getItem(LEGACY_STORAGE_KEY_V2);
    if (rawV2) {
      const legacy = JSON.parse(rawV2) as {
        bestScore?: number;
        bestTimeSec?: number | null;
        bestRank?: string | null;
        bestMaxCombo?: number;
      };
      fallback.records.standard = sanitizeModeRecord({
        bestScore: legacy.bestScore ?? 0,
        bestTimeSec: legacy.bestTimeSec ?? null,
        bestDistance: legacy.bestScore ? 300 : 0,
        bestRank: sanitizeRank(legacy.bestRank),
        bestMaxCombo: legacy.bestMaxCombo ?? 0,
        clears: legacy.bestScore ? 1 : 0,
      });
      saveProfile(fallback);
    }
  } catch {
    // Ignore storage read errors
  }

  return fallback;
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY_V3, JSON.stringify(profile));
  } catch {
    // Ignore storage restrictions
  }
}

export function commitRunToProfile(
  input: RunStatsInput,
  now: Date = new Date()
): RunCommitOutcome {
  const today = getLocalDateString(now);
  const profile = loadProfile(now);
  const rec = profile.records[input.mode];

  let isNewBestScore = false;
  let isNewBestTime = false;
  let isNewBestDistance = false;

  if (input.score > rec.bestScore) {
    rec.bestScore = input.score;
    isNewBestScore = true;
  }

  if (input.mode !== 'endless' && input.reachedGoal) {
    rec.clears++;
    if (rec.bestTimeSec === null || input.clearTimeSec < rec.bestTimeSec) {
      rec.bestTimeSec = input.clearTimeSec;
      isNewBestTime = true;
    }
  }

  const roundedDist = Math.round(input.distance);
  if (roundedDist > rec.bestDistance) {
    rec.bestDistance = roundedDist;
    if (input.mode === 'endless') {
      isNewBestDistance = true;
    }
  }

  if (rec.bestRank === null || RANK_ORDER[input.rank] > RANK_ORDER[rec.bestRank]) {
    rec.bestRank = input.rank;
  }
  if (input.maxCombo > rec.bestMaxCombo) {
    rec.bestMaxCombo = input.maxCombo;
  }

  // Career stats
  profile.stats.totalRuns++;
  profile.stats.totalDistanceM += roundedDist;
  profile.stats.totalSmartPasses += input.smartCount;
  profile.stats.totalSplashGuards += input.guardCount;
  profile.stats.totalMirrorDodges += input.mirrorCount;

  // Daily play streak & daily bonus
  let streakBonusShizuku = 0;
  if (profile.lastPlayDate !== today) {
    const yesterday = getPreviousDateString(today);
    profile.streakDays =
      profile.lastPlayDate === yesterday ? profile.streakDays + 1 : 1;
    profile.lastPlayDate = today;
    streakBonusShizuku = Math.min(300, 120 + (profile.streakDays - 1) * 30);
  }

  // Evaluate daily missions
  const newlyCompletedMissions: DailyMission[] = [];
  let missionBonusShizuku = 0;

  for (const m of profile.missions) {
    if (m.completed) continue;

    switch (m.kind) {
      case 'smart_run':
        m.progress = Math.max(m.progress, Math.min(m.target, input.smartCount));
        if (input.smartCount >= m.target) m.completed = true;
        break;
      case 'guard_run':
        m.progress = Math.max(m.progress, Math.min(m.target, input.guardCount));
        if (input.guardCount >= m.target) m.completed = true;
        break;
      case 'combo_run':
        m.progress = Math.max(m.progress, Math.min(m.target, input.maxCombo));
        if (input.maxCombo >= m.target) m.completed = true;
        break;
      case 'dry_clear':
        if (input.mode !== 'endless' && input.reachedGoal && input.wetness <= m.target) {
          m.progress = m.target;
          m.completed = true;
        }
        break;
      case 'no_body_hit':
        if (input.mode !== 'endless' && input.reachedGoal && input.bodyHits === 0) {
          m.progress = 1;
          m.completed = true;
        }
        break;
      case 'mirror_run':
        m.progress = Math.max(m.progress, Math.min(m.target, input.mirrorCount));
        if (input.mirrorCount >= m.target) m.completed = true;
        break;
      case 'storm_clear':
        if (input.mode === 'storm' && input.reachedGoal) {
          m.progress = 1;
          m.completed = true;
        }
        break;
      case 'endless_dist':
        if (input.mode === 'endless') {
          m.progress = Math.max(m.progress, Math.min(m.target, roundedDist));
          if (roundedDist >= m.target) m.completed = true;
        }
        break;
      case 'total_dist_day':
        m.progress = Math.min(m.target, m.progress + roundedDist);
        if (m.progress >= m.target) m.completed = true;
        break;
      case 'total_smart_day':
        m.progress = Math.min(m.target, m.progress + input.smartCount);
        if (m.progress >= m.target) m.completed = true;
        break;
    }

    if (m.completed) {
      newlyCompletedMissions.push({ ...m });
      missionBonusShizuku += m.reward;
    }
  }

  // If all 3 missions are now complete, rotate to a fresh bonus round!
  let allMissionsRefreshed = false;
  if (profile.missions.every((m) => m.completed)) {
    profile.missionRound += 1;
    profile.missions = generateDailyMissions(today, profile.missionRound);
    allMissionsRefreshed = true;
  }

  // Base Shizuku earned from this run (score-scaled + distance floor so every run feels rewarding)
  const baseShizuku = Math.max(
    40,
    Math.round(input.score / 18) + Math.round(roundedDist * 0.2)
  );
  const earnedShizuku = baseShizuku + missionBonusShizuku + streakBonusShizuku;
  profile.shizuku += earnedShizuku;
  profile.lifetimeShizuku += earnedShizuku;

  // Skill-based automatic umbrella skin unlocks
  const newlyUnlockedSkins: UmbrellaSkinId[] = [];
  const tryUnlock = (skinId: UmbrellaSkinId, cond: boolean): void => {
    if (cond && !profile.unlockedSkins.includes(skinId)) {
      profile.unlockedSkins.push(skinId);
      newlyUnlockedSkins.push(skinId);
    }
  };

  tryUnlock('neon_cyber', RANK_ORDER[input.rank] >= RANK_ORDER.B);
  tryUnlock('night_sakura', profile.stats.totalSmartPasses >= 15);
  tryUnlock('starry_night', input.maxCombo >= 8);
  tryUnlock('crimson_wagasa', input.mode === 'storm' && input.reachedGoal);
  tryUnlock('royal_gold', RANK_ORDER[input.rank] >= RANK_ORDER.S);

  saveProfile(profile);

  return {
    profile,
    isNewBestScore,
    isNewBestTime,
    isNewBestDistance,
    earnedShizuku,
    missionBonusShizuku,
    streakBonusShizuku,
    newlyCompletedMissions,
    newlyUnlockedSkins,
    allMissionsRefreshed,
  };
}

export function unlockOrEquipSkin(
  skinId: UmbrellaSkinId
): { profile: PlayerProfile; changed: boolean; unlockedNow: boolean } {
  const profile = loadProfile();
  const skin = getUmbrellaSkin(skinId);

  if (profile.unlockedSkins.includes(skin.id)) {
    const changed = profile.equippedSkin !== skin.id;
    profile.equippedSkin = skin.id;
    if (changed) saveProfile(profile);
    return { profile, changed, unlockedNow: false };
  }

  if (profile.shizuku >= skin.cost) {
    profile.shizuku -= skin.cost;
    profile.unlockedSkins.push(skin.id);
    profile.equippedSkin = skin.id;
    saveProfile(profile);
    return { profile, changed: true, unlockedNow: true };
  }

  return { profile, changed: false, unlockedNow: false };
}

export function loadMutedPreference(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMutedPreference(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage restrictions
  }
}
