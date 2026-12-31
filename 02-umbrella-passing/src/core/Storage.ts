export type RankGrade = 'S' | 'A' | 'B' | 'C';

export interface BestRecord {
  bestScore: number;
  bestTimeSec: number | null;
  bestRank: RankGrade | null;
  bestMaxCombo: number;
}

const STORAGE_KEY = 'umbrella_passing_best_v2';
const MUTE_KEY = 'umbrella_passing_muted_v1';

const RANK_ORDER: Record<RankGrade, number> = { C: 1, B: 2, A: 3, S: 4 };

export function loadBestRecord(): BestRecord {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { bestScore: 0, bestTimeSec: null, bestRank: null, bestMaxCombo: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<BestRecord>;
    return {
      bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
      bestTimeSec: typeof parsed.bestTimeSec === 'number' ? parsed.bestTimeSec : null,
      bestRank:
        parsed.bestRank === 'S' ||
        parsed.bestRank === 'A' ||
        parsed.bestRank === 'B' ||
        parsed.bestRank === 'C'
          ? parsed.bestRank
          : null,
      bestMaxCombo: typeof parsed.bestMaxCombo === 'number' ? parsed.bestMaxCombo : 0,
    };
  } catch {
    return { bestScore: 0, bestTimeSec: null, bestRank: null, bestMaxCombo: 0 };
  }
}

export function saveRunRecord(
  score: number,
  timeSec: number,
  rank: RankGrade,
  maxCombo: number
): { record: BestRecord; isNewBestScore: boolean; isNewBestTime: boolean } {
  const current = loadBestRecord();
  let isNewBestScore = false;
  let isNewBestTime = false;

  if (score > current.bestScore) {
    current.bestScore = score;
    isNewBestScore = true;
  }

  if (current.bestTimeSec === null || timeSec < current.bestTimeSec) {
    current.bestTimeSec = timeSec;
    isNewBestTime = true;
  }

  if (current.bestRank === null || RANK_ORDER[rank] > RANK_ORDER[current.bestRank]) {
    current.bestRank = rank;
  }

  if (maxCombo > current.bestMaxCombo) {
    current.bestMaxCombo = maxCombo;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage restrictions
  }

  return { record: current, isNewBestScore, isNewBestTime };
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
