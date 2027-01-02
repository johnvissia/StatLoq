'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Crown, X, CreditCard, Gift, Loader2, ExternalLink } from 'lucide-react';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';

interface ProUpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function ProUpgradeModal({ isOpen, onClose }: ProUpgradeModalProps) {
  const { user } = useUser();
  const { toast } = useToast();

  const [paymentMethod, setPaymentMethod] = useState<'card' | 'code'>('card');
  const [promoCode, setPromoCode] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const checkoutKeyRef = useRef<string | null>(null);

  if (!isOpen) return null;

  const handleStripeCheckout = async () => {
    if (!user) {
      toast({ title: 'Sign In Required', description: 'Please sign in before upgrading.', variant: 'destructive' });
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
      console.error('Stripe checkout error:', error);
      toast({
        title: 'Checkout Unavailable',
        description: error.message || 'Unable to start checkout. Please try again.',
        variant: 'destructive',
      });
      setIsProcessing(false);
    }
  };

  const handlePromoUpgrade = async () => {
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
      toast({
        title: 'Upgrade Failed',
        description: error.message || 'An error occurred during upgrade.',
        variant: 'destructive',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUpgrade = () => {
    if (paymentMethod === 'card') {
      void handleStripeCheckout();
    } else {
      void handlePromoUpgrade();
    }
  };

  return (
    <DialogPrimitive.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isProcessing) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-slate-950/80 backdrop-blur-sm pointer-events-auto data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed left-[50%] top-[50%] z-[101] w-[calc(100%-2rem)] max-w-md translate-x-[-50%] translate-y-[-50%] bg-[#1a1c23] border border-slate-800 rounded-2xl shadow-2xl overflow-hidden pointer-events-auto focus:outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
        >
          <DialogPrimitive.Close
            aria-label="Close"
            disabled={isProcessing}
            className="absolute top-4 right-4 z-10 flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/50 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </DialogPrimitive.Close>

          {/* Header */}
          <div className="bg-gradient-to-br from-emerald-900/30 to-slate-900 p-6 text-center border-b border-slate-800/50">
            <div className="w-16 h-16 bg-emerald-500/20 rounded-full flex items-center justify-center mx-auto mb-4 border border-emerald-500/30 shadow-[0_0_15px_rgba(16,185,129,0.2)]">
              <Crown className="w-8 h-8 text-emerald-400" />
            </div>
            <DialogPrimitive.Title className="text-2xl font-black text-white mb-1">
              Stat Elite
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-slate-400 text-sm">
              Unlock predictive models and edge data
            </DialogPrimitive.Description>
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
                <p className="text-xs text-slate-400 text-center leading-relaxed">
                  You&apos;ll be redirected to Stripe&apos;s secure checkout to enter your payment details and any Stripe promo code. Manage or cancel anytime from Settings.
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
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
