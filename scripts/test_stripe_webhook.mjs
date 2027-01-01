import test from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';

const stripe = new Stripe('sk_test_fake_key_for_unit_tests');
const WEBHOOK_SECRET = 'whsec_test_secret_1234567890';

// Mirrors pure helper logic from src/lib/stripe.ts
function hasActiveSubscriptionStatus(status) {
  return status === 'active' || status === 'trialing';
}
function isTerminalSubscriptionStatus(status) {
  return status === 'canceled' || status === 'incomplete_expired';
}
function canApplySubscriptionToUser(existingSubId, existingStatus, incomingSubId) {
  if (!existingSubId || existingSubId === incomingSubId) return true;
  return isTerminalSubscriptionStatus(existingStatus);
}

// In-memory transactional store simulating Firestore users + stripe_events
function createFakeStore(initialUsers = {}) {
  const users = new Map(Object.entries(initialUsers).map(([k, v]) => [k, { ...v }]));
  const events = new Map();

  async function applySubscription({ subscription, eventId, lastInvoiceStatus, expectedAmountCents }) {
    const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id;
    if (!customerId) return { applied: false, reason: 'missing_customer' };

    if (typeof expectedAmountCents === 'number') {
      const unitAmount = subscription.items?.data?.[0]?.price?.unit_amount;
      if (typeof unitAmount === 'number' && unitAmount !== expectedAmountCents) {
        return { applied: false, reason: 'amount_mismatch' };
      }
    }

    const uid =
      subscription.metadata?.firebaseUid ||
      [...users.entries()].find(([, u]) => u.stripeCustomerId === customerId)?.[0] ||
      null;

    if (!uid) return { applied: false, retryable: true, reason: 'user_not_linked' };
    if (eventId && events.has(eventId)) {
      return { applied: false, skipped: true, reason: 'duplicate_event', uid };
    }
    const user = users.get(uid);
    if (!user) return { applied: false, retryable: true, reason: 'user_missing' };
    if (user.stripeCustomerId && user.stripeCustomerId !== customerId) {
      return { applied: false, reason: 'customer_mismatch' };
    }
    if (!canApplySubscriptionToUser(user.stripeSubscriptionId, user.subscriptionStatus, subscription.id)) {
      if (eventId) events.set(eventId, { ignoredReason: 'active_subscription_mismatch' });
      return { applied: false, skipped: true, reason: 'active_subscription_mismatch', uid };
    }

    const isActive = hasActiveSubscriptionStatus(subscription.status);
    const next = {
      ...user,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscription.id,
      subscriptionStatus: subscription.status,
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      proSource: 'stripe',
      isPro: isActive,
      membershipTier: isActive ? 'Stat Elite' : 'Free Tier',
      ...(lastInvoiceStatus !== undefined ? { lastInvoiceStatus } : {}),
    };
    users.set(uid, next);
    if (eventId) events.set(eventId, { uid, status: subscription.status });
    return { applied: true, uid, isPro: isActive, status: subscription.status };
  }

  return { users, events, applySubscription };
}

test('webhook signature verification accepts valid signature and rejects tampered payload', () => {
  const payload = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.updated' });
  const header = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: WEBHOOK_SECRET,
  });

  const event = stripe.webhooks.constructEvent(payload, header, WEBHOOK_SECRET);
  assert.equal(event.id, 'evt_1');

  assert.throws(() => {
    stripe.webhooks.constructEvent(payload + ' ', header, WEBHOOK_SECRET);
  });
  assert.throws(() => {
    stripe.webhooks.constructEvent(payload, header, 'whsec_wrong_secret');
  });
});

test('duplicate webhook events are skipped idempotently', async () => {
  const store = createFakeStore({
    u1: { uid: 'u1', isPro: false, membershipTier: 'Free Tier' },
  });
  const sub = {
    id: 'sub_1',
    customer: 'cus_1',
    status: 'active',
    cancel_at_period_end: false,
    metadata: { firebaseUid: 'u1' },
    items: { data: [{ price: { id: 'price_1', unit_amount: 1199 } }] },
  };

  const first = await store.applySubscription({ subscription: sub, eventId: 'evt_dup', expectedAmountCents: 1199 });
  assert.equal(first.applied, true);
  assert.equal(store.users.get('u1').isPro, true);

  const second = await store.applySubscription({ subscription: sub, eventId: 'evt_dup', expectedAmountCents: 1199 });
  assert.equal(second.applied, false);
  assert.equal(second.skipped, true);
});

test('webhook arriving before user document exists returns retryable', async () => {
  const store = createFakeStore({});
  const res = await store.applySubscription({
    subscription: {
      id: 'sub_early',
      customer: 'cus_early',
      status: 'active',
      metadata: { firebaseUid: 'u_pending' },
    },
    eventId: 'evt_early',
  });
  assert.equal(res.applied, false);
  assert.equal(res.retryable, true);
  assert.equal(store.events.has('evt_early'), false);
});

test('customer mismatch and unrelated active subscription are rejected safely', async () => {
  const store = createFakeStore({
    u1: {
      uid: 'u1',
      stripeCustomerId: 'cus_real',
      stripeSubscriptionId: 'sub_real',
      subscriptionStatus: 'active',
      isPro: true,
    },
  });

  const wrongCust = await store.applySubscription({
    subscription: { id: 'sub_other', customer: 'cus_evil', status: 'canceled', metadata: { firebaseUid: 'u1' } },
    eventId: 'evt_evil',
  });
  assert.equal(wrongCust.applied, false);
  assert.equal(store.users.get('u1').isPro, true);

  const otherSub = await store.applySubscription({
    subscription: { id: 'sub_other2', customer: 'cus_real', status: 'canceled', metadata: { firebaseUid: 'u1' } },
    eventId: 'evt_other2',
  });
  assert.equal(otherSub.applied, false);
  assert.equal(otherSub.skipped, true);
  assert.equal(store.users.get('u1').stripeSubscriptionId, 'sub_real');
});

test('payment failure then recovery converges and canceled sub allows resubscribe', async () => {
  const store = createFakeStore({
    u1: { uid: 'u1', stripeCustomerId: 'cus_1', stripeSubscriptionId: 'sub_1', subscriptionStatus: 'active', isPro: true },
  });

  await store.applySubscription({
    subscription: { id: 'sub_1', customer: 'cus_1', status: 'past_due', metadata: { firebaseUid: 'u1' } },
    eventId: 'evt_fail',
    lastInvoiceStatus: 'payment_failed',
  });
  assert.equal(store.users.get('u1').isPro, false);
  assert.equal(store.users.get('u1').lastInvoiceStatus, 'payment_failed');

  await store.applySubscription({
    subscription: { id: 'sub_1', customer: 'cus_1', status: 'active', metadata: { firebaseUid: 'u1' } },
    eventId: 'evt_recover',
    lastInvoiceStatus: 'paid',
  });
  assert.equal(store.users.get('u1').isPro, true);
  assert.equal(store.users.get('u1').lastInvoiceStatus, 'paid');

  await store.applySubscription({
    subscription: { id: 'sub_1', customer: 'cus_1', status: 'canceled', metadata: { firebaseUid: 'u1' } },
    eventId: 'evt_cancel',
  });
  assert.equal(store.users.get('u1').isPro, false);

  const resub = await store.applySubscription({
    subscription: { id: 'sub_2', customer: 'cus_1', status: 'active', metadata: { firebaseUid: 'u1' } },
    eventId: 'evt_resub',
  });
  assert.equal(resub.applied, true);
  assert.equal(store.users.get('u1').stripeSubscriptionId, 'sub_2');
  assert.equal(store.users.get('u1').isPro, true);
});
