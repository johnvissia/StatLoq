import { NextRequest, NextResponse } from 'next/server';
import { db, auth } from '@/lib/firebase';
import { FieldValue } from 'firebase-admin/firestore';
import type { ParlayLeg, SportName, UserBet } from '@/lib/types';
import { isRealMoneyBet } from '@/lib/bet-utils';
import {
  type EspnScoreboardEvent,
  type ParsedBoxScorePlayer,
  resolveCanonicalSport,
  getEspnSportPath,
  getCandidateDatesYYYYMMDD,
  parseEspnScoreboardEvents,
  findMatchingEspnEvent,
  gradeGameLine,
  gradeLiveGameLineEarly,
  parseEspnSummaryBoxScore,
  gradePlayerPropLeg,
  gradeLivePlayerPropEarly,
  computeParlaySettlement,
  computeSingleSettlement,
} from '@/lib/espn-grading';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const FIREBASE_API_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyCsZFIQYt7yAUpRKM1-KZB0dg36_0WBSQE';

async function verifyIdToken(idToken: string): Promise<string | null> {
  try {
    const decoded = await auth.verifyIdToken(idToken);
    if (decoded?.uid) return decoded.uid;
  } catch {
    // Fallback to Identity Toolkit REST lookup
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.users?.[0]?.localId) return String(data.users[0].localId);
    }
  } catch {
    // Ignore fallback error
  }
  return null;
}

function isBetReady(bet: UserBet, nowMs: number): boolean {
  if (bet.status !== 'pending') return false;
  if (bet.betType === 'parlay' && Array.isArray(bet.legs) && bet.legs.length > 0) {
    return bet.legs.some(leg => {
      const st = leg.legStatus || leg.status || 'pending';
      if (st !== 'pending' || !leg.commenceTime) return false;
      const ms = new Date(leg.commenceTime).getTime();
      return Number.isFinite(ms) && nowMs >= ms;
    });
  }
  if (!bet.commenceTime) return false;
  const ms = new Date(bet.commenceTime).getTime();
  return Number.isFinite(ms) && nowMs >= ms;
}

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const uid = await verifyIdToken(match[1].trim());
  if (!uid) {
    return NextResponse.json({ success: false, error: 'Invalid session' }, { status: 401 });
  }

  const nowMs = Date.now();
  const settledAt = new Date(nowMs).toISOString();
  let gradedBets = 0;
  let updatedParlayLegs = 0;
  let pendingChecked = 0;

  try {
    const userRef = db.collection('users').doc(uid);
    const pendingSnap = await userRef
      .collection('bets')
      .where('status', '==', 'pending')
      .limit(50)
      .get();

    const qualifying: Array<{
      betId: string;
      bet: UserBet;
      docRef: FirebaseFirestore.DocumentReference;
    }> = [];

    pendingSnap.forEach(docSnap => {
      const bet = { ...(docSnap.data() as UserBet), id: docSnap.id, userId: uid };
      if (isBetReady(bet, nowMs)) {
        qualifying.push({ betId: docSnap.id, bet, docRef: docSnap.ref });
      }
    });

    // Also finish grading remaining pending legs on recently lost parlays (never changes payout/status)
    const lostParlaysSnap = await userRef
      .collection('bets')
      .where('status', '==', 'lost')
      .limit(25)
      .get();
    lostParlaysSnap.forEach(docSnap => {
      const bet = { ...(docSnap.data() as UserBet), id: docSnap.id, userId: uid };
      if (
        bet.betType === 'parlay' &&
        Array.isArray(bet.legs) &&
        bet.legs.some(leg => {
          const st = leg.legStatus || leg.status || 'pending';
          if (st !== 'pending' || !leg.commenceTime) return false;
          const ms = new Date(leg.commenceTime).getTime();
          return Number.isFinite(ms) && ms <= nowMs;
        })
      ) {
        qualifying.push({ betId: docSnap.id, bet, docRef: docSnap.ref });
      }
    });

    pendingChecked = qualifying.length;
    if (qualifying.length === 0) {
      return NextResponse.json({
        success: true,
        pendingChecked: 0,
        gradedBets: 0,
        updatedParlayLegs: 0,
      });
    }

    // Collect only the exact ESPN sport/date scoreboards needed for this user's pending bets
    const targets: Array<{ sport: SportName; sportPath: string; date: string }> = [];
    const targetKeys = new Set<string>();

    const addTarget = (sportRaw?: string, commenceTime?: string) => {
      const sport = resolveCanonicalSport(sportRaw);
      const sportPath = getEspnSportPath(sportRaw);
      if (!sport || !sportPath || !commenceTime) return;
      for (const date of getCandidateDatesYYYYMMDD(commenceTime)) {
        const key = `${sportPath}:${date}`;
        if (!targetKeys.has(key)) {
          targetKeys.add(key);
          targets.push({ sport, sportPath, date });
        }
      }
    };

    for (const { bet } of qualifying) {
      if (bet.betType === 'parlay' && Array.isArray(bet.legs)) {
        for (const leg of bet.legs) {
          const st = leg.legStatus || leg.status || 'pending';
          if (st !== 'pending') continue;
          addTarget(leg.sport || bet.sport, leg.commenceTime);
        }
      } else {
        addTarget(bet.sport, bet.commenceTime);
      }
    }

    const eventsById = new Map<string, EspnScoreboardEvent>();
    const allEvents: EspnScoreboardEvent[] = [];

    await Promise.allSettled(
      targets.map(async ({ sport, sportPath, date }) => {
        const url = `https://site.api.espn.com/apis/site/v2/sports/${sportPath}/scoreboard?dates=${date}`;
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json();
        for (const ev of parseEspnScoreboardEvents(sport, sportPath, json)) {
          if (!eventsById.has(ev.id)) {
            eventsById.set(ev.id, ev);
            allEvents.push(ev);
          }
        }
      })
    );

    const matchTarget = (
      sport: string | undefined,
      commenceTime: string | undefined,
      gameId: string | undefined,
      espnEventId: string | undefined,
      matchup: string | undefined,
      pick: string | undefined
    ) =>
      findMatchingEspnEvent(
        { sport, commenceTime, gameId, espnEventId, matchup, pick },
        eventsById,
        allEvents
      );

    // Fetch box scores only for finished events that have pending player props
    const summaryNeeded = new Map<string, EspnScoreboardEvent>();
    for (const { bet } of qualifying) {
      const legs =
        bet.betType === 'parlay' && Array.isArray(bet.legs)
          ? bet.legs.filter(l => (l.legStatus || l.status || 'pending') === 'pending')
          : [
              {
                betType: bet.betType,
                sport: bet.sport,
                commenceTime: bet.commenceTime,
                gameId: bet.gameId,
                espnEventId: bet.espnEventId,
                matchup: bet.matchup,
                pick: bet.pick,
              },
            ];

      for (const t of legs) {
        if (t.betType !== 'player_prop') continue;
        const ev = matchTarget(
          t.sport || bet.sport,
          t.commenceTime,
          t.gameId,
          t.espnEventId,
          t.matchup,
          t.pick
        );
        if (ev && (ev.state === 'final' || ev.isLive) && !summaryNeeded.has(ev.id)) {
          summaryNeeded.set(ev.id, ev);
        }
      }
    }

    const boxScoresByEventId = new Map<
      string,
      { byId: Map<string, ParsedBoxScorePlayer>; byName: Map<string, ParsedBoxScorePlayer> }
    >();

    await Promise.allSettled(
      Array.from(summaryNeeded.values()).map(async ev => {
        const res = await fetch(
          `https://site.api.espn.com/apis/site/v2/sports/${ev.sportPath}/summary?event=${ev.id}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const json = await res.json();
        const parsedBox = parseEspnSummaryBoxScore(ev.sport, json);
        // Never grade props off an empty box score (avoids false DNP refunds right as a game ends)
        if (parsedBox.byId.size === 0 && parsedBox.byName.size === 0) return;
        boxScoresByEventId.set(ev.id, parsedBox);
      })
    );

    // Grade atomically so double-grading with the cron job is impossible
    for (const { bet, docRef } of qualifying) {
      const isLiveBet = isRealMoneyBet(bet);

      if (bet.betType === 'parlay' && Array.isArray(bet.legs) && bet.legs.length > 0) {
        const proposed = new Map<
          number,
          { result: 'won' | 'lost' | 'push'; espnEventId: string; finalScore: string }
        >();

        bet.legs.forEach((leg, idx) => {
          const st = leg.legStatus || leg.status || 'pending';
          if (st !== 'pending') return;
          const ev = matchTarget(
            leg.sport || bet.sport,
            leg.commenceTime,
            leg.gameId,
            leg.espnEventId,
            leg.matchup,
            leg.pick
          );
          if (!ev) return;

          if (ev.state === 'canceled') {
            proposed.set(idx, { result: 'push', espnEventId: ev.id, finalScore: 'CANCELED' });
            return;
          }

          let result: 'won' | 'lost' | 'push' | null = null;
          if (ev.state === 'final') {
            if (leg.betType === 'player_prop') {
              const box = boxScoresByEventId.get(ev.id);
              if (box) result = gradePlayerPropLeg(leg, box);
            } else {
              result = gradeGameLine(leg.betType, leg.pick, ev);
            }
          } else if (ev.isLive) {
            if (leg.betType === 'player_prop') {
              const box = boxScoresByEventId.get(ev.id);
              if (box) result = gradeLivePlayerPropEarly(leg, box);
            } else {
              result = gradeLiveGameLineEarly(leg.betType, leg.pick, ev);
            }
          } else {
            return;
          }

          if (result) {
            proposed.set(idx, { result, espnEventId: ev.id, finalScore: ev.finalScore });
          }
        });

        if (proposed.size === 0) continue;

        const txResult = await db.runTransaction(async tx => {
          const freshSnap = await tx.get(docRef);
          if (!freshSnap.exists) return { changedLegs: 0, settled: false };
          const freshBet = freshSnap.data() as UserBet;
          const isAlreadyLostParlay = freshBet.status === 'lost' && freshBet.betType === 'parlay';
          if ((freshBet.status !== 'pending' && !isAlreadyLostParlay) || !Array.isArray(freshBet.legs)) {
            return { changedLegs: 0, settled: false };
          }

          let changedLegs = 0;
          const nextLegs: ParlayLeg[] = freshBet.legs.map((leg, idx) => {
            const st = leg.legStatus || leg.status || 'pending';
            if (st !== 'pending') return leg;
            const upd = proposed.get(idx);
            if (!upd) return leg;
            changedLegs++;
            return {
              ...leg,
              status: upd.result,
              legStatus: upd.result,
              espnEventId: upd.espnEventId,
              finalScore: upd.finalScore,
              settledAt,
            };
          });

          if (changedLegs === 0) return { changedLegs: 0, settled: false };

          if (isAlreadyLostParlay) {
            tx.update(docRef, { legs: nextLegs });
            return { changedLegs, settled: false };
          }

          const settlement = computeParlaySettlement(
            Number(freshBet.stake) || 0,
            nextLegs,
            freshBet.profitBoostPercent
          );
          if (settlement.status !== 'pending') {
            tx.update(docRef, {
              legs: nextLegs,
              status: settlement.status,
              payout: settlement.payout,
              settledAt,
            });
            if (!isLiveBet && settlement.payout > 0) {
              tx.update(userRef, {
                balance: FieldValue.increment(settlement.payout),
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
            return { changedLegs, settled: true };
          }

          tx.update(docRef, { legs: nextLegs });
          return { changedLegs, settled: false };
        });

        updatedParlayLegs += txResult.changedLegs;
        if (txResult.settled) gradedBets++;
      } else {
        const ev = matchTarget(
          bet.sport,
          bet.commenceTime,
          bet.gameId,
          bet.espnEventId,
          bet.matchup,
          bet.pick
        );
        if (!ev) continue;

        let result: 'won' | 'lost' | 'push' | null = null;
        let finalScore = ev.finalScore;

        if (ev.state === 'canceled') {
          result = 'push';
          finalScore = 'CANCELED';
        } else if (ev.state === 'final') {
          if (bet.betType === 'player_prop') {
            const box = boxScoresByEventId.get(ev.id);
            if (box) {
              result = gradePlayerPropLeg(
                {
                  playerId: bet.playerId,
                  playerName: bet.playerName,
                  pick: bet.pick,
                  market: bet.market,
                  line: bet.line,
                },
                box
              );
            }
          } else {
            result = gradeGameLine(bet.betType, bet.pick, ev);
          }
        } else if (ev.isLive) {
          if (bet.betType === 'player_prop') {
            const box = boxScoresByEventId.get(ev.id);
            if (box) {
              result = gradeLivePlayerPropEarly(
                {
                  playerId: bet.playerId,
                  playerName: bet.playerName,
                  pick: bet.pick,
                  market: bet.market,
                  line: bet.line,
                },
                box
              );
            }
          } else {
            result = gradeLiveGameLineEarly(bet.betType, bet.pick, ev);
          }
        } else {
          continue;
        }

        if (!result) continue;

        const payout = computeSingleSettlement(
          Number(bet.stake) || 0,
          Number(bet.potentialWinnings) || 0,
          Number(bet.odds) || 0,
          result
        );

        const didSettle = await db.runTransaction(async tx => {
          const freshSnap = await tx.get(docRef);
          if (!freshSnap.exists) return false;
          const freshBet = freshSnap.data() as UserBet;
          if (freshBet.status !== 'pending') return false;

          tx.update(docRef, {
            status: result,
            payout,
            finalScore,
            espnEventId: ev.id,
            settledAt,
          });
          if (!isLiveBet && payout > 0) {
            tx.update(userRef, {
              balance: FieldValue.increment(payout),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
          return true;
        });

        if (didSettle) gradedBets++;
      }
    }

    return NextResponse.json({
      success: true,
      pendingChecked,
      gradedBets,
      updatedParlayLegs,
    });
  } catch (err: any) {
    console.error('[user/grade-my-bets] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to check results' },
      { status: 500 }
    );
  }
}
