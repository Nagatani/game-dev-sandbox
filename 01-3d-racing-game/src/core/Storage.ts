export type ControlMode = 'auto' | 'keyboard' | 'gamepad';

export interface TrackRecord {
  bestLapTime: number | null;
  bestTotalTime: number | null;
}

const RECORD_PREFIX = 'racing01_record_';
const MUTE_KEY = 'racing01_muted';
const CONTROL_MODE_KEY = 'racing01_control_mode';

export function loadTrackRecord(trackId: string): TrackRecord {
  try {
    const raw = localStorage.getItem(`${RECORD_PREFIX}${trackId}`);
    if (!raw) return { bestLapTime: null, bestTotalTime: null };
    const parsed = JSON.parse(raw) as Partial<TrackRecord>;
    return {
      bestLapTime: typeof parsed.bestLapTime === 'number' ? parsed.bestLapTime : null,
      bestTotalTime: typeof parsed.bestTotalTime === 'number' ? parsed.bestTotalTime : null,
    };
  } catch {
    return { bestLapTime: null, bestTotalTime: null };
  }
}

export function saveTrackRecord(
  trackId: string,
  lapTime: number | null,
  totalTime: number | null
): { record: TrackRecord; isNewBestLap: boolean; isNewBestTotal: boolean } {
  const current = loadTrackRecord(trackId);
  let isNewBestLap = false;
  let isNewBestTotal = false;

  if (lapTime !== null && (current.bestLapTime === null || lapTime < current.bestLapTime)) {
    current.bestLapTime = lapTime;
    isNewBestLap = true;
  }

  if (
    totalTime !== null &&
    (current.bestTotalTime === null || totalTime < current.bestTotalTime)
  ) {
    current.bestTotalTime = totalTime;
    isNewBestTotal = true;
  }

  try {
    localStorage.setItem(`${RECORD_PREFIX}${trackId}`, JSON.stringify(current));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }

  return { record: current, isNewBestLap, isNewBestTotal };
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

export function loadControlModePreference(): ControlMode {
  try {
    const val = localStorage.getItem(CONTROL_MODE_KEY);
    if (val === 'auto' || val === 'keyboard' || val === 'gamepad') {
      return val;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function saveControlModePreference(mode: ControlMode): void {
  try {
    localStorage.setItem(CONTROL_MODE_KEY, mode);
  } catch {
    // Ignore storage restrictions
  }
}
