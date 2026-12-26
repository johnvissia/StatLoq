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
    <div className="flex min-h-screen w-full flex-col justify-between bg-[#09090B] px-6 py-10 text-[#FAFAFA] sm:px-12">
      {/* Top bar (minimal back-to-home spacing anchor) */}
      <div className="mx-auto flex w-full max-w-[1200px] items-center justify-between">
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
        <p className="text-center text-[11px] text-[#52525B]">
          Educational simulation only. Virtual coins have no cash value. 18+.
        </p>
      </div>
  );
}
