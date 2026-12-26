'use client';

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useAuth, useUser } from '@/firebase';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
} from 'firebase/auth';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useToast } from '@/hooks/use-toast';
import { Loader2, ArrowRight, Check } from 'lucide-react';
import { GoogleIcon } from '@/components/auth/google-icon';
import { getAuthErrorMessage } from '@/lib/auth-errors';

const formSchema = z.object({
  email: z.string().email({ message: 'Enter a valid email address.' }),
  password: z.string().min(6, { message: 'Password must be at least 6 characters.' }),
  agreeTerms: z.literal(true, {
    errorMap: () => ({ message: 'Accept the Terms of Service and Privacy Policy to continue.' }),
  }),
});

/** Static illustrative equity curve path (0..400 x 0..140 viewBox) */
const EQUITY_LINE =
  'M0,118 L24,114 L46,120 L70,104 L94,107 L118,92 L144,96 L168,80 L192,83 L218,67 L244,72 L270,54 L296,57 L322,42 L348,45 L374,29 L400,22';
const EQUITY_AREA = `${EQUITY_LINE} L400,140 L0,140 Z`;

function BrandPreviewPanel() {
  return (
    <aside
      className="relative hidden lg:flex flex-col justify-between overflow-hidden border-l border-[#27272A] bg-[#0C0C0F] p-12 xl:p-16"
      aria-label="StatLoq product preview"
    >
      {/* Subtle monochrome dot-grid that fades gracefully into the surface */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          maskImage: 'radial-gradient(ellipse 85% 75% at 50% 48%, black 35%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 85% 75% at 50% 48%, black 35%, transparent 100%)',
        }}
      />

      {/* Top micro-label */}
      <div className="relative z-10 flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.12em] text-[#71717A]">
        <span>Simulation Engine</span>
        <span className="font-mono tabular-nums text-[#52525B]">Paper Trading</span>
      </div>

      {/* Center: Headline + Minimal static preview frame */}
      <div className="relative z-10 my-auto max-w-[480px] space-y-8 py-10">
        <div className="space-y-3">
          <h2 className="text-[28px] xl:text-[32px] font-medium tracking-[-0.03em] leading-[1.18] text-[#FAFAFA]">
            Quantify your edge before you risk a dollar.
          </h2>
          <p className="text-[14px] leading-relaxed text-[#A1A1AA]">
            Backtest strategies against real-time sportsbook lines, measure closing line value, and track disciplined bankroll growth with virtual coins.
          </p>
        </div>

        {/* Minimal static equity curve & metrics frame */}
        <div className="rounded-[10px] border border-[#27272A] bg-[#111113] shadow-[inset_0_1px_0_rgba(255,255,255,0.05),0_20px_50px_-20px_rgba(0,0,0,0.8)]">
          {/* Card header */}
          <div className="flex items-center justify-between border-b border-[#1F1F23] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" />
              <span className="text-[12px] font-medium text-[#E4E4E7]">
                Bankroll Simulation
              </span>
            </div>
            <span className="rounded border border-[#27272A] bg-[#18181B] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#71717A]">
              Illustrative
            </span>
          </div>

          {/* Primary KPI */}
          <div className="px-5 pt-5 pb-2">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#71717A]">
                  Simulated Equity
                </p>
                <p className="mt-1 font-mono text-[26px] font-semibold tracking-[-0.02em] text-[#FAFAFA] tabular-nums">
                  148.4 <span className="text-[13px] font-normal text-[#71717A]">coins</span>
                </p>
              </div>
              <div className="text-right">
                <span className="inline-flex items-center rounded bg-[#34D399]/10 px-2 py-0.5 font-mono text-[11px] font-medium text-[#34D399] tabular-nums">
                  +48.4%
                </span>
                <p className="mt-1 text-[11px] text-[#71717A] tabular-nums">vs. 100 start</p>
              </div>
            </div>
          </div>

          {/* Static SVG equity curve */}
          <div className="px-3 pt-2 pb-1">
            <svg
              viewBox="0 0 400 140"
              className="h-[132px] w-full overflow-visible"
              role="img"
              aria-label="Illustrative simulated equity curve rising from 100 to 148.4 coins"
            >
              <defs>
                <linearGradient id="statloq-eq-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#E4E4E7" stopOpacity="0.12" />
                  <stop offset="100%" stopColor="#E4E4E7" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Hairline horizontal grid */}
              <line x1="0" y1="28" x2="400" y2="28" stroke="#1F1F23" strokeDasharray="3 4" strokeWidth="1" />
              <line x1="0" y1="70" x2="400" y2="70" stroke="#1F1F23" strokeDasharray="3 4" strokeWidth="1" />
              <line x1="0" y1="112" x2="400" y2="112" stroke="#1F1F23" strokeDasharray="3 4" strokeWidth="1" />

              <path d={EQUITY_AREA} fill="url(#statloq-eq-fill)" />
              <path
                d={EQUITY_LINE}
                fill="none"
                stroke="#FAFAFA"
                strokeWidth="1.5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <circle cx="400" cy="22" r="3" fill="#FAFAFA" />
            </svg>
          </div>

          {/* Strategy metric strip */}
          <div className="grid grid-cols-3 divide-x divide-[#1F1F23] border-t border-[#1F1F23]">
            <div className="px-4 py-3.5">
              <p className="text-[10px] uppercase tracking-[0.06em] text-[#71717A]">Sample</p>
              <p className="mt-1 font-mono text-[13px] font-medium text-[#FAFAFA] tabular-nums">
                184 picks
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[10px] uppercase tracking-[0.06em] text-[#71717A]">Avg CLV</p>
              <p className="mt-1 font-mono text-[13px] font-medium text-[#34D399] tabular-nums">
                +2.4%
              </p>
            </div>
            <div className="px-4 py-3.5">
              <p className="text-[10px] uppercase tracking-[0.06em] text-[#71717A]">Max Drawdown</p>
              <p className="mt-1 font-mono text-[13px] font-medium text-[#A1A1AA] tabular-nums">
                -6.8%
              </p>
            </div>
          </div>

          {/* Two-row compact model signal preview */}
          <div className="divide-y divide-[#1F1F23] border-t border-[#1F1F23] text-[12px]">
            <div className="flex items-center justify-between px-5 py-2.5">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[10px] uppercase text-[#71717A]">NBA</span>
                <span className="text-[#D4D4D8]">Model Spread · Full Game</span>
              </div>
              <span className="font-mono text-[11px] text-[#34D399] tabular-nums">+3.1% EV</span>
            </div>
            <div className="flex items-center justify-between px-5 py-2.5">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[10px] uppercase text-[#71717A]">EPL</span>
                <span className="text-[#D4D4D8]">Dixon-Coles · 1X2 Total</span>
              </div>
              <span className="font-mono text-[11px] text-[#34D399] tabular-nums">+2.2% EV</span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom restrained note */}
      <div className="relative z-10 flex items-center justify-between text-[12px] text-[#52525B]">
        <span>100 starting coins · Daily midnight ET reload</span>
        <span>Zero financial risk</span>
      </div>
    </aside>
  );
}

export default function SignUpPage() {
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showRedirectFallback, setShowRedirectFallback] = useState(false);
  const auth = useAuth();
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const { toast } = useToast();

  // If already authenticated with permanent account, redirect to dashboard
  useEffect(() => {
    if (!isUserLoading && user && !user.isAnonymous) {
      router.replace('/dashboard');
    }
  }, [user, isUserLoading, router]);

  // Handle redirect result if user signed up / signed in via redirect
  useEffect(() => {
    let isMounted = true;
    getRedirectResult(auth)
      .then((result) => {
        if (!isMounted) return;
        if (result?.user) {
          toast({
            title: 'Account Ready',
            description: `Welcome to StatLoq, ${result.user.displayName || 'Sharp User'}!`,
          });
          router.replace('/dashboard');
        }
      })
      .catch((error) => {
        if (!isMounted) return;
        console.error('Google redirect sign-up error:', error);
        if (error.code === 'auth/popup-closed-by-user') return;
        setShowRedirectFallback(true);
        toast({
          variant: 'destructive',
          title: 'Google Sign-Up Failed',
          description: getAuthErrorMessage(error),
        });
      });

    return () => {
      isMounted = false;
    };
  }, [auth, router, toast]);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: '',
      password: '',
      agreeTerms: false as unknown as true,
    },
  });

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setLoading(true);
    try {
      const userCred = await createUserWithEmailAndPassword(auth, values.email, values.password);
      let verificationSent = false;
      try {
        await sendEmailVerification(userCred.user);
        verificationSent = true;
      } catch (verifyErr) {
        console.warn('Could not send verification email on signup:', verifyErr);
      }
      toast({
        title: 'Account Created',
        description: verificationSent
          ? 'Welcome to StatLoq! We sent a verification link to your email.'
          : 'Welcome to StatLoq! Your profile is ready.',
      });
      router.push('/dashboard');
    } catch (error: any) {
      console.error('Sign up error:', error);
      toast({
        variant: 'destructive',
        title: 'Sign Up Failed',
        description: getAuthErrorMessage(error),
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignUp(forceRedirect = false) {
    if (typeof window !== 'undefined' && window.location.hostname === '127.0.0.1') {
      toast({
        title: 'Switching to localhost',
        description: 'Firebase OAuth requires localhost. Redirecting you now...',
      });
      window.location.replace(window.location.href.replace('://127.0.0.1', '://localhost'));
      return;
    }

    setGoogleLoading(true);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    if (forceRedirect) {
      try {
        await signInWithRedirect(auth, provider);
        return;
      } catch (redirectError: any) {
        console.error('Google redirect sign-up error:', redirectError);
        toast({
          variant: 'destructive',
          title: 'Google Sign-Up Failed',
          description: getAuthErrorMessage(redirectError),
        });
        setGoogleLoading(false);
        return;
      }
    }

    try {
      await signInWithPopup(auth, provider);
      toast({
        title: 'Account Created',
        description: 'Welcome to StatLoq! Your profile is ready.',
      });
      router.push('/dashboard');
    } catch (error: any) {
      console.error('Google sign-up error:', error);
      setShowRedirectFallback(true);

      // Fallback to redirect if popup was blocked by browser or extensions
      if (error.code === 'auth/popup-blocked' || error.code === 'auth/cancelled-popup-request') {
        try {
          toast({
            title: 'Redirecting to Google...',
            description: 'Popup was blocked by your browser. Redirecting directly...',
          });
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectError: any) {
          console.error('Google sign-up fallback error:', redirectError);
        }
      }

      toast({
        variant: 'destructive',
        title: 'Google Sign-Up Failed',
        description: getAuthErrorMessage(error),
      });
    } finally {
      setGoogleLoading(false);
    }
  }

  if (isUserLoading) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#09090B]">
        <Loader2 className="h-5 w-5 animate-spin text-[#71717A]" />
      </div>
    );
  }

  return (
    <div className="grid min-h-screen w-full grid-cols-1 bg-[#09090B] text-[#FAFAFA] lg:grid-cols-2">
      {/* Left: Clean, borderless form surface */}
      <div className="flex flex-col justify-between px-6 py-10 sm:px-12 lg:px-16 xl:px-24">
        {/* Top bar (minimal back-to-home spacing anchor) */}
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="text-[12px] font-medium text-[#71717A] transition-colors hover:text-[#FAFAFA]"
          >
            &larr; Back
          </Link>
          <span className="text-[12px] text-[#71717A]">
            Already have an account?{' '}
            <Link
              href="/login"
              className="font-medium text-[#FAFAFA] underline-offset-4 transition-colors hover:underline"
            >
              Sign in
            </Link>
          </span>
        </div>

        {/* Center: Form directly on surface */}
        <div className="mx-auto my-auto w-full max-w-[360px] py-12 text-left">
          {/* StatLoq wordmark/logo above heading */}
          <Link
            href="/"
            className="mb-8 inline-flex items-center gap-2.5 select-none group"
          >
            <img
              src="/statloq-icon-header.png"
              alt="StatLoq"
              draggable={false}
              className="h-6 w-auto object-contain transition-opacity group-hover:opacity-90"
            />
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[#FAFAFA]">
              StatLoq
            </span>
          </Link>

          <div className="mb-7 space-y-1.5">
            <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[#FAFAFA] leading-tight">
              Create your account
            </h1>
            <p className="text-[13.5px] leading-relaxed text-[#A1A1AA]">
              Start simulating with real market lines and 100 virtual coins.
            </p>
          </div>

          {/* Google SSO */}
          <button
            type="button"
            onClick={() => handleGoogleSignUp(false)}
            disabled={loading || googleLoading}
            className="flex h-10 w-full items-center justify-center gap-2.5 rounded-[7px] border border-[#27272A] bg-[#111113] px-4 text-[13.5px] font-medium text-[#FAFAFA] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors hover:border-[#3F3F46] hover:bg-[#18181B] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {googleLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#A1A1AA]" />
            ) : (
              <GoogleIcon className="h-4 w-4" />
            )}
            <span>{googleLoading ? 'Connecting…' : 'Continue with Google'}</span>
          </button>

          {/* Popup fallback tucked away — only shown after a popup error */}
          {showRedirectFallback && (
            <div className="mt-2.5 text-left">
              <button
                type="button"
                onClick={() => handleGoogleSignUp(true)}
                disabled={loading || googleLoading}
                className="text-[12px] text-[#71717A] underline underline-offset-2 transition-colors hover:text-[#D4D4D8]"
              >
                Popup blocked? Sign up via redirect instead
              </button>
            </div>
          )}

          {/* Divider */}
          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-[#1F1F23]" />
            </div>
            <div className="relative flex justify-center">
              <span className="bg-[#09090B] px-3 text-[11px] uppercase tracking-[0.08em] text-[#52525B]">
                or
              </span>
            </div>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel className="text-[12.5px] font-normal text-[#A1A1AA]">
                      Email
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        autoComplete="email"
                        placeholder="you@domain.com"
                        className="h-10 rounded-[7px] border-[#27272A] bg-[#111113] px-3 text-[13.5px] text-[#FAFAFA] placeholder:text-[#52525B] transition-colors focus-visible:border-[#71717A] focus-visible:ring-0 focus-visible:ring-offset-0"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage className="text-[12px] text-[#F87171]" />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem className="space-y-1.5">
                    <FormLabel className="text-[12.5px] font-normal text-[#A1A1AA]">
                      Password
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        autoComplete="new-password"
                        placeholder="Minimum 6 characters"
                        className="h-10 rounded-[7px] border-[#27272A] bg-[#111113] px-3 text-[13.5px] text-[#FAFAFA] placeholder:text-[#52525B] transition-colors focus-visible:border-[#71717A] focus-visible:ring-0 focus-visible:ring-offset-0"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage className="text-[12px] text-[#F87171]" />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="agreeTerms"
                render={({ field }) => (
                  <FormItem className="pt-1 space-y-1">
                    <label
                      htmlFor="agreeTerms"
                      className="flex items-start gap-2.5 cursor-pointer select-none group"
                    >
                      <span className="relative mt-[2px] flex h-4 w-4 shrink-0 items-center justify-center">
                        <input
                          type="checkbox"
                          id="agreeTerms"
                          checked={field.value}
                          onChange={(e) => field.onChange(e.target.checked)}
                          className="peer h-4 w-4 appearance-none rounded-[4px] border border-[#3F3F46] bg-[#111113] transition-colors checked:border-[#FAFAFA] checked:bg-[#FAFAFA] focus-visible:outline-none focus-visible:border-[#A1A1AA] cursor-pointer"
                        />
                        <Check
                          className="pointer-events-none absolute h-3 w-3 text-[#09090B] opacity-0 transition-opacity peer-checked:opacity-100"
                          strokeWidth={3}
                        />
                      </span>
                      <span className="text-[12px] leading-snug text-[#71717A]">
                        I agree to the{' '}
                        <Link
                          href="/terms"
                          target="_blank"
                          className="text-[#D4D4D8] underline decoration-[#3F3F46] underline-offset-2 transition-colors hover:text-[#FAFAFA] hover:decoration-[#FAFAFA]"
                        >
                          Terms of Service
                        </Link>{' '}
                        and{' '}
                        <Link
                          href="/privacy"
                          target="_blank"
                          className="text-[#D4D4D8] underline decoration-[#3F3F46] underline-offset-2 transition-colors hover:text-[#FAFAFA] hover:decoration-[#FAFAFA]"
                        >
                          Privacy Policy
                        </Link>
                        .
                      </span>
                    </label>
                    <FormMessage className="text-[12px] text-[#F87171]" />
                  </FormItem>
                )}
              />

              <button
                type="submit"
                disabled={loading || googleLoading}
                className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-[7px] bg-[#FAFAFA] px-4 text-[13.5px] font-medium text-[#09090B] shadow-[inset_0_1px_0_rgba(255,255,255,0.4)] transition-colors hover:bg-[#E4E4E7] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Creating account…</span>
                  </>
                ) : (
                  <>
                    <span>Create account</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </form>
          </Form>
        </div>

        {/* Bottom minimal simulation compliance note (no duplicate Terms text) */}
        <p className="text-[11px] text-[#52525B]">
          Educational simulation only. Virtual coins have no cash value. 18+.
        </p>
      </div>

      {/* Right: Atmospheric brand & static preview panel */}
      <BrandPreviewPanel />
    </div>
  );
}
