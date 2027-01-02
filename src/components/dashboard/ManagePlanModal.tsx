'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  Crown,
  X,
  CreditCard,
  Gift,
  Loader2,
  AlertTriangle,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import type { UserProfile } from '@/lib/types';

interface ManagePlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  isPro: boolean;
  membershipTier: string;
  userProfile?: UserProfile | null;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

function formatPeriodEnd(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function ManagePlanModal({
  isOpen,
  onClose,
  isPro,
  membershipTier,
  userProfile,
}: ManagePlanModalProps) {
  const { user } = useUser();
  const { toast } = useToast();
  const displayTier = membershipTier === 'Sharp Elite' ? 'Sharp Elite' : 'Stat Elite';

  const [paymentMethod, setPaymentMethod] = useState<'card' | 'code'>('card');
  const [promoCode, setPromoCode] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const checkoutKeyRef = useRef<string | null>(null);

  if (!isOpen) return null;

  const hasStripeBilling = Boolean(userProfile?.stripeCustomerId);
  const isStripeSubscriber = hasStripeBilling && userProfile?.proSource === 'stripe';
  const periodEndLabel = formatPeriodEnd(userProfile?.currentPeriodEnd);
  const trialEndLabel = formatPeriodEnd(userProfile?.trialEnd);
  const subscriptionStatus = userProfile?.subscriptionStatus;
  const isTrialing = subscriptionStatus === 'trialing';
  const isCancelingAtPeriodEnd = Boolean(userProfile?.cancelAtPeriodEnd);
  const isPastDue = subscriptionStatus === 'past_due' || subscriptionStatus === 'unpaid';

  const handleStripeCheckout = async () => {
    if (!user) {
      toast({ title: 'Error', description: 'You must be logged in to upgrade.', variant: 'destructive' });
      return;
    }

    setIsProcessing(true);
    if (!checkoutKeyRef.current) {
      checkoutKeyRef.current = createIdempotencyKey();
    }

    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ idempotencyKey: checkoutKeyRef.current }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start Stripe Checkout.');
      }

      window.location.assign(data.url);
    } catch (error: any) {
      console.error('Checkout error:', error);
      toast({
        title: 'Checkout Unavailable',
        description: error.message || 'Unable to start checkout.',
        variant: 'destructive',
      });
      setIsProcessing(false);
    }
  };

  const handleOpenBillingPortal = async () => {
    if (!user) {
      toast({ title: 'Error', description: 'You must be logged in to manage billing.', variant: 'destructive' });
      return;
    }

    setIsProcessing(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/stripe/portal', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Unable to open Stripe Billing Portal.');
      }

      window.location.assign(data.url);
    } catch (error: any) {
      console.error('Billing portal error:', error);
      toast({
        title: 'Billing Portal Error',
        description: error.message || 'Could not open billing portal.',
        variant: 'destructive',
      });
      setIsProcessing(false);
    }
  };

  const handleUpgrade = async () => {
    if (paymentMethod === 'card') {
      await handleStripeCheckout();
      return;
    }

    if (!user) {
      toast({ title: 'Error', description: 'You must be logged in to upgrade.', variant: 'destructive' });
      return;
    }

    if (!promoCode.trim()) {
      toast({ title: 'Missing Code', description: 'Please enter a promo code.', variant: 'destructive' });
      return;
    }

    setIsProcessing(true);

    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/redeem-promo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'upgrade',
          paymentMethod: 'code',
          promoCode: promoCode.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Upgrade failed.');
      }

      toast({
        title: 'Upgrade Successful!',
        description: data.message || 'Welcome to Stat Elite. All pro features are now unlocked.',
      });
      onClose();
      window.location.reload();
    } catch (error: any) {
      console.error('Upgrade error:', error);
      toast({ title: 'Upgrade Failed', description: error.message || 'An error occurred during upgrade.', variant: 'destructive' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancelMembership = async () => {
    if (!user) {
      toast({ title: 'Error', description: 'You must be logged in to manage your plan.', variant: 'destructive' });
      return;
    }

    setIsProcessing(true);

    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/redeem-promo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'cancel',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.usePortal) {
          await handleOpenBillingPortal();
          return;
        }
        throw new Error(data.error || 'Cancellation failed.');
      }

      toast({
        title: 'Membership Canceled',
        description: 'Your Stat Elite membership has been canceled. You have returned to the Free Tier.',
      });
      setShowCancelConfirm(false);
      onClose();
      window.location.reload();
    } catch (error: any) {
      console.error('Cancellation error:', error);
      toast({ title: 'Operation Failed', description: error.message || 'An error occurred while canceling your membership.', variant: 'destructive' });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-[#1a1c23] border border-slate-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden relative">
        <button
          type="button"
          onClick={onClose}
          disabled={isProcessing}
          className="absolute top-4 right-4 text-slate-400 hover:text-white transition-colors disabled:opacity-50"
        >
          <X className="w-5 h-5" />
        </button>

        {isPro ? (
          showCancelConfirm ? (
            <div className="p-6 space-y-6">
              <div className="text-center space-y-3">
                <div className="w-16 h-16 bg-rose-500/10 rounded-full flex items-center justify-center mx-auto border border-rose-500/30">
                  <AlertTriangle className="w-8 h-8 text-rose-400" />
                </div>
                <h3 className="text-xl font-black text-white">Cancel Membership?</h3>
                <p className="text-slate-400 text-sm leading-relaxed">
                  Are you sure you want to cancel your <span className="text-emerald-400 font-bold">{displayTier}</span> membership? You will instantly lose access to:
                </p>
                <ul className="text-left text-xs text-slate-400 space-y-1 max-w-xs mx-auto list-disc pl-5">
                  <li>Proprietary predictive models (NBA, NFL, EPL, UCL, MLB, NCAAM)</li>
                  <li>Point edge calculations and statistical projections</li>
                  <li>Player prop EV tracker and coaching insights</li>
                </ul>
              </div>

              <div className="flex gap-4">
                <button
                  type="button"
                  onClick={() => setShowCancelConfirm(false)}
                  disabled={isProcessing}
                  className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-3 px-4 rounded-xl transition-all"
                >
                  Keep Membership
                </button>
                <button
                  type="button"
                  onClick={handleCancelMembership}
                  disabled={isProcessing}
                  className="flex-1 bg-rose-600 hover:bg-rose-500 text-white font-black py-3 px-4 rounded-xl transition-all shadow-[0_0_15px_rgba(239,68,68,0.2)] flex items-center justify-center gap-2"
                >
                  {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Cancel'}
                </button>
              </div>
            </div>
          ) : (
            <div>
              {/* Header */}
              <div className="bg-gradient-to-br from-emerald-900/30 to-slate-900 p-6 text-center border-b border-slate-800/50">
                <div className="w-16 h-16 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto mb-4 border border-emerald-500/30 shadow-[0_0_15px_rgba(16,185,129,0.2)]">
                  <Crown className="w-8 h-8 text-emerald-400" />
                </div>
                <h2 className="text-2xl font-black text-white mb-1">{displayTier}</h2>
                <p className="text-slate-400 text-sm">
                  {isPastDue
                    ? 'Payment needs attention'
                    : isCancelingAtPeriodEnd && periodEndLabel
                      ? `Access ends on ${periodEndLabel}`
                      : isTrialing && (trialEndLabel || periodEndLabel)
                        ? `Free trial ends ${trialEndLabel || periodEndLabel}`
                        : 'Your membership is active'}
                </p>
              </div>

              {/* Status Info */}
              <div className="p-6 space-y-6">
                <div className="space-y-4">
                  <div className="flex justify-between items-center bg-emerald-500/5 p-4 rounded-xl border border-emerald-500/20">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="w-5 h-5 text-emerald-400" />
                      <div className="text-left">
                        <p className="text-sm font-black text-white">{displayTier} Access</p>
                        <p className="text-[10px] text-slate-400 font-medium">
                          {isStripeSubscriber
                            ? isTrialing && (trialEndLabel || periodEndLabel)
                              ? isCancelingAtPeriodEnd
                                ? `Trial ends ${trialEndLabel || periodEndLabel}`
                                : `7-day trial · $11.99/mo on ${trialEndLabel || periodEndLabel}`
                              : periodEndLabel
                                ? isCancelingAtPeriodEnd
                                  ? `Cancels ${periodEndLabel}`
                                  : `Renews ${periodEndLabel} · $11.99/mo`
                                : 'Stripe Billing · $11.99/mo'
                            : 'Promo access enabled'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider border ${
                        isPastDue
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          : isCancelingAtPeriodEnd
                            ? 'bg-slate-800 text-slate-300 border-slate-700'
                            : isTrialing
                              ? 'bg-teal-500/15 text-teal-300 border-teal-500/30'
                              : 'bg-[#1d3b2b] text-emerald-400 border-emerald-900/30'
                      }`}
                    >
                      {isPastDue ? 'Past Due' : isCancelingAtPeriodEnd ? 'Canceling' : isTrialing ? 'Free Trial' : 'Active'}
                    </span>
                  </div>
                </div>

                {isStripeSubscriber ? (
                  <button
                    type="button"
                    onClick={handleOpenBillingPortal}
                    disabled={isProcessing}
                    className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black py-3.5 px-4 rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isProcessing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Opening Stripe Portal...
                      </>
                    ) : (
                      <>
                        Manage Billing &amp; Cancel
                        <ExternalLink className="w-4 h-4" />
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowCancelConfirm(true)}
                    className="w-full bg-slate-900 hover:bg-rose-950/40 text-slate-400 hover:text-rose-400 border border-slate-800 hover:border-rose-900/50 font-bold py-3.5 px-4 rounded-xl transition-all flex items-center justify-center gap-2"
                  >
                    Cancel Promo Membership
                  </button>
                )}
              </div>
            </div>
          )
        ) : (
          <div>
            {/* Header */}
            <div className="bg-gradient-to-br from-slate-900 to-slate-950 p-6 text-center border-b border-slate-800/50">
              <div className="w-16 h-16 bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-4 border border-slate-700">
                <Crown className="w-8 h-8 text-slate-500" />
              </div>
              <h2 className="text-2xl font-black text-white mb-1">Upgrade to Pro</h2>
              <p className="text-slate-400 text-sm">Choose a payment method to unlock Stat Elite</p>
            </div>

            {/* Content */}
            <div className="p-6 space-y-6">
              <div className="flex bg-slate-900 rounded-lg p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('card')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-bold rounded-md transition-all ${paymentMethod === 'card' ? 'bg-emerald-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'}`}
                >
                  <CreditCard className="w-4 h-4" /> Card / Stripe
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('code')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-bold rounded-md transition-all ${paymentMethod === 'code' ? 'bg-emerald-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'}`}
                >
                  <Gift className="w-4 h-4" /> Promo Code
                </button>
              </div>

              {paymentMethod === 'card' ? (
                <div className="space-y-4">
                  <div className="flex justify-between items-center bg-slate-900/50 p-4 rounded-xl border border-emerald-500/25">
                    <div>
                      <span className="text-white font-bold block">Monthly Membership</span>
                      <span className="text-xs text-slate-400">
                        Billed monthly · Cancel anytime
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-xl font-black text-white">$11.99</span>
                      <span className="text-xs text-slate-400 block">/mo</span>
                    </div>
                  </div>
                  {isPastDue && hasStripeBilling && (
                    <button
                      type="button"
                      onClick={handleOpenBillingPortal}
                      disabled={isProcessing}
                      className="w-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-bold py-2.5 px-4 rounded-xl text-xs transition-all"
                    >
                      Update Payment Method for Past-Due Subscription
                    </button>
                  )}
                  <p className="text-xs text-slate-400 text-center leading-relaxed">
                    Checkout is securely hosted by Stripe. You can update payment methods, view invoices, or cancel anytime.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="bg-slate-900/50 p-4 rounded-lg border border-slate-800 text-center">
                    <p className="text-slate-400 text-sm mb-3">Enter your Stat Elite activation code below.</p>
                    <input
                      type="text"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value)}
                      placeholder="ENTER PROMO CODE"
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-4 py-3 text-white font-mono text-center uppercase focus:outline-none focus:border-emerald-500 transition-colors"
                    />
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleUpgrade}
                disabled={isProcessing}
                className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black py-4 px-4 rounded-xl transition-all shadow-[0_0_20px_rgba(16,185,129,0.3)] flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    {paymentMethod === 'card' ? 'Redirecting to Stripe...' : 'Processing...'}
                  </>
                ) : paymentMethod === 'card' ? (
                  <>
                    Subscribe · $11.99/mo
                    <ExternalLink className="w-4 h-4" />
                  </>
                ) : (
                  'Apply Code & Upgrade'
                )}
              </button>

              <p className="text-[11px] text-slate-400 text-center leading-relaxed -mt-2">
                By subscribing or redeeming a code, you agree to our{' '}
                <Link href="/terms" target="_blank" className="text-emerald-400 underline hover:text-emerald-300">
                  Terms of Service
                </Link>
                . Paid plans auto-renew monthly until canceled.{' '}
                <strong className="text-slate-200">No picks or outcomes are guaranteed.</strong>
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
