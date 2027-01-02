import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/api-auth';
import { fetchEspnSchedule } from '@/lib/espn';
import { normalizeTeamName } from '@/lib/team-names';
import { DailyGame } from '@/lib/types';
import {
    resilientUpdateDoc,
    resilientSetDoc
} from '@/lib/firestore-rest';
import { getPendingPredictionsForSync, getRecentDailyGames } from '@/lib/snapshots';
import {
    buildInjuryFingerprint,
    buildInjurySnapshot,
    extractTeamNameFromPick,
    mergePredictionWithLock,
} from '@/lib/prediction-lock';
import { selectPreferredSpreadFromBookmakers } from '@/lib/preferred-odds';
import { hasValidMarketSpreadForGrading, isExcludedGradingSport } from '@/lib/top-picks';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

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
        default: return null;
    }
}

async function fetchScoreFromEspnSummary(gameId: string, sport: string) {
    const sportPath = getEspnSportPath(sport);
    if (!sportPath || !gameId) return null;
    try {
        const url = `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/summary?event=${encodeURIComponent(gameId)}`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json();
        const comp = data.header?.competitions?.[0];
        if (!comp) return null;

        const isCompleted = comp.status?.type?.completed === true ||
            (comp.status?.type?.state === 'post' &&
                comp.status?.type?.name !== 'STATUS_POSTPONED' &&
                comp.status?.type?.name !== 'STATUS_CANCELED');
        if (!isCompleted) return null;

        const home = comp.competitors?.find((c: any) => c.homeAway === 'home');
        const away = comp.competitors?.find((c: any) => c.homeAway === 'away');
        if (!home || !away) return null;

        const homeScore = parseInt(home.score, 10);
        const awayScore = parseInt(away.score, 10);
        if (isNaN(homeScore) || isNaN(awayScore)) return null;

        return {
            homeScore,
            awayScore,
            statusDetail: comp.status?.type?.detail || 'Final'
        };
    } catch (e) {
        return null;
    }
}

export async function POST(request: NextRequest) {
    return GET(request);
}

export async function GET(request: NextRequest) {
    const authResult = await verifyApiAuth(request);
    if (!authResult.authorized) {
        return authResult.errorResponse!;
    }

    // Derive base URL cleanly; route production *.vercel.app requests through custom domain to bypass SSO
    const reqUrl = new URL(request.url);
    const configuredProdUrl = process.env.PROD_URL?.replace(/\/$/, '');
    const isProtectedVercelAlias =
        process.env.VERCEL_ENV === 'production' && reqUrl.hostname.endsWith('.vercel.app');
    const baseUrl =
        configuredProdUrl && reqUrl.hostname !== 'localhost' && reqUrl.hostname !== '127.0.0.1'
            ? configuredProdUrl
            : isProtectedVercelAlias
              ? 'https://statloq.com'
              : `${reqUrl.protocol}//${reqUrl.host}`;

    try {
        const now = new Date();
        const results: any = {
            snapshots: [],
            graded: [],
            errors: []
        };

        // 1. Fetch Schedule and bounded recent Daily Games (~60 docs instead of full 1,750+ scan)
        const allGames = await fetchEspnSchedule();
        const dailyGames = await getRecentDailyGames<DailyGame>(3);

        // 2. Load pending Predictions (~40 docs instead of full ~1,000 scan)
        const allPredictions = await getPendingPredictionsForSync<any>();

        // Cleanup check: Re-open predictions that were mistakenly graded as 0-0 for non-soccer sports
        const SOCCER_SPORTS = ['EPL', 'MLS', 'UCL'];
        for (const pred of allPredictions) {
            if (pred.status === 'graded') {
                const sportUpper = (pred.sport || '').toUpperCase();
                if (!SOCCER_SPORTS.includes(sportUpper)) {
                    if (pred.actualScore && pred.actualScore.home === 0 && pred.actualScore.away === 0) {
                        console.log(`[sync-accuracy] Resetting prematurely graded 0-0 prediction for ${pred.awayTeam} @ ${pred.homeTeam} back to pending`);
                        await resilientUpdateDoc('model_predictions', pred.id, {
                            status: 'pending',
                            actualScore: null,
                            actualSpread: null,
                            correct: null,
                            gradedAt: null
                        });
                        pred.status = 'pending';
                        pred.actualScore = null;
                    }
                }
            }
        }

        const pendingPredictions = allPredictions.filter(p => p.status === 'pending');
        const existingByGameId = new Map<string, any>();
        for (const p of allPredictions) {
            const gid = String(p.gameId || p.id || '').replace(/^[A-Z]+_/, '').trim();
            if (!gid) continue;
            const prev = existingByGameId.get(gid);
            if (!prev || (!/^[A-Z]+_/.test(String(p.id)) && /^[A-Z]+_/.test(String(prev.id)))) {
                existingByGameId.set(gid, p);
            }
        }
        const knownGameIds = new Set(existingByGameId.keys());

        // 3. Snapshot Upcoming Games (within 15m window before start)
        for (const game of allGames) {
            const gameTime = new Date(game.startTime);
            const timeUntilStart = gameTime.getTime() - now.getTime();
            const hName = normalizeTeamName(game.homeTeam.name);
            const aName = normalizeTeamName(game.awayTeam.name);

            // Put picks into Track Record immediately once a real line exists within 36 hours;
            // freeze the closing line & pick at 15 minutes before game start.
            const shouldFreezeNow = timeUntilStart <= 15 * 60 * 1000;
            const isRelevantForSnapshot = timeUntilStart <= 36 * 60 * 1000 && timeUntilStart >= 0 && game.statusState !== 'in' && game.statusState !== 'post';

            // If prediction already exists in Firestore but is not frozen yet, freeze it as soon as we enter the window or start
            if ((timeUntilStart <= 15 * 60 * 1000 || game.statusState === 'in') && game.statusState !== 'post') {
                const existingPred = existingByGameId.get(String(game.id));
                if (existingPred && !existingPred.isFrozen && existingPred.status === 'pending') {
                    console.log(`[sync-accuracy] Freezing existing prediction for ${game.sport}: ${aName} @ ${hName}`);
                    await resilientUpdateDoc('model_predictions', existingPred.id || game.id, {
                        isFrozen: true,
                        frozenAt: now.toISOString(),
                    });
                    existingPred.isFrozen = true;
                    results.snapshots.push(`Locked: ${game.sport}: ${aName} @ ${hName}`);
                }
            }

            if (isRelevantForSnapshot && !knownGameIds.has(String(game.id))) {
                if (isExcludedGradingSport(game.sport)) {
                    continue;
                }
                const dg = dailyGames.find(d =>
                    normalizeTeamName(d.homeTeam) === hName &&
                    normalizeTeamName(d.awayTeam) === aName
                );

                let spreadPoints: number | null = null;
                let spreadSource = 'none';

                const preferredSpread = selectPreferredSpreadFromBookmakers(dg?.bookmakerOdds, game.homeTeam.name);
                if (preferredSpread) {
                    spreadPoints = preferredSpread.points;
                    spreadSource = preferredSpread.source;
                }

                if (spreadPoints === null) {
                    if (game.sport === 'UCL' || game.sport === 'EPL') {
                        spreadSource = 'EVEN';
                    } else {
                        console.log(`[sync-accuracy] SKIP ${aName} @ ${hName} — no spread found in daily_games`);
                        continue;
                    }
                }

                const spreadQuery = spreadPoints !== null ? String(spreadPoints) : 'null';
                console.log(`[sync-accuracy] Snapshotting ${game.sport} game: ${aName} @ ${hName} | Line: ${spreadQuery} (${spreadSource})`);

                let endpoint = `/api/predict-game?home=${encodeURIComponent(hName)}&away=${encodeURIComponent(aName)}&marketSpread=${spreadQuery}`;
                if (game.sport === 'NCAAM') endpoint = `/api/predict-ncaam?home=${encodeURIComponent(hName)}&away=${encodeURIComponent(aName)}&marketSpread=${spreadQuery}`;
                if (game.sport === 'MLB') endpoint = `/api/predict-mlb?home=${encodeURIComponent(hName)}&away=${encodeURIComponent(aName)}&marketSpread=${spreadQuery}`;
                if (game.sport === 'NFL') endpoint = `/api/predict-nfl?home=${encodeURIComponent(hName)}&away=${encodeURIComponent(aName)}&marketSpread=${spreadQuery}`;
                if (game.sport === 'UCL' || game.sport === 'EPL') endpoint = `/api/predict-soccer?home=${encodeURIComponent(hName)}&away=${encodeURIComponent(aName)}&league=${game.sport}`;

                try {
                    const internalHeaders: Record<string, string> = process.env.CRON_SECRET
                        ? { Authorization: `Bearer ${process.env.CRON_SECRET}` }
                        : request.headers.get('Authorization')
                          ? { Authorization: request.headers.get('Authorization')! }
                          : {};
                    const predRes = await fetch(`${baseUrl}${endpoint}`, { headers: internalHeaders });
                    const predJson = await predRes.json();

                    const rawRecSide =
                        predJson.prediction?.recommendedSide ??
                        predJson.recommendedSide ??
                        predJson.modelPick ??
                        null;
                    const cleanRecSide = extractTeamNameFromPick(
                        rawRecSide,
                        game.homeTeam.name,
                        game.awayTeam.name
                    );
                    const prediction = predJson.prediction
                        ? {
                              ...predJson.prediction,
                              recommendedSide: cleanRecSide || null,
                          }
                        : (rawRecSide !== null || predJson.modelPick ? {
                              projectedSpread: predJson.projectedSpread ?? -(predJson.predictedMargin ?? 0),
                              zScore: predJson.zScore ?? 0,
                              betSignal: predJson.betSignal ?? 'No Play',
                              recommendedSide: cleanRecSide || null,
                          } : null);

                    if (predRes.ok && prediction) {
                        const injurySnapshot = buildInjurySnapshot(
                            predJson.injuries,
                            game.homeTeam.name,
                            game.awayTeam.name
                        );
                        const injuryFingerprint = buildInjuryFingerprint(injurySnapshot);
                        const { record: predData } = mergePredictionWithLock(
                            existingByGameId.get(String(game.id)),
                            {
                                id: game.id,
                                gameId: game.id,
                                sport: game.sport,
                                homeTeam: game.homeTeam.name,
                                awayTeam: game.awayTeam.name,
                                startTime: game.startTime,
                                snapshotTime: now.toISOString(),
                                marketSpread: spreadPoints,
                                spreadSource: spreadSource,
                                projectedSpread: prediction.projectedSpread,
                                zScore: prediction.zScore,
                                betSignal: prediction.betSignal,
                                recommendedSide: prediction.recommendedSide,
                                injurySnapshot,
                                injuryFingerprint,
                                status: 'pending',
                                isFrozen: shouldFreezeNow,
                                frozenAt: shouldFreezeNow ? now.toISOString() : null,
                                actualScore: null,
                                correct: null
                            },
                            now.toISOString()
                        );

                        const targetDocId = predData.id || game.id;
                        await resilientSetDoc('model_predictions', targetDocId, predData);
                        results.snapshots.push(`${game.sport}: ${aName} @ ${hName} (Line: ${spreadPoints})`);
                        knownGameIds.add(String(game.id));
                        existingByGameId.set(String(game.id), predData);
                        pendingPredictions.push({ ...predData, id: targetDocId });
                    }
                } catch (e: any) {
                    results.errors.push(`Prediction failed for ${game.id}: ${e.message}`);
                }
            }
        }

        // 4. Grade Pending Predictions
        // Matches by:
        // A) Direct gameId / event ID match against allGames
        // B) Team name matching fallback against allGames
        // C) Direct fetch from ESPN summary endpoint by ID (if not in allGames or score not yet populated)
        for (const pred of pendingPredictions) {
            if (isExcludedGradingSport(pred.sport)) continue;
            if (!hasValidMarketSpreadForGrading(pred)) continue;
            const predId = pred.id || pred.gameId;
            const predGameId = pred.gameId || pred.id;
            const hNorm = normalizeTeamName(pred.homeTeam || '').toLowerCase();
            const aNorm = normalizeTeamName(pred.awayTeam || '').toLowerCase();
            const isSoccer = SOCCER_SPORTS.includes((pred.sport || '').toUpperCase());

            let finalHomeScore: number | null = null;
            let finalAwayScore: number | null = null;
            let isFinal = false;

            // Step A: Check allGames by ID
            let matchedGame = allGames.find(g => g.id === predGameId || g.id === predId);

            // Step B: Check allGames by normalized team names
            if (!matchedGame) {
                matchedGame = allGames.find(g => {
                    const ghNorm = normalizeTeamName(g.homeTeam?.name || '').toLowerCase();
                    const gaNorm = normalizeTeamName(g.awayTeam?.name || '').toLowerCase();
                    return ghNorm === hNorm && gaNorm === aNorm;
                });
            }

            if (matchedGame) {
                const isCompleted = matchedGame.completed === true ||
                    (matchedGame.statusState === 'post' && (
                        matchedGame.statusDetail?.toLowerCase().includes('final') ||
                        matchedGame.statusDetail?.toLowerCase().includes('ft') ||
                        isSoccer
                    ));

                if (isCompleted) {
                    const hs = matchedGame.liveScore?.home;
                    const as = matchedGame.liveScore?.away;
                    if (typeof hs === 'number' && typeof as === 'number' && !isNaN(hs) && !isNaN(as)) {
                        if (isSoccer || !(hs === 0 && as === 0)) {
                            finalHomeScore = hs;
                            finalAwayScore = as;
                            isFinal = true;
                        }
                    }
                }
            }

            // Step C: Fallback to direct ESPN summary fetch (for games outside the schedule window or not yet resolved in allGames)
            if (!isFinal && predGameId) {
                const gameStartTime = pred.startTime ? new Date(pred.startTime).getTime() : 0;
                // If game was scheduled in the past or now
                if (!gameStartTime || gameStartTime <= now.getTime()) {
                    const espnSummary = await fetchScoreFromEspnSummary(predGameId, pred.sport);
                    if (espnSummary) {
                        const { homeScore, awayScore } = espnSummary;
                        if (isSoccer || !(homeScore === 0 && awayScore === 0)) {
                            finalHomeScore = homeScore;
                            finalAwayScore = awayScore;
                            isFinal = true;
                        }
                    }
                }
            }

            // Grade if completed
            if (isFinal && finalHomeScore !== null && finalAwayScore !== null) {
                const actualSpread = finalAwayScore - finalHomeScore;
                const marketSpread = Number(pred.marketSpread ?? 0);
                const recRaw = String(pred.recommendedSide || '').trim();
                const isNoPlay = !recRaw || String(pred.betSignal || '').toLowerCase() === 'no play';

                let correct: boolean | null = null;
                let isPush = false;

                if (!isNoPlay) {
                    const recNorm = normalizeTeamName(recRaw).toLowerCase();
                    let isHomeSide = recNorm.length > 0 && hNorm.length > 0 && (recNorm === hNorm || hNorm.includes(recNorm) || recNorm.includes(hNorm));
                    let isAwaySide = recNorm.length > 0 && aNorm.length > 0 && (recNorm === aNorm || aNorm.includes(recNorm) || recNorm.includes(aNorm));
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

                await resilientUpdateDoc('model_predictions', predId, {
                    status: 'graded',
                    actualScore: { home: finalHomeScore, away: finalAwayScore },
                    actualSpread: actualSpread,
                    correct: correct,
                    isPush,
                    gradedAt: now.toISOString(),
                    isFrozen: true
                });

                const outcomeLabel = correct === true ? 'HIT' : correct === false ? 'MISS' : 'NO PLAY / PUSH';
                results.graded.push(`${pred.sport}: ${pred.awayTeam} ${finalAwayScore} - ${finalHomeScore} ${pred.homeTeam} (${outcomeLabel})`);
                console.log(`[sync-accuracy] GRADED ${pred.sport}: ${pred.awayTeam} ${finalAwayScore} - ${finalHomeScore} ${pred.homeTeam} => ${outcomeLabel}`);
            }
        }

        return NextResponse.json(results);

    } catch (error: any) {
        console.error('[sync-accuracy] Error:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
