import type { Game } from '@/lib/types';
import { normalizeTeamName } from '@/lib/team-names';
import { selectPreferredSportsbookOdds } from '@/lib/preferred-odds';

export interface LiveModelPrediction {
  recommendedSide: string | null;
  projectedSpread: number;
  marketSpread: number | null;
  betSignal: string;
  zScore: number;
  confidence?: string;
  homeWinProb?: number;
  awayWinProb?: number;
  isLocked?: boolean;
  raw?: any;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const PRED_CACHE = new Map<string, { expiresAt: number; value: LiveModelPrediction }>();
const INFLIGHT = new Map<string, Promise<LiveModelPrediction | null>>();

export function getModelEndpoint(sport: string): string | null {
  switch ((sport || '').toUpperCase()) {
    case 'NFL': return '/api/predict-nfl';
    case 'NBA': return '/api/predict-game';
    case 'MLB': return '/api/predict-mlb';
    case 'NCAAM': return '/api/predict-ncaam';
    case 'UCL': return '/api/predict-soccer?league=UCL';
    case 'EPL': return '/api/predict-soccer?league=EPL';
    default: return null;
  }
}

export function getGameMarketSpread(game: Game): number | null {
  const preferredBook =
    Array.isArray(game.allOdds) && game.allOdds.length > 0
      ? selectPreferredSportsbookOdds(game.allOdds)
      : undefined;
  const preferredPts = preferredBook?.odds?.spread?.points;
  if (typeof preferredPts === 'number' && Number.isFinite(preferredPts) && Math.abs(preferredPts) <= 50) {
    return preferredPts;
  }
  const pts = game.odds?.spread?.points;
  return typeof pts === 'number' && Number.isFinite(pts) && Math.abs(pts) <= 50 ? pts : null;
}

export function getPredictionCacheKey(game: Game, spreadOverride?: number | null): string {
  const hName = normalizeTeamName(game.homeTeam.name);
  const aName = normalizeTeamName(game.awayTeam.name);
  const spread = spreadOverride !== undefined ? spreadOverride : getGameMarketSpread(game);
  return `${(game.sport || '').toUpperCase()}::${hName}::${aName}::${spread === null ? 'null' : spread}`;
}

export function hasActionableModelPick(
  pred?: { recommendedSide?: string | null; betSignal?: string | null } | null
): boolean {
  if (!pred) return false;
  const sig = (pred.betSignal || '').trim().toUpperCase();
  const rec = (pred.recommendedSide || '').trim();
  if (!rec || sig === 'NO PLAY' || sig === 'PASS' || sig === 'NONE') return false;
  return true;
}

export function getCachedLiveModelPrediction(
  game: Game,
  spreadOverride?: number | null
): LiveModelPrediction | null {
  const key = getPredictionCacheKey(game, spreadOverride);
  const hit = PRED_CACHE.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  return null;
}

function normalizeEndpointResponse(
  json: any,
  spreadPoints: number | null,
  isLocked: boolean
): LiveModelPrediction {
  const inner = json?.prediction || {};
  const projectedSpread = Number(
    inner.projectedSpread ??
      json?.projectedSpread ??
      (json?.predictedMargin !== undefined ? -Number(json.predictedMargin) : 0)
  );
  const rawMarket = inner.marketSpread ?? json?.marketSpread ?? spreadPoints;
  const marketSpread =
    rawMarket !== null && rawMarket !== undefined && Number.isFinite(Number(rawMarket))
      ? Number(rawMarket)
      : null;
  const zScore = Number(inner.zScore ?? json?.zScore ?? 0);
  const betSignal = String(inner.betSignal ?? json?.betSignal ?? 'No Play');
  const rawRec = inner.recommendedSide ?? json?.recommendedSide ?? json?.modelPick ?? null;
  const sigUpper = betSignal.trim().toUpperCase();
  const recommendedSide =
    typeof rawRec === 'string' && rawRec.trim() && sigUpper !== 'NO PLAY' && sigUpper !== 'PASS' && sigUpper !== 'NONE'
      ? rawRec.trim()
      : null;

  const predPayload = json?.prediction
    ? {
        ...json,
        prediction: {
          ...inner,
          projectedSpread: Number.isFinite(projectedSpread) ? projectedSpread : 0,
          marketSpread,
          zScore: Number.isFinite(zScore) ? zScore : 0,
          betSignal,
          recommendedSide,
        },
        isLocked,
      }
    : {
        prediction: {
          projectedSpread: Number.isFinite(projectedSpread) ? projectedSpread : 0,
          recommendedSide,
          marketSpread,
          zScore: Number.isFinite(zScore) ? zScore : 0,
          betSignal,
          confidence: json?.confidence ?? 'Medium',
        },
        ...json,
        isLocked,
      };

  return {
    recommendedSide,
    projectedSpread: Number.isFinite(projectedSpread) ? projectedSpread : 0,
    marketSpread,
    betSignal,
    zScore: Number.isFinite(zScore) ? zScore : 0,
    confidence: inner.confidence ?? json?.confidence ?? 'Medium',
    homeWinProb: Number.isFinite(Number(inner.homeWinProb)) ? Number(inner.homeWinProb) : undefined,
    awayWinProb: Number.isFinite(Number(inner.awayWinProb)) ? Number(inner.awayWinProb) : undefined,
    isLocked,
    raw: predPayload,
  };
}

export async function fetchLiveModelPrediction({
  game,
  idToken,
  spreadOverride,
  isLocked = false,
}: {
  game: Game;
  idToken?: string | null;
  spreadOverride?: number | null;
  isLocked?: boolean;
}): Promise<LiveModelPrediction | null> {
  const endpoint = getModelEndpoint(game.sport);
  if (!endpoint) return null;

  const spreadPoints = spreadOverride !== undefined ? spreadOverride : getGameMarketSpread(game);
  const key = getPredictionCacheKey(game, spreadPoints);

  const cached = PRED_CACHE.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const inflight = INFLIGHT.get(key);
  if (inflight) return inflight;

  const hName = normalizeTeamName(game.homeTeam.name);
  const aName = normalizeTeamName(game.awayTeam.name);
  const paramChar = endpoint.includes('?') ? '&' : '?';
  const spreadParam = spreadPoints === null ? 'null' : String(spreadPoints);
  const url = `${endpoint}${paramChar}home=${encodeURIComponent(hName)}&away=${encodeURIComponent(aName)}&marketSpread=${spreadParam}`;
  const headers: Record<string, string> = idToken ? { Authorization: `Bearer ${idToken}` } : {};

  const promise = fetch(url, { headers })
    .then(async res => {
      if (!res.ok) return null;
      const json = await res.json();
      const normalized = normalizeEndpointResponse(json, spreadPoints, isLocked);
      PRED_CACHE.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value: normalized });
      return normalized;
    })
    .catch(() => null)
    .finally(() => {
      INFLIGHT.delete(key);
    });

  INFLIGHT.set(key, promise);
  return promise;
}
