import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { assertFirestoreBudget, canSpendFirestore, recordFirestoreUsage } from '@/lib/firestore-quota';
import { readSnapshot } from '@/lib/snapshots';
import { dedupePredictions } from '@/lib/prediction-lock';
import { normalizeTeamName } from '@/lib/team-names';
import { resilientUpdateDoc } from '@/lib/firestore-rest';
import {
    computeTopPickMetaMap,
    hasValidMarketSpreadForGrading,
    isExcludedGradingSport,
} from '@/lib/top-picks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const LIVE_GRADE_RETRY_MS = 60 * 1000; // Throttle ESPN checks per game to once/min
const GLOBAL_CACHE_KEY = '__statloqAccuracyDataCache__';
const GLOBAL_GRADE_CHECK_KEY = '__statloqAccuracyGradeChecks__';
const cachedByLimit: Map<number, { expiresAt: number; predictions: any[]; cachedAt: string }> =
    ((globalThis as any)[GLOBAL_CACHE_KEY] ||= new Map());
const lastGradeCheckByGame: Map<string, number> =
    ((globalThis as any)[GLOBAL_GRADE_CHECK_KEY] ||= new Map());

const SOCCER_SPORTS = new Set(['EPL', 'MLS', 'UCL', 'LALIGA', 'BUNDESLIGA', 'SERIE A', 'LIGUE 1']);

function getEspnSportPath(sport: string): string | null {
    const s = (sport || '').toUpperCase().trim();
    switch (s) {
        case 'NBA': return 'basketball/nba';
        case 'NCAAM': return 'basketball/mens-college-basketball';
        case 'MLB': return 'baseball/mlb';
        case 'NFL': return 'football/nfl';
        case 'NHL': return 'hockey/nhl';
        case 'EPL': return 'soccer/eng.1';
        case 'MLS': return 'soccer/usa.1';
        case 'UCL': return 'soccer/uefa.champions';
        case 'LALIGA': return 'soccer/esp.1';
        case 'BUNDESLIGA': return 'soccer/ger.1';
        case 'SERIE A': return 'soccer/ita.1';
        case 'LIGUE 1': return 'soccer/fra.1';
        default: return null;
    }
}

async function autoGradePendingPredictions(predictions: any[]): Promise<void> {
    const now = Date.now();
    const candidates = predictions.filter((p: any) => {
        if (p?.status !== 'pending') return false;
        if (isExcludedGradingSport(p?.sport)) return false;
        if (!hasValidMarketSpreadForGrading(p)) return false;
        const gid = String(p.gameId || p.id || '').replace(/^[A-Z]+_/, '').trim();
        if (!gid) return false;
        const startMs = p.startTime ? new Date(p.startTime).getTime() : NaN;
        if (!Number.isFinite(startMs) || startMs > now - 10 * 60 * 1000) return false;
        const lastCheck = lastGradeCheckByGame.get(gid) || 0;
        return now - lastCheck >= LIVE_GRADE_RETRY_MS;
    });

    if (candidates.length === 0) return;

    await Promise.all(
        candidates.slice(0, 12).map(async (pred: any) => {
            const predId = String(pred.id || pred.gameId);
            const gid = String(pred.gameId || pred.id || '').replace(/^[A-Z]+_/, '').trim();
            const sportPath = getEspnSportPath(pred.sport);
            if (!sportPath) return;
            lastGradeCheckByGame.set(gid, now);

            try {
                const url = `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/summary?event=${encodeURIComponent(gid)}`;
                const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(4500) });
                if (!res.ok) return;
                const data = await res.json();
                const comp = data.header?.competitions?.[0];
                if (!comp) return;

                const statusType = comp.status?.type;
                const isCompleted =
                    statusType?.completed === true ||
                    (statusType?.state === 'post' &&
                        statusType?.name !== 'STATUS_POSTPONED' &&
                        statusType?.name !== 'STATUS_CANCELED');
                if (!isCompleted) return;

                const home = comp.competitors?.find((c: any) => c.homeAway === 'home');
                const away = comp.competitors?.find((c: any) => c.homeAway === 'away');
                if (!home || !away) return;

                const finalHomeScore = parseInt(home.score, 10);
                const finalAwayScore = parseInt(away.score, 10);
                if (!Number.isFinite(finalHomeScore) || !Number.isFinite(finalAwayScore)) return;

                const isSoccer = SOCCER_SPORTS.has(String(pred.sport || '').toUpperCase());
                if (!isSoccer && finalHomeScore === 0 && finalAwayScore === 0) return;

                const actualSpread = finalAwayScore - finalHomeScore;
                const marketSpread = Number(pred.marketSpread ?? 0);
                const recRaw = String(pred.recommendedSide || '').trim();
                const isNoPlay = !recRaw || String(pred.betSignal || '').toLowerCase() === 'no play';

                let correct: boolean | null = null;
                let isPush = false;

                if (!isNoPlay) {
                    const hNorm = normalizeTeamName(pred.homeTeam || '').toLowerCase();
                    const aNorm = normalizeTeamName(pred.awayTeam || '').toLowerCase();
                    const recNorm = normalizeTeamName(recRaw).toLowerCase();
                    let isHomeSide =
                        recNorm.length > 0 &&
                        hNorm.length > 0 &&
                        (recNorm === hNorm || hNorm.includes(recNorm) || recNorm.includes(hNorm));
                    let isAwaySide =
                        recNorm.length > 0 &&
                        aNorm.length > 0 &&
                        (recNorm === aNorm || aNorm.includes(recNorm) || recNorm.includes(aNorm));
                    if (!isHomeSide && !isAwaySide) {
                        if (recRaw === pred.homeTeam) isHomeSide = true;
                        else if (recRaw === pred.awayTeam) isAwaySide = true;
                    }

                    isPush = actualSpread === marketSpread;
                    if (isPush) {
                        correct = null;
                    } else if (isHomeSide) {
                        correct = actualSpread < marketSpread;
                    } else if (isAwaySide) {
                        correct = actualSpread > marketSpread;
                    } else if (recRaw === 'Draw') {
                        correct = finalHomeScore === finalAwayScore;
                    }
                }

                const gradedPatch = {
                    status: 'graded',
                    actualScore: { home: finalHomeScore, away: finalAwayScore },
                    actualSpread,
                    correct,
                    isPush,
                    gradedAt: new Date().toISOString(),
                    isFrozen: true,
                };

                Object.assign(pred, gradedPatch);

                // Best-effort persist to Firestore (gracefully ignores Spark quota exhaustion)
                await resilientUpdateDoc('model_predictions', predId, gradedPatch).catch(() => {});
            } catch {
                // Non-fatal: leave prediction pending and retry after throttle window
            }
        })
    );
}

function parseFirestoreValue(val: any): any {
    if (!val) return null;
    if ('stringValue' in val) return val.stringValue;
    if ('integerValue' in val) return parseInt(val.integerValue, 10);
    if ('doubleValue' in val) return parseFloat(val.doubleValue);
    if ('booleanValue' in val) return val.booleanValue;
    if ('nullValue' in val) return null;
    if ('mapValue' in val) {
        const res: any = {};
        for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
            res[k] = parseFirestoreValue(v);
        }
        return res;
    }
    if ('arrayValue' in val) {
        return (val.arrayValue.values || []).map(parseFirestoreValue);
    }
    return null;
}

async function fetchFromRestApi(limit: number): Promise<any[]> {
    assertFirestoreBudget({ reads: limit }, 'accuracy-data:rest');
    const projectId = process.env.FIREBASE_PROJECT_ID || 'studio-5044041186-4b498';
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyCsZFIQYt7yAUpRKM1-KZB0dg36_0WBSQE';
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/model_predictions?key=${apiKey}&pageSize=${limit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`REST API fetch failed: ${res.statusText}`);
    const data = await res.json();
    const docs = data.documents || [];
    recordFirestoreUsage({ reads: Math.max(1, docs.length), source: 'accuracy-data:rest' });
    return docs.map((d: any) => {
        const id = d.name.split('/').pop();
        const obj: any = { id };
        for (const [k, v] of Object.entries(d.fields || {})) {
            obj[k] = parseFirestoreValue(v);
        }
        return obj;
    });
}

export async function GET(request: NextRequest) {
    try {
        const { searchParams } = new URL(request.url);
        const sportParam = searchParams.get('sport');
        const limitParam = Math.min(Math.max(parseInt(searchParams.get('limit') || '500', 10) || 500, 1), 1000);
        const now = Date.now();

        let allPredictions: any[] = [];
        const existingCache = cachedByLimit.get(limitParam);

        if (existingCache && existingCache.expiresAt > now) {
            allPredictions = existingCache.predictions;
        } else if (!canSpendFirestore({ reads: 1 }) && existingCache) {
            allPredictions = existingCache.predictions;
        } else {
            // 1. FAST PATH: Read single-document `snapshots/model_predictions` (1 Firestore read vs 500!)
            try {
                const snap = await readSnapshot<any[]>('model_predictions');
                if (snap && Array.isArray(snap.data)) {
                    allPredictions = snap.data.slice(0, limitParam);
                }
            } catch {
                // Fall through to legacy query if snapshot unavailable
            }

            if (allPredictions.length === 0) {
                try {
                    assertFirestoreBudget({ reads: limitParam }, 'accuracy-data');
                    const snapshot = await db
                        .collection('model_predictions')
                        .orderBy('startTime', 'desc')
                        .limit(limitParam)
                        .get();
                    recordFirestoreUsage({ reads: Math.max(1, snapshot.size), source: 'accuracy-data' });

                    allPredictions = snapshot.docs.map(doc => ({
                        id: doc.id,
                        ...doc.data()
                    }));
                } catch (dbErr) {
                    console.warn('[accuracy-data] Admin SDK query failed, using Firestore REST fallback:', dbErr);
                    allPredictions = await fetchFromRestApi(limitParam);
                    allPredictions.sort((a, b) => new Date(b.startTime || 0).getTime() - new Date(a.startTime || 0).getTime());
                }
            }
            cachedByLimit.set(limitParam, {
                expiresAt: now + CACHE_TTL_MS,
                predictions: allPredictions,
                cachedAt: new Date(now).toISOString(),
            });
        }

        // On-demand grading: grade any pending game that has already finished on ESPN before filtering
        // (works even when Firestore quota is exhausted and best-effort persists when allowed).
        await autoGradePendingPredictions(allPredictions);

        const hasAuth = Boolean(request.headers.get('Authorization'));

        let predictions = allPredictions;

        // Track Record displays finished/graded non-NCAA games only (never unstarted, in-progress, or NCAA)
        predictions = predictions.filter((p: any) => {
            if (isExcludedGradingSport(p.sport)) return false;
            if (p.status !== 'graded') return false;
            const homeScore = Number(p.actualScore?.home);
            const awayScore = Number(p.actualScore?.away);
            return Number.isFinite(homeScore) && Number.isFinite(awayScore);
        });

        // Deduplicate canonical game docs (e.g. legacy `EPL_<id>` alongside `<id>`)
        predictions = dedupePredictions(predictions);

        // Tag the top ~30% per (sport, NY slate day) for NBA and NFL before sport filtering
        const topPickMeta = computeTopPickMetaMap(
            predictions.map((p: any) => {
                const sig = String(p.betSignal || '').trim().toUpperCase();
                const rec = String(p.recommendedSide || '').trim();
                const isActionable =
                    Boolean(rec) &&
                    sig !== 'NO PLAY' &&
                    sig !== 'PASS' &&
                    sig !== 'NONE' &&
                    hasValidMarketSpreadForGrading(p);
                return {
                    id: String(p.id || p.gameId),
                    sport: p.sport,
                    startTime: p.startTime || p.snapshotTime || p.updatedAt,
                    marketSpread: p.marketSpread,
                    projectedSpread: p.projectedSpread,
                    spreadSource: p.spreadSource,
                    zScore: p.zScore,
                    betSignal: p.betSignal,
                    recommendedSide: p.recommendedSide,
                    isActionable,
                };
            })
        );

        predictions = predictions.map((p: any) => {
            const meta = topPickMeta.get(String(p.id || p.gameId));
            return meta ? { ...p, ...meta } : p;
        });

        if (sportParam && sportParam !== 'ALL') {
            predictions = predictions.filter((p: any) => p.sport?.toUpperCase() === sportParam.toUpperCase());
        }

        return NextResponse.json(
            { predictions },
            {
                headers: {
                    'Cache-Control': hasAuth
                        ? 'private, no-store'
                        : 'public, s-maxage=900, stale-while-revalidate=1800',
                },
            }
        );
    } catch (error: any) {
        console.error('[accuracy-data] Error:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
