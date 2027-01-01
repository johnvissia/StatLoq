import { NextRequest, NextResponse } from 'next/server';
import { fetchEspnSchedule } from '@/lib/espn';
import { verifyApiAuth } from '@/lib/api-auth';
import { normalizeTeamName } from '@/lib/team-names';
import { DailyGame } from '@/lib/types';
import { resilientSetDoc } from '@/lib/firestore-rest';
import { getPendingPredictionsForSync, getRecentDailyGames } from '@/lib/snapshots';
import { syncAllInjuriesFromESPN } from '@/lib/services/espn-injuries';
import {
    buildInjuryFingerprint,
    buildInjurySnapshot,
    extractTeamNameFromPick,
    mergePredictionWithLock,
} from '@/lib/prediction-lock';
import { selectPreferredSpreadFromBookmakers } from '@/lib/preferred-odds';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(request: NextRequest) {
    const authResult = await verifyApiAuth(request);
    if (!authResult.authorized) {
        return authResult.errorResponse!;
    }
    try {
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
        const now = new Date();

        // 1. Update NBA injuries from ESPN in background
        await syncAllInjuriesFromESPN().catch(e => {
            console.warn('[run-nba-engine] Failed to sync injuries:', e.message);
        });

        // 2. Fetch full schedule, odds, and existing predictions (for sticky pick locking)
        const [allGames, dailyGames, existingPredictions] = await Promise.all([
            fetchEspnSchedule(),
            getRecentDailyGames<DailyGame>(3),
            getPendingPredictionsForSync<any>(),
        ]);
        const existingByGameId = new Map<string, any>();
        for (const p of existingPredictions) {
            const gid = String(p.gameId || p.id || '').replace(/^[A-Z]+_/, '').trim();
            if (!gid) continue;
            const prev = existingByGameId.get(gid);
            if (!prev || (!/^[A-Z]+_/.test(String(p.id)) && /^[A-Z]+_/.test(String(prev.id)))) {
                existingByGameId.set(gid, p);
            }
        }

        const formatNyDate = (date: Date) => {
            const parts = new Intl.DateTimeFormat('en-US', {
                timeZone: 'America/New_York',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).formatToParts(date);
            return `${parts.find(p => p.type === 'year')?.value}-${parts.find(p => p.type === 'month')?.value}-${parts.find(p => p.type === 'day')?.value}`;
        };
        const todayNy = formatNyDate(now);

        const twentyFourHours = 24 * 60 * 60 * 1000;
        const nowMs = now.getTime();
        const isPreGameUpcoming = (g: any) => {
            if (g.sport !== 'NBA') return false;
            if (g.statusState !== 'pre') return false;
            const gameTime = new Date(g.startTime).getTime();
            return Number.isFinite(gameTime) && gameTime > nowMs;
        };

        const todayNbaGames = allGames.filter(g => {
            if (!isPreGameUpcoming(g)) return false;
            const gameNy = formatNyDate(new Date(g.startTime));
            return gameNy === todayNy;
        });

        const targetNbaGames = todayNbaGames.length > 0 ? todayNbaGames : allGames.filter(g => {
            if (!isPreGameUpcoming(g)) return false;
            const gameTime = new Date(g.startTime).getTime();
            return gameTime - nowMs <= twentyFourHours;
        });

        const predictedGames: any[] = [];

        for (const game of targetNbaGames) {
            const gameTimeMs = new Date(game.startTime).getTime();
            const timeUntilStart = gameTimeMs - nowMs;
            const shouldFreezeNow = timeUntilStart <= 15 * 60 * 1000;
            const existing = existingByGameId.get(String(game.id));

            // Never re-run or overwrite a graded/frozen game (including frozen No Play)
            if (existing && (existing.status === 'graded' || existing.isFrozen === true)) {
                predictedGames.push(existing);
                continue;
            }

            const hName = normalizeTeamName(game.homeTeam.name);
            const aName = normalizeTeamName(game.awayTeam.name);

            const dg = (dailyGames as any[]).find((d: any) =>
                normalizeTeamName(d.homeTeam) === hName &&
                normalizeTeamName(d.awayTeam) === aName
            );

            const preferredSpread = selectPreferredSpreadFromBookmakers(dg?.bookmakerOdds, game.homeTeam.name);
            if (!preferredSpread) {
                continue;
            }
            const spreadPoints = preferredSpread.points;
            const spreadSource = preferredSpread.source;

            try {
                const internalHeaders: Record<string, string> = process.env.CRON_SECRET
                    ? { Authorization: `Bearer ${process.env.CRON_SECRET}` }
                    : request.headers.get('Authorization')
                      ? { Authorization: request.headers.get('Authorization')! }
                      : {};
                const predRes = await fetch(
                    `${baseUrl}/api/predict-game?home=${encodeURIComponent(hName)}&away=${encodeURIComponent(aName)}&marketSpread=${spreadPoints}`,
                    { headers: internalHeaders }
                );
                const predJson = await predRes.json();

                if (predRes.ok) {
                    const prediction = predJson.prediction || {
                        projectedSpread: -(predJson.predictedMargin ?? 0),
                        zScore: predJson.zScore ?? 0,
                        betSignal: predJson.betSignal ?? 'No Play',
                        recommendedSide: predJson.recommendedSide ?? predJson.modelPick ?? null,
                        confidence: predJson.confidence ?? 'Medium'
                    };

                    const rawRec = prediction.recommendedSide ?? predJson.recommendedSide ?? predJson.modelPick ?? null;
                    const cleanRec = extractTeamNameFromPick(rawRec, game.homeTeam.name, game.awayTeam.name);
                    const injurySnapshot = buildInjurySnapshot(
                        predJson.injuries,
                        game.homeTeam.name,
                        game.awayTeam.name
                    );
                    const injuryFingerprint = buildInjuryFingerprint(injurySnapshot);
                    const { record: gameData } = mergePredictionWithLock(
                        existing,
                        {
                            id: existing?.id || game.id,
                            gameId: game.id,
                            sport: 'NBA',
                            matchup: `${game.awayTeam.name} @ ${game.homeTeam.name}`,
                            homeTeam: game.homeTeam.name,
                            awayTeam: game.awayTeam.name,
                            startTime: game.startTime,
                            snapshotTime: now.toISOString(),
                            marketSpread: spreadPoints,
                            spreadSource,
                            projectedSpread: prediction.projectedSpread,
                            zScore: prediction.zScore,
                            signal: prediction.betSignal || 'No Play',
                            betSignal: prediction.betSignal || 'No Play',
                            recommendedSide: cleanRec || null,
                            confidence: prediction.confidence,
                            injurySnapshot,
                            injuryFingerprint,
                            status: 'pending',
                            isFrozen: shouldFreezeNow,
                            frozenAt: shouldFreezeNow ? now.toISOString() : null
                        },
                        now.toISOString()
                    );

                    predictedGames.push(gameData);

                    // Persist prediction to Firestore (sticking to existing pick unless injuries changed)
                    await resilientSetDoc('model_predictions', gameData.id || game.id, gameData).catch(err => {
                        console.warn(`[run-nba-engine] Failed to cache prediction for ${game.id}:`, err.message);
                    });
                }
            } catch (err: any) {
                console.error(`[run-nba-engine] Prediction failed for ${aName} @ ${hName}:`, err.message);
            }
        }

        return NextResponse.json({
            success: true,
            sport: 'NBA',
            generatedAt: now.toISOString(),
            totalGames: predictedGames.length,
            games: predictedGames
        });

    } catch (error: any) {
        console.error('[run-nba-engine] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to run NBA engine' }, { status: 500 });
    }
}
