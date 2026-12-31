export type RankGrade = 'S' | 'A' | 'B' | 'C';

export interface BestRecord {
  bestScore: number;
  bestRank: RankGrade | null;
  bestMaxCombo: number;
  lowestWetness: number | null;
}

const STORAGE_KEY = 'umbrella_passing_best_v1';
const MUTE_KEY = 'umbrella_passing_muted_v1';

const RANK_ORDER: Record<RankGrade, number> = { C: 1, B: 2, A: 3, S: 4 };

export function loadBestRecord(): BestRecord {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { bestScore: 0, bestRank: null, bestMaxCombo: 0, lowestWetness: null };
    }
    const parsed = JSON.parse(raw) as Partial<BestRecord>;
    return {
      bestScore: typeof parsed.bestScore === 'number' ? parsed.bestScore : 0,
      bestRank:
        parsed.bestRank === 'S' ||
        parsed.bestRank === 'A' ||
        parsed.bestRank === 'B' ||
        parsed.bestRank === 'C'
          ? parsed.bestRank
          : null,
      bestMaxCombo: typeof parsed.bestMaxCombo === 'number' ? parsed.bestMaxCombo : 0,
      lowestWetness:
        typeof parsed.lowestWetness === 'number' ? parsed.lowestWetness : null,
    };
  } catch {
    return { bestScore: 0, bestRank: null, bestMaxCombo: 0, lowestWetness: null };
  }
}

export function saveRunRecord(
  score: number,
  rank: RankGrade,
  maxCombo: number,
  wetness: number,
  cleared: boolean
): { record: BestRecord; isNewBestScore: boolean } {
  const current = loadBestRecord();
  let isNewBestScore = false;

  if (score > current.bestScore) {
    current.bestScore = score;
    isNewBestScore = true;
  }

  if (
    cleared &&
    (current.bestRank === null || RANK_ORDER[rank] > RANK_ORDER[current.bestRank])
  ) {
    current.bestRank = rank;
  }

  if (maxCombo > current.bestMaxCombo) {
    current.bestMaxCombo = maxCombo;
  }

  if (cleared && (current.lowestWetness === null || wetness < current.lowestWetness)) {
    current.lowestWetness = Math.round(wetness);
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage restrictions
  }

  return { record: current, isNewBestScore };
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
