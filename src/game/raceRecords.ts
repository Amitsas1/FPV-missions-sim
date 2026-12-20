/**
 * Best times per track, kept in this browser (localStorage): the best lap
 * with its split at every gate and its ghost, and the best whole race.
 */
export interface TrackRecord {
  bestLap: number | null;
  /** Time since the lap started at each gate of the best lap (index = gate; 0 = the finish). */
  splits: number[] | null;
  /** The best lap's ghost (Ghost.encode()). */
  ghost: string | null;
  bestRace: number | null;
}

const KEY = 'fpvmissions.race.v1.';

export function emptyRecord(): TrackRecord {
  return { bestLap: null, splits: null, ghost: null, bestRace: null };
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function store(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const time = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

export function loadRecord(trackId: string, s: Store | null = store()): TrackRecord {
  try {
    const raw = s?.getItem(KEY + trackId);
    if (!raw) return emptyRecord();
    const r = JSON.parse(raw) as Partial<TrackRecord>;
    return {
      bestLap: time(r.bestLap),
      splits: Array.isArray(r.splits) ? r.splits.map((v) => (typeof v === 'number' ? v : NaN)) : null,
      ghost: typeof r.ghost === 'string' ? r.ghost : null,
      bestRace: time(r.bestRace),
    };
  } catch {
    return emptyRecord();
  }
}

/** Save; false if the browser wouldn't (full or blocked). A ghost too big to keep is dropped, the times kept. */
export function saveRecord(trackId: string, r: TrackRecord, s: Store | null = store()): boolean {
  if (!s) return false;
  try {
    s.setItem(KEY + trackId, JSON.stringify(r));
    return true;
  } catch {
    try {
      s.setItem(KEY + trackId, JSON.stringify({ ...r, ghost: null }));
    } catch {
      return false;
    }
    return false;
  }
}

/** m:ss.cc, or ss.cc under a minute. */
export function formatTime(t: number): string {
  const cs = Math.round(t * 100);
  const m = Math.floor(cs / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  const ss = `${m > 0 ? String(s).padStart(2, '0') : s}.${String(c).padStart(2, '0')}`;
  return m > 0 ? `${m}:${ss}` : ss;
}

/** +0.42 / -1.07 against the best. */
export function formatDelta(d: number): string {
  const c = Math.round(d * 100); // in hundredths, so a tiny loss never shows as -0.00
  return `${c >= 0 ? '+' : '-'}${(Math.abs(c) / 100).toFixed(2)}`;
}

/** The best balloon hunt per level: most popped, then the time (Easy) or the time left (Hard). */
export interface HuntRecord {
  popped: number;
  time: number;
}

const HUNT_KEY = 'fpvmissions.hunt.v1.';

export function loadHuntRecord(level: string, s: Store | null = store()): HuntRecord | null {
  try {
    const raw = s?.getItem(HUNT_KEY + level);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<HuntRecord>;
    if (typeof r.popped !== 'number' || typeof r.time !== 'number' || !Number.isFinite(r.time) || r.popped < 0) return null;
    return { popped: Math.floor(r.popped), time: r.time };
  } catch {
    return null;
  }
}

export function saveHuntRecord(level: string, r: HuntRecord, s: Store | null = store()): boolean {
  try {
    s?.setItem(HUNT_KEY + level, JSON.stringify(r));
    return !!s;
  } catch {
    return false;
  }
}
