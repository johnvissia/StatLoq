import { NextRequest, NextResponse } from 'next/server';
import { auth, db } from '@/lib/firebase';
import {
  extractStripeId,
  getStripe,
  hasActiveSubscriptionStatus,
} from '@/lib/stripe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Verify ownership and return live Stripe status for a Checkout Session ID
 * passed back to `/settings?billing=success&session_id=...`.
 */
export async function GET(request: NextRequest) {
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json({ error: 'Stripe is not configured.' }, { status: 503 });
  }

  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let uid: string;
  try {
    const decoded = await auth.verifyIdToken(authHeader.slice(7).trim());
    uid = decoded.uid;
  } catch {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sessionId = request.nextUrl.searchParams.get('session_id')?.trim();
  if (!sessionId || !sessionId.startsWith('cs_')) {
    return NextResponse.json({ error: 'Invalid session_id.' }, { status: 400 });
  }

  try {
    const stripe = getStripe();
    const [session, userSnap] = await Promise.all([
      stripe.checkout.sessions.retrieve(sessionId, { expand: ['subscription'] }),
      db.collection('users').doc(uid).get(),
    ]);

    const storedCustomerId = userSnap.exists ? userSnap.data()?.stripeCustomerId : null;
    const sessionCustomerId = extractStripeId(session.customer);
    const ownerUid = session.client_reference_id || session.metadata?.firebaseUid || null;

    const ownsSession =
      ownerUid === uid ||
      (Boolean(storedCustomerId) && storedCustomerId === sessionCustomerId);

    if (!ownsSession) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const sub =
      session.subscription && typeof session.subscription === 'object'
        ? session.subscription
        : null;
    const subscriptionStatus = sub?.status || null;
    const isConfirmedActive =
      session.payment_status === 'paid' && hasActiveSubscriptionStatus(subscriptionStatus);

    return NextResponse.json({
      sessionStatus: session.status,
      paymentStatus: session.payment_status,
      subscriptionStatus,
      isActive: isConfirmedActive,
    });
  } catch (err: any) {
    console.error('[stripe/session] Error retrieving checkout session:', err?.message || err);
    return NextResponse.json(
      { error: 'Unable to verify checkout session status.' },
      { status: 500 }
    );
  }
}
