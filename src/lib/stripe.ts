import Stripe from 'stripe';
import type { NextRequest } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '@/lib/firebase';
import { clearServerProCache } from '@/lib/server-pro';

let cachedStripe: Stripe | null = null;
let cachedKey: string | null = null;

export const PRO_PRICE_CENTS = 1199;
export const PRO_PLAN_DISPLAY_NAME = 'Stat Elite';

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID);
}

export function getStripe(): Stripe {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new Error('STRIPE_SECRET_KEY is not configured.');
  }
  if (!cachedStripe || cachedKey !== secretKey) {
    cachedStripe = new Stripe(secretKey, {
      appInfo: {
        name: 'StatLoq',
        url: 'https://statloq.com',
      },
    });
    cachedKey = secretKey;
  }
  return cachedStripe;
}

const ALLOWED_REDIRECT_HOSTS = new Set([
  'statloq.com',
  'www.statloq.com',
  'localhost',
  '127.0.0.1',
]);

/**
 * Resolve a safe redirect origin for Stripe Checkout / Billing Portal return URLs.
 * Prefers NEXT_PUBLIC_APP_URL; otherwise validates the request host against an allowlist
 * (or Vercel preview URLs) to prevent open redirects.
 */
export function getAppBaseUrl(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  try {
    const reqUrl = new URL(request.url);
    const hostname = reqUrl.hostname.toLowerCase();
    if (ALLOWED_REDIRECT_HOSTS.has(hostname) || hostname.endsWith('.vercel.app')) {
      return reqUrl.origin;
    }
  } catch {
    // Fall through to production default
  }

  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost) {
    return `https://${prodHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }

  return 'https://statloq.com';
}

export function hasActiveSubscriptionStatus(status?: string | null): boolean {
  return status === 'active' || status === 'trialing';
}

export function isTerminalSubscriptionStatus(status?: string | null): boolean {
  return status === 'canceled' || status === 'incomplete_expired';
}

export function extractStripeId(
  value: string | { id: string } | null | undefined
): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && typeof value.id === 'string') return value.id;
  return null;
}

export function extractSubscriptionPeriodEnd(subscription: Stripe.Subscription): string | null {
  const itemEnd = subscription.items?.data?.[0]?.current_period_end;
  const legacyEnd = (subscription as unknown as { current_period_end?: number }).current_period_end;
  const epochSeconds = typeof itemEnd === 'number' ? itemEnd : typeof legacyEnd === 'number' ? legacyEnd : null;
  if (!epochSeconds || !Number.isFinite(epochSeconds)) return null;
  return new Date(epochSeconds * 1000).toISOString();
}

export function extractSubscriptionIdFromInvoice(invoice: Stripe.Invoice): string | null {
  const fromParent = extractStripeId(invoice.parent?.subscription_details?.subscription);
  if (fromParent) return fromParent;
  const legacy = (invoice as unknown as { subscription?: string | { id: string } | null }).subscription;
  return extractStripeId(legacy);
}

/**
 * Determine whether an incoming fresh Stripe subscription state should overwrite
 * the currently stored subscription record for a user.
 *
 * Rules:
 * - Same subscription ID: always apply the freshly retrieved Stripe state
 *   (so renewals, payment recoveries after failure, cancellations, etc. always converge).
 * - Different subscription ID: allow attaching only if no subscription is stored yet
 *   or if the stored subscription is already terminal (canceled / incomplete_expired).
 *   Reject non-matching active subscriptions so mismatched objects cannot overwrite state.
 */
export function canApplySubscriptionToUser(
  existingSubId: string | undefined | null,
  existingStatus: string | undefined | null,
  incomingSubId: string
): boolean {
  if (!existingSubId || existingSubId === incomingSubId) {
    return true;
  }
  return isTerminalSubscriptionStatus(existingStatus);
}

export interface SyncSubscriptionOptions {
  subscription: Stripe.Subscription;
  eventId?: string;
  eventType?: string;
  lastInvoiceStatus?: string | null;
  expectedAmountCents?: number;
  fallbackUid?: string | null;
}

export interface SyncSubscriptionResult {
  applied: boolean;
  skipped?: boolean;
  reason?: string;
  uid?: string;
  isPro?: boolean;
  status?: string;
  retryable?: boolean;
}

/**
 * Atomically apply a freshly retrieved Stripe.Subscription to Firestore `users/{uid}`
 * and record `stripe_events/{eventId}` as processed in the same transaction.
 */
export async function syncSubscriptionInTransaction(
  options: SyncSubscriptionOptions
): Promise<SyncSubscriptionResult> {
  const {
    subscription,
    eventId,
    eventType,
    lastInvoiceStatus,
    expectedAmountCents,
    fallbackUid,
  } = options;

  const customerId = extractStripeId(subscription.customer);
  if (!customerId) {
    return { applied: false, reason: 'Subscription is missing customer ID.' };
  }

  // Validate expected price amount when provided (e.g., checkout.session.completed)
  if (typeof expectedAmountCents === 'number') {
    const unitAmount = subscription.items?.data?.[0]?.price?.unit_amount;
    if (typeof unitAmount === 'number' && unitAmount !== expectedAmountCents) {
      return {
        applied: false,
        reason: `Price amount mismatch (expected ${expectedAmountCents}, got ${unitAmount}).`,
      };
    }
  }

  // Resolve user UID from metadata or customer lookup — never trust arbitrary client params.
  let resolvedUid =
    subscription.metadata?.firebaseUid ||
    fallbackUid ||
    null;

  if (!resolvedUid) {
    const snap = await db
      .collection('users')
      .where('stripeCustomerId', '==', customerId)
      .limit(1)
      .get();
    if (!snap.empty) {
      resolvedUid = snap.docs[0].id;
    }
  }

  if (!resolvedUid) {
    // Returning retryable allows Stripe to retry if the webhook arrived before our save completed.
    return {
      applied: false,
      retryable: true,
      reason: `User document not yet linked for Stripe customer ${customerId}.`,
    };
  }

  const userRef = db.collection('users').doc(resolvedUid);
  const eventRef = eventId ? db.collection('stripe_events').doc(eventId) : null;

  const txResult = await db.runTransaction(async tx => {
    if (eventRef) {
      const eventSnap = await tx.get(eventRef);
      if (eventSnap.exists) {
        return {
          applied: false,
          skipped: true,
          reason: 'Duplicate event already processed.',
          uid: resolvedUid!,
        } satisfies SyncSubscriptionResult;
      }
    }

    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) {
      // User document may not be written yet — tell Stripe to retry.
      return {
        applied: false,
        retryable: true,
        reason: `User document ${resolvedUid} does not exist yet.`,
      } satisfies SyncSubscriptionResult;
    }

    const userData = userSnap.data() || {};

    // Reject if a different Stripe customer ID is already bound to this user.
    if (userData.stripeCustomerId && userData.stripeCustomerId !== customerId) {
      return {
        applied: false,
        reason: `Stripe customer mismatch for user ${resolvedUid}.`,
      } satisfies SyncSubscriptionResult;
    }

    // Compare-and-set guard for subscription identity.
    if (
      !canApplySubscriptionToUser(
        userData.stripeSubscriptionId,
        userData.subscriptionStatus,
        subscription.id
      )
    ) {
      if (eventRef) {
        tx.set(eventRef, {
          eventType: eventType || 'unknown',
          subscriptionId: subscription.id,
          customerId,
          uid: resolvedUid,
          ignoredReason: 'active_subscription_mismatch',
          processedAt: FieldValue.serverTimestamp(),
        });
      }
      return {
        applied: false,
        skipped: true,
        reason: `User ${resolvedUid} already has a different active subscription.`,
        uid: resolvedUid!,
      } satisfies SyncSubscriptionResult;
    }

    const subStatus = subscription.status;
    const isActive = hasActiveSubscriptionStatus(subStatus);
    const periodEndIso = extractSubscriptionPeriodEnd(subscription);
    const priceId = subscription.items?.data?.[0]?.price?.id || null;
    const trialEndIso =
      typeof subscription.trial_end === 'number' && Number.isFinite(subscription.trial_end)
        ? new Date(subscription.trial_end * 1000).toISOString()
        : null;

    const updatePayload: Record<string, unknown> = {
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscription.id,
      stripePriceId: priceId,
      subscriptionStatus: subStatus,
      currentPeriodEnd: periodEndIso,
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      proSource: 'stripe',
      isPro: isActive,
      membershipTier: isActive ? PRO_PLAN_DISPLAY_NAME : 'Free Tier',
      trialEnd: trialEndIso,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (lastInvoiceStatus !== undefined) {
      updatePayload.lastInvoiceStatus = lastInvoiceStatus;
    }

    tx.set(userRef, updatePayload, { merge: true });

    if (eventRef) {
      tx.set(eventRef, {
        eventType: eventType || 'unknown',
        subscriptionId: subscription.id,
        customerId,
        uid: resolvedUid,
        status: subStatus,
        processedAt: FieldValue.serverTimestamp(),
      });
    }

    return {
      applied: true,
      uid: resolvedUid!,
      isPro: isActive,
      status: subStatus,
    } satisfies SyncSubscriptionResult;
  });

  if (txResult.applied && txResult.uid) {
    clearServerProCache(txResult.uid);
  }

  return txResult;
}
