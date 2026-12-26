import { NextRequest, NextResponse } from 'next/server';
import { db, auth } from '@/lib/firebase';
import { FieldValue } from 'firebase-admin/firestore';
import {
  DAILY_REWARD_COINS,
  canCollectDailyCoins,
  getNextMidnightEtMs,
} from '@/lib/coin-reset';

export const dynamic = 'force-dynamic';

const FIREBASE_API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyCsZFIQYt7yAUpRKM1-KZB0dg36_0WBSQE';

async function verifyToken(idToken: string): Promise<string | null> {
  // 1. Try Firebase Admin SDK verification
  try {
    const decoded = await auth.verifyIdToken(idToken);
    if (decoded?.uid) return decoded.uid;
  } catch {
    // Admin SDK failed, fall back to Identity Toolkit REST
  }

  // 2. Resilient fallback: Google Identity Toolkit REST verification
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.users && data.users[0]?.localId) {
        return data.users[0].localId;
      }
    }
  } catch (err: any) {
    console.error('[collect-coins] Identity Toolkit verification error:', err.message);
  }

  return null;
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ success: false, error: 'Unauthorized: Missing auth token.' }, { status: 401 });
    }

    const idToken = authHeader.substring(7);
    const uid = await verifyToken(idToken);

    if (!uid) {
      return NextResponse.json({ success: false, error: 'Unauthorized: Invalid token or expired session.' }, { status: 401 });
    }

    const now = Date.now();
    const newTimestamp = new Date(now).toISOString();
    const userRef = db.collection('users').doc(uid);

    // Atomic transaction prevents concurrent requests from double-claiming the daily reward
    const result = await db.runTransaction(async tx => {
      const snap = await tx.get(userRef);
      if (!snap.exists) {
        return { kind: 'not_found' as const };
      }

      const userData = snap.data() || {};

      if (!canCollectDailyCoins(userData.lastCoinCollection, now)) {
        const nextMidnightMs = getNextMidnightEtMs(now);
        const remainingMs = Math.max(0, nextMidnightMs - now);
        const totalMinutes = Math.ceil(remainingMs / (1000 * 60));
        const hoursRemaining = Math.floor(totalMinutes / 60);
        const minutesRemaining = totalMinutes % 60;
        return {
          kind: 'cooldown' as const,
          hoursRemaining,
          minutesRemaining,
          nextAvailable: new Date(nextMidnightMs).toISOString(),
        };
      }

      const currentBalance = Number(userData.balance) || 0;
      const newBalance = currentBalance + DAILY_REWARD_COINS;

      tx.update(userRef, {
        balance: FieldValue.increment(DAILY_REWARD_COINS),
        lastCoinCollection: newTimestamp,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return { kind: 'ok' as const, newBalance };
    });

    if (result.kind === 'not_found') {
      return NextResponse.json({ success: false, error: 'User profile not found.' }, { status: 404 });
    }

    if (result.kind === 'cooldown') {
      const waitText =
        result.hoursRemaining > 0
          ? `${result.hoursRemaining}h ${result.minutesRemaining}m`
          : `${Math.max(1, result.minutesRemaining)}m`;
      return NextResponse.json(
        {
          success: false,
          error: `Daily reward already claimed today. Resets at midnight ET (in ${waitText}).`,
          nextAvailable: result.nextAvailable,
        },
        { status: 429 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Successfully collected ${DAILY_REWARD_COINS} coins!`,
      reward: DAILY_REWARD_COINS,
      newBalance: result.newBalance,
      lastCoinCollection: newTimestamp,
    });
  } catch (error: any) {
    console.error('[collect-coins] Error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Server error' }, { status: 500 });
  }
}
