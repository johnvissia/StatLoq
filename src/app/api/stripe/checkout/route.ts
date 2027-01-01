import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { auth, db } from '@/lib/firebase';
import {
  getAppBaseUrl,
  getStripe,
  hasActiveSubscriptionStatus,
  isStripeConfigured,
} from '@/lib/stripe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isStripeConfigured()) {
    return NextResponse.json(
      {
        error:
          'Stripe is not configured yet. Add STRIPE_SECRET_KEY and STRIPE_PRICE_ID to your environment.',
      },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized: Please sign in first.' }, { status: 401 });
  }

  let uid: string;
  let email: string | undefined;
  try {
    const decoded = await auth.verifyIdToken(authHeader.slice(7).trim());
    uid = decoded.uid;
    email = decoded.email;
  } catch {
    return NextResponse.json({ error: 'Unauthorized: Invalid session token.' }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const rawKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  const clientKey = rawKey && /^[A-Za-z0-9_-]{8,128}$/.test(rawKey) ? rawKey : null;

  const stripe = getStripe();
  const priceId = process.env.STRIPE_PRICE_ID!;
  const baseUrl = getAppBaseUrl(request);

  try {
    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { error: 'User profile not found. Please reload and try again.' },
        { status: 404 }
      );
    }

    const userData = userSnap.data() || {};

    // Prevent duplicate active Stripe subscriptions; send them to Billing Portal instead.
    if (
      userData.proSource === 'stripe' &&
      userData.stripeSubscriptionId &&
      hasActiveSubscriptionStatus(userData.subscriptionStatus)
    ) {
      return NextResponse.json(
        {
          error: 'You already have an active Stat Elite subscription. Use Manage Billing to update your plan.',
          alreadySubscribed: true,
        },
        { status: 409 }
      );
    }

    // Check if this client idempotency key already completed a Checkout Session creation.
    const opDocId = clientKey ? `checkout_${uid}_${clientKey}` : null;
    const opRef = opDocId ? db.collection('stripe_operations').doc(opDocId) : null;
    if (opRef) {
      const existingOp = await opRef.get();
      if (existingOp.exists) {
        const opData = existingOp.data() || {};
        if (opData.url && opData.sessionId) {
          return NextResponse.json({
            url: opData.url,
            sessionId: opData.sessionId,
            reused: true,
          });
        }
      }
    }

    // Ensure a durable Stripe Customer record tied to this Firebase UID.
    let customerId: string | undefined = userData.stripeCustomerId;
    if (!customerId) {
      const customer = await stripe.customers.create(
        {
          email: email || userData.email || undefined,
          name: userData.displayName || undefined,
          metadata: { firebaseUid: uid },
        },
        { idempotencyKey: `statloq_customer_${uid}` }
      );
      customerId = customer.id;
      await userRef.set(
        {
          stripeCustomerId: customerId,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    const successUrl = `${baseUrl}/settings?billing=success&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${baseUrl}/settings?billing=canceled`;

    const managedPaymentsEnabled =
      (process.env.STRIPE_MANAGED_PAYMENTS_ENABLED ?? 'true').toLowerCase() !== 'false';

    const sessionParams = {
      mode: 'subscription' as const,
      ui_mode: 'hosted_page' as const,
      customer: customerId,
      client_reference_id: uid,
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      ...(managedPaymentsEnabled ? { managed_payments: { enabled: true } } : {}),
      metadata: { firebaseUid: uid },
      subscription_data: {
        metadata: { firebaseUid: uid },
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    };

    if (opRef) {
      await opRef.set(
        {
          uid,
          type: 'checkout_session',
          customerId,
          priceId,
          status: 'creating',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    const session = await stripe.checkout.sessions.create(
      sessionParams,
      clientKey ? { idempotencyKey: `statloq_checkout_${uid}_${clientKey}` } : undefined
    );

    if (!session.url) {
      return NextResponse.json(
        { error: 'Stripe did not return a hosted Checkout URL.' },
        { status: 502 }
      );
    }

    if (opRef) {
      await opRef.set(
        {
          sessionId: session.id,
          url: session.url,
          status: 'created',
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    return NextResponse.json({
      url: session.url,
      sessionId: session.id,
    });
  } catch (err: any) {
    console.error('[stripe/checkout] Error creating checkout session:', err?.message || err);
    return NextResponse.json(
      { error: err?.message || 'Unable to start Stripe Checkout.' },
      { status: 500 }
    );
  }
}
