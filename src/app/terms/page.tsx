import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, Shield } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Terms of Service | StatLoq',
  description: 'Terms of Service, paid subscription terms, and no-guarantee disclaimers for StatLoq.',
};

export default function TermsPage() {
  return (
    <div className="max-w-4xl mx-auto py-10 px-6 space-y-8 text-slate-300">
      <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-brand-400 hover:text-brand-300 transition-colors">
        <ArrowLeft className="h-4 w-4" />
        Back to Dashboard
      </Link>

      <div className="space-y-2 border-b border-slate-800 pb-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-brand-500/10 text-brand-400">
            <Shield className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-3xl font-extrabold text-white tracking-tight">Terms of Service</h1>
            <p className="text-sm text-slate-400">Last Updated: January 2027 · Effective Date: November 2026</p>
          </div>
        </div>
      </div>

      {/* Prominent Summary Callout */}
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 space-y-2.5">
        <div className="flex items-center gap-2.5 text-amber-300 font-bold text-sm uppercase tracking-wide">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>Important Notice: Paid Service &amp; No Guaranteed Picks</span>
        </div>
        <p className="text-sm text-amber-100/95 leading-relaxed">
          StatLoq offers an optional <strong>paid subscription service (Stat Elite)</strong> that unlocks advanced analytics, predictive models, projections, and tools. By using StatLoq or subscribing to any paid plan, you explicitly acknowledge and agree that <strong>NO picks, predictions, projections, win probabilities, edge ratings, or insights provided on StatLoq are guaranteed</strong>. Sports outcomes are unpredictable, past performance never guarantees future results, and subscribing pays strictly for software and analytics access—never for guaranteed wins or profits.
        </p>
      </div>

      <div className="space-y-6 text-sm leading-relaxed">
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">1. Acceptance of Terms</h2>
          <p>
            By creating an account, browsing, purchasing a subscription, or using StatLoq (&quot;Service&quot;, &quot;we&quot;, &quot;us&quot;), you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not subscribe and discontinue using the platform immediately.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">2. Analytics, Simulation &amp; Educational Purpose Only (No Real Money Gambling)</h2>
          <p>
            StatLoq is a paid-and-free sports analytics, statistical modeling, and betting simulation platform designed exclusively for educational, research, strategy testing, and entertainment purposes.
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-slate-400">
            <li>StatLoq is <strong>not</strong> a licensed sportsbook, casino, or gambling operator.</li>
            <li>We do not accept, broker, or process real money wagers or gambling deposits.</li>
            <li>Any subscription fees paid to StatLoq are strictly for access to software, statistical models, and analytical tools—they are <strong>not</strong> wagers, stakes, or deposits.</li>
            <li>All balances, coins, tokens, and rewards within free play are purely virtual simulation markers.</li>
            <li>Virtual coins have <strong>no cash value</strong> and cannot be redeemed, transferred, or exchanged for fiat currency or prizes.</li>
            <li>&quot;Real Money Mode&quot; is strictly an informational personal tracking utility allowing users to log their own third-party sportsbook activity.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">3. Eligibility &amp; Age Restriction</h2>
          <p>
            You must be at least 18 years of age (or the legal age of majority in your jurisdiction) to access, register, or purchase a paid subscription on StatLoq. By using this service, you represent and warrant that you meet this requirement.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">4. User Accounts &amp; Fair Play</h2>
          <p>
            You are responsible for safeguarding your login credentials and for all activity under your account. You agree not to share paid account credentials, redistribute or resell StatLoq model outputs or picks, or attempt to reverse engineer, exploit, scrape, or manipulate server endpoints, database security rules, simulation balances, or prediction models. Unauthorized automated traffic and bot attacks are strictly prohibited.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">5. Paid Subscriptions, Billing, Cancellation &amp; Refunds</h2>
          <p>
            StatLoq offers both a free tier and an optional <strong>paid subscription service (&quot;Stat Elite&quot;)</strong> that provides access to advanced analytical features, predictive models, projections, and prop value tools.
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-slate-400">
            <li><strong className="text-slate-200">Pricing &amp; Billing:</strong> Paid plans are billed on a recurring monthly basis (currently <strong>$11.99/month</strong>, plus any applicable taxes, as displayed at checkout). Payments are securely processed by <strong>Stripe</strong>.</li>
            <li><strong className="text-slate-200">Automatic Renewal:</strong> Your subscription will automatically renew at the end of each billing cycle unless you cancel prior to the renewal date.</li>
            <li><strong className="text-slate-200">Free Trials (If Offered):</strong> If you start a promotional free trial, your payment method will automatically be charged the stated recurring subscription rate when the trial ends unless you cancel before the trial expires.</li>
            <li><strong className="text-slate-200">Cancellation:</strong> You may cancel your paid subscription at any time through the Stripe Billing Portal in <Link href="/settings" className="text-brand-400 underline hover:text-brand-300">Settings</Link>. Cancellation stops future charges, and you will retain access until the end of your current paid billing period.</li>
            <li><strong className="text-slate-200">No Refunds:</strong> Except where required by applicable law, all subscription fees are <strong>non-refundable</strong>, including for partial billing periods or unused time. Because no picks or outcomes are guaranteed, <strong>losing picks, missed projections, or dissatisfaction with model performance do not qualify for a refund or chargeback</strong>.</li>
            <li><strong className="text-slate-200">What Your Fee Covers:</strong> Paying for Stat Elite grants access to software, historical data, and statistical modeling tools only. It does <strong>not</strong> purchase guaranteed winning picks, guaranteed edge, or guaranteed profit.</li>
            <li><strong className="text-slate-200">Price Changes:</strong> We reserve the right to change subscription pricing or plan features with advance notice before your next billing renewal.</li>
            <li><strong className="text-slate-200">Promo Codes:</strong> Promotional codes are non-transferable, have no cash value, are subject to usage limits, and may be modified or revoked at any time.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">6. No Guaranteed Picks, No Betting Advice &amp; Limitation of Liability</h2>
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-rose-100/95">
            <p className="font-bold uppercase tracking-wide text-rose-300 text-xs mb-1.5">
              Read Carefully — All Picks &amp; Projections Are Estimates Only
            </p>
            <p>
              <strong>NO PICKS GIVEN BY STATLOQ ARE GUARANTEED.</strong> This applies to every free and paid feature on the platform, including &quot;Model Picks,&quot; spreads, totals, moneylines, player props, expected value (+EV) ratings, edge percentages, win probabilities, simulations, historical trends, power ratings, and AI coach insights.
            </p>
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-slate-400">
            <li><strong className="text-slate-200">Inherent Risk &amp; Variance:</strong> Sports outcomes are inherently uncertain and subject to injuries, late scratches, lineup changes, coaching decisions, officiating, weather, luck, and odds movement. Every pick can lose, including high-confidence or high-edge selections.</li>
            <li><strong className="text-slate-200">Past Performance ≠ Future Results:</strong> Historical accuracy rates, backtests, track records, win/loss records, and simulated ROI displayed on StatLoq reflect past data only and do <strong>not</strong> guarantee or predict future performance.</li>
            <li><strong className="text-slate-200">No Financial, Investment, or Betting Advice:</strong> Nothing on StatLoq constitutes financial, investment, legal, or guaranteed gambling advice. Any decision to place a real-money wager with a third-party sportsbook is solely your own choice and at your own financial risk. Never wager money you cannot afford to lose.</li>
            <li><strong className="text-slate-200">Data &amp; Service &quot;As Is&quot;:</strong> The Service, odds feeds, scores, models, and projections are provided <strong>&quot;as is&quot;</strong> and <strong>&quot;as available&quot;</strong> without warranties of any kind, express or implied, including accuracy, timeliness, completeness, or profitability.</li>
            <li><strong className="text-slate-200">Limitation of Liability:</strong> To the maximum extent permitted by applicable law, StatLoq and its operators shall not be liable for any financial losses, betting losses, lost profits, indirect or consequential damages, or any other damages resulting from your use of, or reliance on, any pick, prediction, model output, or data provided through either free or paid tiers of the platform.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">7. Responsible Gaming</h2>
          <p>
            We advocate for healthy, responsible engagement with sports entertainment. If you or someone you know is experiencing a gambling problem, call 1-800-GAMBLER (1-800-426-2537) or visit <a href="https://www.ncpgambling.org" target="_blank" rel="noopener noreferrer" className="text-brand-400 underline">ncpgambling.org</a>.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">8. Changes to These Terms</h2>
          <p>
            We may update these Terms of Service from time to time as StatLoq evolves (including changes to paid offerings, pricing, or features). The &quot;Last Updated&quot; date at the top of this page reflects the latest revision. Your continued use of the Service or maintenance of an active paid subscription after updates are posted constitutes your acceptance of the revised Terms.
          </p>
        </section>
      </div>
    </div>
  );
}
