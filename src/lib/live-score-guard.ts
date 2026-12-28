import type { Game } from '@/lib/types';

export interface LiveStateSnapshot {
  statusState?: Game['statusState'];
  statusDetail?: string;
  completed?: boolean;
  liveScore?: { home: number; away: number };
}

const STATUS_RANK: Record<string, number> = {
  pre: 0,
  in: 1,
  post: 2,
};

function getPeriodRank(statusDetail?: string): number {
  const s = (statusDetail || '').toLowerCase();
  if (!s) return 0;
  if (/\b(final|ft|aet|pen|completed)\b/.test(s)) return 1000;
  if (/\b(ot|overtime)\b/.test(s)) return 500;
  if (/\b(4th|q4)\b/.test(s)) return 400;
  if (/\bend of 3rd\b/.test(s)) return 350;
  if (/\b(3rd|q3)\b/.test(s)) return 300;
  if (/\b(halftime|half|ht|end of 2nd)\b/.test(s)) return 250;
  if (/\b(2nd|q2|2h)\b/.test(s)) return 200;
  if (/\bend of 1st\b/.test(s)) return 150;
  if (/\b(1st|q1|1h)\b/.test(s)) return 100;
  // Soccer minute formats like "67'" or "90'+2'"
  const minuteMatch = s.match(/(\d{1,3})\s*'/);
  if (minuteMatch) return 100 + Number(minuteMatch[1]);
  return 0;
}

function getClockSecondsRemaining(statusDetail?: string): number | null {
  const s = (statusDetail || '').trim();
  const match = s.match(/(\d{1,2}):(\d{2})/);
  if (match) {
    return Number(match[1]) * 60 + Number(match[2]);
  }
  // Final-minute decimal format like "10.4 - 2nd Quarter"
  const secMatch = s.match(/^(\d{1,2}(?:\.\d+)?)\s*[-–]/);
  if (secMatch) {
    return Number(secMatch[1]);
  }
  return null;
}

/**
 * Returns true if applying `incoming` on top of `existing` would regress a live
 * or completed game backwards to an older snapshot (e.g. Q2 65-40 -> Q1 21-11,
 * Live -> Pre, or Final -> Live).
 */
export function isLiveStateRegression(
  existing: LiveStateSnapshot,
  incoming: LiveStateSnapshot
): boolean {
  const oldState = existing.completed ? 'post' : existing.statusState || 'pre';
  const newState = incoming.completed ? 'post' : incoming.statusState || 'pre';
  const oldRank = STATUS_RANK[oldState] ?? 0;
  const newRank = STATUS_RANK[newState] ?? 0;

  if (newRank < oldRank) return true;
  if (oldRank === 0 || newRank !== oldRank) return false;

  // Completed games should not lose points to an older snapshot
  const oldTotal = (existing.liveScore?.home ?? 0) + (existing.liveScore?.away ?? 0);
  const newTotal = (incoming.liveScore?.home ?? 0) + (incoming.liveScore?.away ?? 0);

  if (oldRank === 2) {
    return newTotal < oldTotal;
  }

  // In-progress games: compare period first, then clock within same period, then score
  const oldPeriod = getPeriodRank(existing.statusDetail);
  const newPeriod = getPeriodRank(incoming.statusDetail);
  if (oldPeriod > 0 && newPeriod > 0) {
    if (newPeriod < oldPeriod) return true;
    if (newPeriod > oldPeriod) return false;

    const oldClock = getClockSecondsRemaining(existing.statusDetail);
    const newClock = getClockSecondsRemaining(incoming.statusDetail);
    // In countdown sports (NBA/NFL/NHL/NCAAM), clock remaining goes down as game progresses.
    // A jump UP of more than 10 seconds inside the same period indicates an older snapshot.
    if (oldClock !== null && newClock !== null && newClock > oldClock + 10) {
      return true;
    }
  }

  // Allow tiny downward stat corrections (e.g. 3pt -> 2pt review), block stale score drops
  if (newTotal < oldTotal - 3) {
    return true;
  }

  return false;
}
