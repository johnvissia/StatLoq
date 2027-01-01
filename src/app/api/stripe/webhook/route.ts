import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import {
  extractStripeId,
  extractSubscriptionIdFromInvoice,
  getStripe,
  syncSubscriptionInTransaction,
} from '@/lib/stripe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!process.env.STRIPE_SECRET_KEY || !webhookSecret) {
    return NextResponse.json(
      { error: 'Stripe webhook is not configured.' },
      { status: 503 }
    );
  }

  const signature = request.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json({ error: 'Missing stripe-signature header.' }, { status: 400 });
  }

  const rawBody = await request.text();
  const stripe = getStripe();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err: any) {
    console.error('[stripe/webhook] Signature verification failed:', err?.message || err);
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode !== 'subscription') {
          return NextResponse.json({ received: true, ignored: 'non_subscription_mode' });
        }

        const subscriptionId = extractStripeId(session.subscription);
        if (!subscriptionId) {
          return NextResponse.json(
            { error: 'Checkout session missing subscription ID.' },
            { status: 500 }
          );
        }

        // Always fetch the current owning Subscription object from Stripe instead of trusting the event payload.
        const freshSub = await stripe.subscriptions.retrieve(subscriptionId);
        const fallbackUid = session.client_reference_id || session.metadata?.firebaseUid || null;

        const result = await syncSubscriptionInTransaction({
          subscription: freshSub,
          eventId: event.id,
          eventType: event.type,
          fallbackUid,
        });

        if (result.retryable) {
          return NextResponse.json({ error: result.reason }, { status: 500 });
        }
        if (!result.applied && !result.skipped) {
          return NextResponse.json({ error: result.reason }, { status: 400 });
        }

        return NextResponse.json({ received: true, ...result });
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const eventSub = event.data.object as Stripe.Subscription;
        const freshSub = await stripe.subscriptions.retrieve(eventSub.id);

        const result = await syncSubscriptionInTransaction({
          subscription: freshSub,
          eventId: event.id,
          eventType: event.type,
        });

        if (result.retryable) {
          return NextResponse.json({ error: result.reason }, { status: 500 });
        }
        if (!result.applied && !result.skipped) {
          return NextResponse.json({ error: result.reason }, { status: 400 });
        }

        return NextResponse.json({ received: true, ...result });
      }

      case 'invoice.paid':
      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const subscriptionId = extractSubscriptionIdFromInvoice(invoice);
        if (!subscriptionId) {
          return NextResponse.json({ received: true, ignored: 'non_subscription_invoice' });
        }

        const freshSub = await stripe.subscriptions.retrieve(subscriptionId);
        const lastInvoiceStatus = event.type === 'invoice.paid' ? 'paid' : 'payment_failed';

        const result = await syncSubscriptionInTransaction({
          subscription: freshSub,
          eventId: event.id,
          eventType: event.type,
          lastInvoiceStatus,
        });

        if (result.retryable) {
          return NextResponse.json({ error: result.reason }, { status: 500 });
        }
        if (!result.applied && !result.skipped) {
          return NextResponse.json({ error: result.reason }, { status: 400 });
        }

        return NextResponse.json({ received: true, ...result });
      }

      default:
        return NextResponse.json({ received: true, ignored: event.type });
    }
  } catch (err: any) {
    console.error(`[stripe/webhook] Error handling ${event.type}:`, err?.message || err);
    return NextResponse.json({ error: 'Webhook handler error.' }, { status: 500 });
  }
}
