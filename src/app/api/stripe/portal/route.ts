import { NextRequest, NextResponse } from 'next/server';
import { auth, db } from '@/lib/firebase';
import { getAppBaseUrl, getStripe } from '@/lib/stripe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json(
      { error: 'Stripe is not configured yet. Add STRIPE_SECRET_KEY to your environment.' },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized: Please sign in first.' }, { status: 401 });
  }

  let uid: string;
  try {
    const decoded = await auth.verifyIdToken(authHeader.slice(7).trim());
    uid = decoded.uid;
  } catch {
    return NextResponse.json({ error: 'Unauthorized: Invalid session token.' }, { status: 401 });
  }

  try {
    const userSnap = await db.collection('users').doc(uid).get();
    const customerId = userSnap.exists ? userSnap.data()?.stripeCustomerId : null;

    if (!customerId || typeof customerId !== 'string') {
      return NextResponse.json(
        { error: 'No Stripe billing profile found for this account.' },
        { status: 400 }
      );
    }

    const stripe = getStripe();
    const returnUrl = `${getAppBaseUrl(request)}/settings`;
    const configuration = process.env.STRIPE_PORTAL_CONFIG_ID?.trim() || undefined;

    const portalSession = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl,
      ...(configuration ? { configuration } : {}),
    });

    return NextResponse.json({ url: portalSession.url });
  } catch (err: any) {
    console.error('[stripe/portal] Error creating portal session:', err?.message || err);
    return NextResponse.json(
      { error: err?.message || 'Unable to open billing portal.' },
      { status: 500 }
    );
  }
}
