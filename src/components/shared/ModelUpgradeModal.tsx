'use client';

import { useEffect } from 'react';
import { X, Check, Minus } from 'lucide-react';

export interface ModelUpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUpgrade: () => void;
}

interface ComparisonRow {
  feature: string;
  description: string;
  free: boolean;
  pro: boolean;
  previewBadge?: boolean;
}

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    feature: 'Live Scores & Game Stats',
    description: 'Live/final box scores & team leaders',
    free: true,
    pro: true,
  },
  {
    feature: 'Team & Player Trends',
    description: 'L5 / L10 hit rates & line trends',
    free: true,
    pro: true,
  },
  {
    feature: 'Model-Backed Predictions',
    description: 'NFL, NBA, Premier League & Champions League',
    free: false,
    pro: true,
  },
  {
    feature: 'Green "Model Pick" Highlights',
    description: 'Active green glow on recommended lines/spreads',
    free: false,
    pro: true,
    previewBadge: true,
  },
  {
    feature: 'Game Projections & Edge',
    description: 'Projected scores, win probabilities & point-edge callouts',
    free: false,
    pro: true,
  },
  {
    feature: 'Player Prop EV Tracker',
    description: 'Flags when Vegas lines mismatch player trends',
    free: false,
    pro: true,
  },
  {
    feature: 'Coaching & Betting Insights',
    description: 'Deep dive into your stats, most bet teams, preferred markets & favorite players',
    free: false,
    pro: true,
  },
];

export function ModelUpgradeModal({ isOpen, onClose, onUpgrade }: ModelUpgradeModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm px-3 py-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-upgrade-modal-title"
    >
      <div
        className="relative flex flex-col w-full max-w-[540px] max-h-[calc(100dvh_-_2rem_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] rounded-xl border border-slate-800 bg-[#0b101b] text-slate-100 shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Top-right close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close upgrade modal"
          className="absolute top-3 right-3 z-10 rounded-md p-1.5 text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 pt-4 pb-3 pr-11 border-b border-slate-800/80">
          <h2
            id="model-upgrade-modal-title"
            className="text-lg sm:text-xl font-semibold tracking-tight text-white"
          >
            Unlock Model Access
          </h2>
          <p className="mt-1 text-xs sm:text-[13px] text-slate-400 leading-snug">
            Get proprietary model predictions across 4 major leagues and real-time player prop value tracking.
          </p>
        </div>

        {/* Comparison Table */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-5 py-3">
          <table className="w-full border-separate border-spacing-0 text-left">
            <thead>
              <tr>
                <th className="pb-2 pr-2 sm:pr-4 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Feature
                </th>
                <th className="pb-2 px-1.5 sm:px-2.5 text-center text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-slate-400 whitespace-nowrap w-[48px] sm:w-[100px]">
                  <span className="sm:hidden">Free</span>
                  <span className="hidden sm:inline">Regular (Free)</span>
                </th>
                <th className="pt-1.5 pb-2 px-1.5 sm:px-2.5 text-center text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-emerald-300 whitespace-nowrap w-[48px] sm:w-[92px] rounded-t-lg border-t border-x border-emerald-500/30 bg-emerald-500/[0.08]">
                  <span className="sm:hidden">Pro</span>
                  <span className="hidden sm:inline">Pro (Paid)</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map((row, idx) => {
                const isLast = idx === COMPARISON_ROWS.length - 1;
                return (
                  <tr key={row.feature}>
                    <td
                      className={`py-2 sm:py-2.5 pr-2 sm:pr-4 align-middle ${
                        isLast ? '' : 'border-b border-slate-800/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-medium text-slate-100 leading-snug">
                          {row.feature}
                        </span>
                        {row.previewBadge && (
                          <span className="inline-flex items-center rounded border border-emerald-500/60 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.18)] whitespace-nowrap">
                            Model Pick
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] sm:text-xs text-slate-400 leading-snug">
                        {row.description}
                      </p>
                    </td>

                    <td
                      className={`py-2 sm:py-2.5 px-1.5 sm:px-2.5 text-center align-middle ${
                        isLast ? '' : 'border-b border-slate-800/70'
                      }`}
                    >
                      {row.free ? (
                        <Check
                          className="h-4 w-4 text-slate-300 mx-auto"
                          aria-label="Included"
                        />
                      ) : (
                        <Minus
                          className="h-4 w-4 text-slate-600 mx-auto"
                          aria-label="Not included"
                        />
                      )}
                    </td>

                    <td
                      className={`py-2 sm:py-2.5 px-1.5 sm:px-2.5 text-center align-middle border-x border-emerald-500/30 bg-emerald-500/[0.06] ${
                        isLast
                          ? 'border-b rounded-b-lg'
                          : 'border-b border-b-emerald-500/15'
                      }`}
                    >
                      {row.pro ? (
                        <Check
                          className="h-4 w-4 text-emerald-400 mx-auto"
                          strokeWidth={2.5}
                          aria-label="Included"
                        />
                      ) : (
                        <Minus
                          className="h-4 w-4 text-slate-600 mx-auto"
                          aria-label="Not included"
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer / CTA */}
        <div className="shrink-0 px-4 sm:px-5 pb-4 pt-2.5 border-t border-slate-800/80 flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={onUpgrade}
            className="w-full h-10 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-semibold tracking-tight transition-colors shadow-[0_0_20px_rgba(16,185,129,0.22)] focus:outline-none focus:ring-2 focus:ring-emerald-400/60 focus:ring-offset-2 focus:ring-offset-[#0b101b]"
          >
            Upgrade to Pro
          </button>
          <p className="text-[11px] text-slate-500">Cancel anytime</p>
        </div>
      </div>
    </div>
  );
}
