import type { SportsbookOdds } from '@/lib/types';
import { normalizeTeamName } from '@/lib/team-names';

/**
 * Canonical sportsbook priority order across StatLoq (matches ESPN's DraftKings feed).
 * Using one consistent priority guarantees Games, Model Rankings, and Track Record
 * always display the exact same Vegas line and Edge.
 */
export const PREFERRED_SPORTSBOOKS = [
  'draftkings',
  'fanduel',
  'betmgm',
  'espnbet',
  'espn bet',
  'caesars',
  'betrivers',
  'pinnacle',
] as const;

export function getSportsbookRank(name?: string | null): number {
  const norm = String(name || '').toLowerCase().trim();
  if (!norm) return 999;
  const idx = PREFERRED_SPORTSBOOKS.findIndex(b => norm.includes(b));
  return idx === -1 ? 100 : idx;
}

/**
 * Select the canonical primary sportsbook entry from a parsed `allOdds` list.
 * Prefers complete books (spread + total != 0), ordered by PREFERRED_SPORTSBOOKS.
 */
export function selectPreferredSportsbookOdds(allOdds: SportsbookOdds[]): SportsbookOdds | undefined {
  if (!Array.isArray(allOdds) || allOdds.length === 0) return undefined;
  const sorted = [...allOdds].sort(
    (a, b) => getSportsbookRank(a.sportsbook) - getSportsbookRank(b.sportsbook)
  );
  return (
    sorted.find(o => o.odds.spread?.points !== 0 && o.odds.total?.points !== 0) ||
    sorted.find(o => o.odds.total?.points !== 0) ||
    sorted.find(o => o.odds.spread?.points !== 0) ||
    sorted[0]
  );
}

/**
 * Select the canonical home spread and bookmaker name from raw `daily_games.bookmakerOdds` strings.
 */
export function selectPreferredSpreadFromBookmakers(
  bookmakerOdds: string[] | undefined | null,
  homeTeamName: string
): { points: number; source: string } | null {
  if (!Array.isArray(bookmakerOdds) || bookmakerOdds.length === 0) return null;
  const hName = normalizeTeamName(homeTeamName);
  const hFuzzy = hName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const candidates: Array<{ points: number; source: string; rank: number }> = [];

  for (const bkStr of bookmakerOdds) {
    try {
      const bookmaker = typeof bkStr === 'string' ? JSON.parse(bkStr) : bkStr;
      const sm = bookmaker?.markets?.find((m: any) => m.key === 'spreads');
      if (!sm?.outcomes) continue;
      const outcome =
        sm.outcomes.find((o: any) => normalizeTeamName(o.name) === hName) ||
        sm.outcomes.find((o: any) => {
          const on = String(o.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          return on && hFuzzy && (on.includes(hFuzzy) || hFuzzy.includes(on));
        });
      if (outcome && typeof outcome.point === 'number' && Number.isFinite(outcome.point)) {
        const source = String(bookmaker.title || bookmaker.key || 'Odds API');
        candidates.push({
          points: outcome.point,
          source,
          rank: getSportsbookRank(source),
        });
      }
    } catch {
      // Skip malformed entry
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    // Prefer non-zero spreads first, then canonical sportsbook rank
    const aZero = a.points === 0 ? 1 : 0;
    const bZero = b.points === 0 ? 1 : 0;
    if (aZero !== bZero) return aZero - bZero;
    return a.rank - b.rank;
  });
  return { points: candidates[0].points, source: candidates[0].source };
}
