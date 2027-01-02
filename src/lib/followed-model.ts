import { normalizeTeamName } from '@/lib/team-names';
import { extractTeamNameFromPick } from '@/lib/prediction-lock';

export interface PredictionLookupDoc {
  id?: string;
  gameId?: string;
  sport?: string;
  homeTeam?: string;
  awayTeam?: string;
  startTime?: string;
  betSignal?: string | null;
  recommendedSide?: string | null;
}

export interface BetLookupInput {
  betType?: string | null;
  sport?: string | null;
  gameId?: string | null;
  espnEventId?: string | null;
  pick?: string | null;
  matchup?: string | null;
  commenceTime?: string | null;
  homeTeamName?: string | null;
  awayTeamName?: string | null;
}

function norm(s?: string | null): string {
  return normalizeTeamName(String(s || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function teamsMatch(a?: string | null, b?: string | null): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function parseTeamsFromMatchup(matchup?: string | null): { away: string; home: string } | null {
  const raw = String(matchup || '').trim();
  if (!raw) return null;
  const parts = raw.split(/\s+(?:@|vs\.?)\s+/i);
  if (parts.length !== 2) return null;
  return { away: parts[0].trim(), home: parts[1].trim() };
}

/**
 * Determine whether a spread/moneyline bet agreed with (true) or faded (false)
 * an active model prediction. Returns null when no active side pick matches.
 */
export function resolveFollowedModelFromPredictions(
  bet: BetLookupInput,
  predictions: PredictionLookupDoc[]
): { followedModel: boolean; modelPickSide: string; predictionId?: string } | null {
  const betType = String(bet.betType || '').toLowerCase();
  if (betType !== 'spread' && betType !== 'moneyline') return null;

  const pickRaw = String(bet.pick || '').trim();
  if (!pickRaw) return null;

  const sportUpper = String(bet.sport || '').toUpperCase().trim();
  const gameId = String(bet.gameId || '').trim();
  const espnEventId = String(bet.espnEventId || '').trim();
  const betStartMs = bet.commenceTime ? new Date(bet.commenceTime).getTime() : NaN;

  const parsedMatchup = parseTeamsFromMatchup(bet.matchup);
  const homeCandidate = bet.homeTeamName || parsedMatchup?.home || '';
  const awayCandidate = bet.awayTeamName || parsedMatchup?.away || '';

  let matched: PredictionLookupDoc | undefined;

  // 1. Direct ID match (ESPN event ID or gameId)
  if (espnEventId || gameId) {
    matched = predictions.find(p => {
      const pid = String(p.id || '').replace(/^[A-Z]+_/, '').trim();
      const pgid = String(p.gameId || '').replace(/^[A-Z]+_/, '').trim();
      if (espnEventId && (pid === espnEventId || pgid === espnEventId)) return true;
      if (gameId && (pid === gameId || pgid === gameId)) return true;
      return false;
    });
  }

  // 2. Fallback: sport + team matchup + start time within 24h (handles Odds API IDs)
  if (!matched && homeCandidate && awayCandidate) {
    let bestDelta = Infinity;
    for (const p of predictions) {
      if (sportUpper && String(p.sport || '').toUpperCase().trim() !== sportUpper) continue;
      const straight = teamsMatch(p.homeTeam, homeCandidate) && teamsMatch(p.awayTeam, awayCandidate);
      const swapped = teamsMatch(p.homeTeam, awayCandidate) && teamsMatch(p.awayTeam, homeCandidate);
      if (!straight && !swapped) continue;

      const pStartMs = p.startTime ? new Date(p.startTime).getTime() : NaN;
      if (Number.isFinite(betStartMs) && Number.isFinite(pStartMs)) {
        const delta = Math.abs(betStartMs - pStartMs);
        if (delta <= 24 * 60 * 60 * 1000 && delta < bestDelta) {
          bestDelta = delta;
          matched = p;
        }
      } else if (!matched) {
        matched = p;
      }
    }
  }

  if (!matched) return null;

  const sig = String(matched.betSignal || '').trim().toUpperCase();
  if (!sig || sig === 'NO PLAY' || sig === 'PASS' || sig === 'NONE') return null;

  const modelTeam = extractTeamNameFromPick(
    matched.recommendedSide,
    matched.homeTeam,
    matched.awayTeam
  );
  if (!modelTeam) return null;

  const cleanedPick = pickRaw.replace(/\s+(?:ML|moneyline)\b/i, '').trim();
  const userTeam = extractTeamNameFromPick(cleanedPick, matched.homeTeam, matched.awayTeam);
  if (!userTeam) return null;

  // Reject Draw/unmatched labels
  const uNorm = norm(userTeam);
  const mNorm = norm(modelTeam);
  const hNorm = norm(matched.homeTeam);
  const aNorm = norm(matched.awayTeam);
  const userIsDraw = uNorm === 'draw';
  const modelIsDraw = mNorm === 'draw';

  if (userIsDraw || modelIsDraw) {
    return {
      followedModel: userIsDraw && modelIsDraw,
      modelPickSide: modelTeam,
      predictionId: matched.id || matched.gameId,
    };
  }

  const userIsHome = Boolean(hNorm && (uNorm === hNorm || hNorm.includes(uNorm) || uNorm.includes(hNorm)));
  const userIsAway = Boolean(aNorm && (uNorm === aNorm || aNorm.includes(uNorm) || uNorm.includes(aNorm)));
  if (!userIsHome && !userIsAway) return null;

  const modelIsHome = Boolean(hNorm && (mNorm === hNorm || hNorm.includes(mNorm) || mNorm.includes(hNorm)));
  const modelIsAway = Boolean(aNorm && (mNorm === aNorm || aNorm.includes(mNorm) || mNorm.includes(aNorm)));
  if (!modelIsHome && !modelIsAway) return null;

  return {
    followedModel: (userIsHome && modelIsHome) || (userIsAway && modelIsAway),
    modelPickSide: modelTeam,
    predictionId: matched.id || matched.gameId,
  };
}
