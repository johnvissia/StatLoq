'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useUser, useFirestore, useDoc, useMemoFirebase, useAuth } from '@/firebase';
import { useAppMode } from '@/context/AppModeContext';
import { isUserAdmin } from '@/lib/admin';
import { signOut } from 'firebase/auth';
import { doc } from 'firebase/firestore';
import type { UserProfile } from '@/lib/types';
import {
  ShoppingCart,
  GraduationCap,
  Coins,
  Lock,
  LogIn,
  LogOut,
  Wallet,
  Settings,
  User as UserIcon,
  CalendarDays,
  Flame,
  Ticket,
  Trophy,
  MoreHorizontal,
  ChevronRight,
  BarChart3,
  Cpu,
  TrendingUp,
  Shield,
  Smartphone,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { BetSlip } from '@/components/dashboard/BetSlip';
import { ModelUpgradeModal } from '@/components/shared/ModelUpgradeModal';
import { ProUpgradeModal } from '@/components/dashboard/ProUpgradeModal';
import { TabInstructionBanner } from '@/components/shared/TabInstructionBanner';
import { VerifyEmailBanner } from '@/components/shared/VerifyEmailBanner';
import {
  InstallAppBanner,
  InstallAppProvider,
  useInstallApp,
} from '@/components/shared/InstallAppPrompt';
import { FooterDisclaimer } from '@/components/layout/FooterDisclaimer';

const TOP_NAV_LINKS = [
  { href: '/dashboard', label: 'Games', match: (p: string) => p === '/dashboard' },
  { href: '/player-props', label: 'Props', match: (p: string) => p === '/player-props' },
  { href: '/parlay-builder', label: 'Parlays', match: (p: string) => p === '/parlay-builder' },
  {
    href: '/model',
    label: 'Models',
    match: (p: string) => p === '/model' || p === '/soccer-cl' || p === '/soccer-pl',
  },
  { href: '/my-picks', label: 'My Picks', match: (p: string) => p === '/my-picks' },
  { href: '/stats', label: 'My Stats', match: (p: string) => p === '/stats' },
  { href: '/teams', label: 'Teams', match: (p: string) => p === '/teams' },
  { href: '/accuracy', label: 'Track Record', match: (p: string) => p === '/accuracy' },
  { href: '/store', label: 'Store', match: (p: string) => p === '/store' },
];

function InstallAppMenuItem() {
  const { ready, isStandalone, triggerInstall } = useInstallApp();
  if (!ready || isStandalone) return null;
  return (
    <DropdownMenuItem
      className="cursor-pointer hover:bg-slate-800/80 focus:bg-slate-800/80 text-slate-300 rounded-xl px-2 py-1.5"
      onSelect={() => {
        void triggerInstall();
      }}
    >
      <Smartphone className="mr-2.5 h-4 w-4 text-[#01BDC6]" />
      <span>Install App</span>
    </DropdownMenuItem>
  );
}

function InstallAppMoreTile({ onClose }: { onClose: () => void }) {
  const { ready, isStandalone, triggerInstall } = useInstallApp();
  if (!ready || isStandalone) return null;
  return (
    <button
      type="button"
      onClick={() => {
        onClose();
        void triggerInstall();
      }}
      className="w-full flex items-center gap-3.5 rounded-2xl border border-[#01BDC6]/25 bg-[#01BDC6]/[0.06] hover:bg-[#01BDC6]/[0.1] px-4 py-3.5 text-left transition-colors active:scale-[0.99]"
    >
      <span className="h-9 w-9 rounded-xl border border-[#01BDC6]/30 bg-[#01BDC6]/15 flex items-center justify-center shrink-0">
        <Smartphone className="h-[18px] w-[18px] text-[#26d0d8]" />
      </span>
      <span className="text-[15px] font-semibold text-white flex-1 truncate">Install App</span>
      <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
    </button>
  );
}

export function SiteLayout({ children }: { children: React.ReactNode }) {
  const { user, isUserLoading } = useUser();
  const { isRealMoneyMode } = useAppMode();
  const auth = useAuth();
  const firestore = useFirestore();
  const pathname = usePathname();
  const router = useRouter();

  const isPublicAuthPath = pathname === '/login' || pathname === '/signup' || pathname === '/forgot-password';
  const isPublicInfoPath = pathname === '/' || pathname === '/terms' || pathname === '/privacy';
  const isPublicPath = isPublicAuthPath || isPublicInfoPath;

  useEffect(() => {
    if (!isUserLoading) {
      if (!user && !isPublicPath) {
        router.push('/login');
      } else if (user && !user.isAnonymous && isPublicAuthPath) {
        router.push('/dashboard');
      }
    }
  }, [user, isUserLoading, isPublicPath, isPublicAuthPath, router]);

  const userProfileRef = useMemoFirebase(
    () => (user && firestore ? doc(firestore, 'users', user.uid) : null),
    [user, firestore]
  );
  const { data: userProfile, isLoading: isProfileLoading } = useDoc<UserProfile>(userProfileRef);
  const isProUser = Boolean(
    userProfile && (
      userProfile.isPro === true ||
      userProfile.membershipTier === 'Stat Elite' ||
      userProfile.membershipTier === 'Sharp Elite'
    )
  );
  const [modelUpgradeOpen, setModelUpgradeOpen] = useState(false);
  const [proCheckoutOpen, setProCheckoutOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const showNav = !isPublicPath;

  const isModelRoute =
    pathname === '/model' || pathname === '/soccer-cl' || pathname === '/soccer-pl';

  const isMoreRouteActive =
    pathname === '/teams' ||
    (!isProUser && isModelRoute) ||
    pathname === '/stats' ||
    pathname === '/accuracy' ||
    pathname === '/store' ||
    pathname === '/coaching' ||
    pathname === '/settings';

  useEffect(() => {
    setMobileMoreOpen(false);
  }, [pathname]);

  let content = children;

  if (isUserLoading) {
    content = (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-brand-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  } else if (!user && !isPublicPath) {
    content = null;
  }

  const isFullBleedPath = pathname === '/' || pathname === '/signup';

  return (
    <InstallAppProvider>
    <div
      className={cn(
        "min-h-screen overflow-x-clip",
        pathname === '/signup' ? "bg-[#09090B]" : "bg-slate-950",
        "text-slate-100 font-sans transition-colors duration-500",
        isRealMoneyMode && "selection:bg-emerald-500/30"
      )}
    >
      {/* ── Real Money Mode Watermark Banner ── */}
      {isRealMoneyMode && (
        <div className="fixed top-0 left-0 right-0 z-[100] pt-[env(safe-area-inset-top)] bg-emerald-500/10 backdrop-blur-sm pointer-events-none flex items-end justify-center overflow-hidden border-b border-emerald-500/20">
          <div className="flex h-6 items-center animate-[slide_10s_linear_infinite] whitespace-nowrap text-[10px] font-bold tracking-[0.2em] text-emerald-400/60 uppercase">
            {[...Array(20)].map((_, i) => (
              <span key={i} className="mx-8 flex items-center gap-2">
                <Wallet className="h-2.5 w-2.5" />
                Real Money Mode Active
              </span>
            ))}
          </div>
        </div>
      )}

      {showNav && (
        <header
          className={cn(
            "sticky top-0 z-30 w-full border-b border-slate-800/80 bg-[#070b0d] md:bg-slate-950/90 md:backdrop-blur-xl transition-all duration-300",
            isRealMoneyMode
              ? "pt-[calc(env(safe-area-inset-top)_+_1.5rem)] border-emerald-500/20 shadow-[0_4px_20px_-4px_rgba(16,185,129,0.1)]"
              : "pt-[calc(env(safe-area-inset-top)_+_0.25rem)] md:pt-0"
          )}
        >
          <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-2 px-3 md:gap-7 md:px-6">

            {/* ── Brand ── */}
            <Link href="/dashboard" className="flex items-center gap-1.5 md:gap-2 flex-shrink-0 group">
              <img
                src="/statloq-icon-header.png"
                alt="Stat Loq"
                draggable={false}
                className="h-6 md:h-7 w-auto object-contain transition-transform group-hover:scale-105"
              />
              <span className="hidden sm:inline text-[14px] md:text-[15px] font-extrabold tracking-[0.04em] uppercase text-white whitespace-nowrap">
                Stat{' '}
                <span
                  className={cn(
                    "transition-colors",
                    isRealMoneyMode ? "text-emerald-400" : "text-[#01BDC6]"
                  )}
                >
                  Loq
                </span>
              </span>
            </Link>

            {/* ── Flattened Typography-Only Nav (Desktop; Mobile uses bottom tab bar) ── */}
            <nav className="hidden md:flex items-center gap-1 flex-1 min-w-0 overflow-x-auto no-scrollbar">
              {TOP_NAV_LINKS.filter(link => link.href !== '/accuracy' || isProUser).map(link => {
                const active = link.match(pathname || '');
                const isLockedModelTab = link.href === '/model' && !isProUser;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={e => {
                      if (isLockedModelTab && !isUserLoading && !isProfileLoading) {
                        e.preventDefault();
                        setModelUpgradeOpen(true);
                      }
                    }}
                    className={cn(
                      'relative flex items-center h-12 px-2.5 text-[14px] font-medium whitespace-nowrap transition-colors',
                      active ? 'text-white' : 'text-slate-400 hover:text-white'
                    )}
                  >
                    <span>{link.label}</span>
                    {isLockedModelTab && (
                      <Lock className="ml-1 h-3 w-3 text-emerald-400/90 shrink-0" aria-label="Pro feature" />
                    )}
                    {active && (
                      <span
                        className={cn(
                          'absolute bottom-0 left-2.5 right-2.5 h-[2px] rounded-full transition-colors',
                          isRealMoneyMode ? 'bg-emerald-400' : 'bg-brand-400'
                        )}
                      />
                    )}
                  </Link>
                );
              })}
            </nav>

              {/* ── User controls ── */}
            <div className="flex-shrink-0 flex items-center gap-2 md:gap-3 ml-auto pl-1 md:pl-3 bg-[#070b0d] md:bg-slate-950 z-20">
              {/* ── Coin Balance / Subtle Store Link (Pill Styled) ── */}
              <div className="flex items-center gap-1.5 md:gap-2">
                {!isRealMoneyMode && (
                  isUserLoading || isProfileLoading ? (
                    <div className="flex items-center gap-1.5 md:gap-2 bg-slate-800 px-2.5 md:px-3 py-1 md:py-1.5 rounded-full">
                      <Skeleton className="h-3.5 w-3.5 md:h-4 md:w-4 rounded-full" />
                      <Skeleton className="h-3.5 w-10 md:h-4 md:w-14" />
                    </div>
                  ) : userProfile ? (
                    <Link
                      href="/store"
                      className="flex items-center gap-1 md:gap-1.5 bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 px-2.5 md:px-3.5 py-1 md:py-1.5 rounded-full text-xs md:text-sm font-semibold text-amber-400 transition-colors shadow-sm whitespace-nowrap"
                      title="Open Store & Top Up Coins"
                    >
                      <Coins className="h-3.5 w-3.5 md:h-4 md:w-4 shrink-0" />
                      <span className="tabular-nums">{(userProfile.balance ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                    </Link>
                  ) : null
                )}

                {/* ── Profile Dropdown (Includes Store & Coaching) ── */}
                {isUserLoading ? (
                  <Skeleton className="h-8 w-8 rounded-full" />
                ) : user ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="relative h-8 w-8 rounded-full border border-slate-700/50 hover:bg-slate-800 cursor-pointer"
                      >
                        <Avatar className="h-7 w-7">
                          {(user.photoURL || userProfile?.photoURL) && (
                            <AvatarImage src={user.photoURL || userProfile?.photoURL || ''} alt={user.displayName || userProfile?.displayName || 'User'} />
                          )}
                          <AvatarFallback className="bg-slate-800 text-slate-300 font-semibold text-xs">
                            {(user.displayName || userProfile?.displayName)
                              ? (user.displayName || userProfile?.displayName)!.slice(0, 2).toUpperCase()
                              : <UserIcon className="h-4 w-4" />}
                          </AvatarFallback>
                        </Avatar>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      className="w-60 mt-1 border-slate-800/80 bg-slate-950/95 backdrop-blur-xl text-slate-200 shadow-xl rounded-2xl p-1.5"
                      align="end"
                      forceMount
                    >
                      <DropdownMenuLabel className="font-normal px-2.5 py-1.5">
                        <div className="flex flex-col space-y-1">
                          <p className="text-sm font-medium leading-none text-slate-100">
                            {user.isAnonymous
                              ? "Anonymous User"
                              : (user.displayName || userProfile?.displayName || (user.email ? user.email.split('@')[0] : 'User'))}
                          </p>
                          {user.email && <p className="text-xs leading-none text-slate-400">{user.email}</p>}
                        </div>
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator className="bg-slate-800/80" />

                      {/* Store */}
                      <DropdownMenuItem asChild className="cursor-pointer hover:bg-slate-800/80 focus:bg-slate-800/80 text-slate-300 rounded-xl">
                        <Link href="/store" className="flex items-center justify-between w-full px-2 py-1.5">
                          <div className="flex items-center">
                            <ShoppingCart className="mr-2.5 h-4 w-4 text-amber-400" />
                            <span>Store</span>
                          </div>
                          <span className="text-[10px] font-bold bg-amber-400/10 text-amber-300 border border-amber-400/20 px-1.5 py-0.5 rounded-full">
                            Coins
                          </span>
                        </Link>
                      </DropdownMenuItem>

                      {/* Coaching (To Be Continued) */}
                      <DropdownMenuItem asChild className="cursor-pointer hover:bg-slate-800/80 focus:bg-slate-800/80 text-slate-300 rounded-xl">
                        <Link href="/coaching" className="flex items-center justify-between w-full px-2 py-1.5">
                          <div className="flex items-center">
                            <GraduationCap className="mr-2.5 h-4 w-4 text-indigo-400" />
                            <span>Coaching</span>
                          </div>
                          <span className="text-[9px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 px-1.5 py-0.5 rounded-full">
                            To Be Continued
                          </span>
                        </Link>
                      </DropdownMenuItem>

                      <DropdownMenuSeparator className="bg-slate-800/80" />

                      {/* Settings */}
                      <DropdownMenuItem
                        className="cursor-pointer hover:bg-slate-800/80 focus:bg-slate-800/80 text-slate-300 rounded-xl px-2 py-1.5"
                        onClick={() => router.push('/settings')}
                      >
                        <Settings className="mr-2.5 h-4 w-4 text-slate-400" />
                        <span>Settings</span>
                      </DropdownMenuItem>

                      {/* Install App */}
                      <InstallAppMenuItem />

                      {/* Log out */}
                      <DropdownMenuItem
                        className="cursor-pointer hover:bg-slate-800/80 focus:bg-slate-800/80 text-rose-400 focus:text-rose-400 rounded-xl px-2 py-1.5"
                        onClick={async () => {
                          try {
                            await signOut(auth);
                          } catch (e) {
                            console.error('Sign out error:', e);
                          }
                          router.push('/login');
                        }}
                      >
                        <LogOut className="mr-2.5 h-4 w-4" />
                        <span>Log out</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Button
                    asChild
                    size="sm"
                    className={cn(
                      "text-white rounded-full h-8 px-4 text-[13px] font-semibold shadow-lg transition-all",
                      isRealMoneyMode
                        ? "bg-emerald-500 hover:bg-emerald-400 shadow-emerald-500/20"
                        : "bg-brand-500 hover:bg-brand-400 shadow-brand-500/20"
                    )}
                  >
                    <Link href="/login">
                      <LogIn className="h-3.5 w-3.5 mr-1.5" />
                      Login
                    </Link>
                  </Button>
                )}
              </div>
            </div>

          </div>
        </header>
      )}
      <main
        className={cn(
          isFullBleedPath ? 'w-full p-0' : 'mx-auto max-w-[1400px] px-3 py-4 pb-24 md:px-6 md:py-6 md:pb-6'
        )}
      >
        {showNav && <InstallAppBanner />}
        {showNav && <VerifyEmailBanner />}
        {showNav && (
          <TabInstructionBanner
            dismissedGuides={userProfile?.dismissedGuides}
            isProfileLoading={isProfileLoading}
          />
        )}
        {content}
      </main>
      {!isFullBleedPath && <FooterDisclaimer />}

      {/* ── Mobile Bottom Tab Bar (Hidden on desktop md+) ── */}
      {showNav && (() => {
        const mobileNavItems = [
          { href: '/dashboard', label: 'Games', icon: CalendarDays, active: !mobileMoreOpen && pathname === '/dashboard', duotone: false },
          { href: '/player-props', label: 'Props', icon: Flame, active: !mobileMoreOpen && pathname === '/player-props', duotone: true },
          { href: '/my-picks', label: 'Picks', icon: Ticket, active: !mobileMoreOpen && pathname === '/my-picks', duotone: false },
          { href: '/parlay-builder', label: 'Parlays', icon: Trophy, active: !mobileMoreOpen && pathname === '/parlay-builder', duotone: false },
          ...(isProUser
            ? [{ href: '/model', label: 'Models', icon: Cpu, active: !mobileMoreOpen && isModelRoute, duotone: false }]
            : []),
        ];
        return (
          <nav
            aria-label="Mobile Navigation"
            className="md:hidden fixed bottom-0 inset-x-0 z-[45] border-t border-slate-800/90 bg-slate-950 pb-[env(safe-area-inset-bottom)]"
          >
            <div className={cn('grid h-16', isProUser ? 'grid-cols-6' : 'grid-cols-5')}>
              {mobileNavItems.map(item => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMoreOpen(false)}
                    className={cn(
                      'relative flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition-colors active:scale-95',
                      item.active
                        ? isRealMoneyMode
                          ? 'text-emerald-400'
                          : 'text-teal-400'
                        : 'text-slate-400'
                    )}
                  >
                    {item.active && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute top-0 h-[2px] rounded-full',
                          isProUser ? 'inset-x-3' : 'inset-x-4',
                          isRealMoneyMode ? 'bg-emerald-400' : 'bg-teal-400'
                        )}
                      />
                    )}
                    <Icon
                      strokeWidth={2}
                      className={cn(
                        'h-5 w-5',
                        item.active &&
                          item.duotone &&
                          (isRealMoneyMode
                            ? 'fill-emerald-400/20 text-emerald-400'
                            : 'fill-teal-400/20 text-teal-400')
                      )}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
              <button
                type="button"
                onClick={() => setMobileMoreOpen(prev => !prev)}
                aria-expanded={mobileMoreOpen}
                aria-label="More navigation options"
                className={cn(
                  'relative flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition-colors active:scale-95',
                  mobileMoreOpen || isMoreRouteActive
                    ? isRealMoneyMode
                      ? 'text-emerald-400'
                      : 'text-teal-400'
                    : 'text-slate-400'
                )}
              >
                {(mobileMoreOpen || isMoreRouteActive) && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute top-0 h-[2px] rounded-full',
                      isProUser ? 'inset-x-3' : 'inset-x-4',
                      isRealMoneyMode ? 'bg-emerald-400' : 'bg-teal-400'
                    )}
                  />
                )}
                <MoreHorizontal strokeWidth={2.2} className="h-5 w-5" />
                <span>More</span>
              </button>
            </div>
          </nav>
        );
      })()}

      {/* ── Mobile "More" Full-Screen Menu (Hidden on desktop md+) ── */}
      {showNav && mobileMoreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-[#080d12] flex flex-col pt-[env(safe-area-inset-top)] pb-[calc(4rem+env(safe-area-inset-bottom))]"
          role="dialog"
          aria-modal="true"
          aria-label="More menu"
        >
          {/* Top Header */}
          <div className="flex items-center justify-between px-5 pt-5 pb-4 shrink-0">
            <h2 className="text-[28px] font-bold tracking-tight text-white leading-none">More</h2>
            <Link
              href="/settings"
              onClick={() => setMobileMoreOpen(false)}
              aria-label="Account settings"
              className="relative"
            >
              <Avatar className="h-10 w-10 border border-white/15">
                {(user?.photoURL || userProfile?.photoURL) && (
                  <AvatarImage
                    src={user?.photoURL || userProfile?.photoURL || ''}
                    alt={user?.displayName || userProfile?.displayName || 'User'}
                  />
                )}
                <AvatarFallback className="bg-slate-800 text-slate-300 font-semibold text-sm">
                  {(user?.displayName || userProfile?.displayName)
                    ? (user?.displayName || userProfile?.displayName)!.slice(0, 2).toUpperCase()
                    : <UserIcon className="h-5 w-5" />}
                </AvatarFallback>
              </Avatar>
              {user && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-[#080d12]',
                    isRealMoneyMode ? 'bg-emerald-400' : 'bg-[#01BDC6]'
                  )}
                />
              )}
            </Link>
          </div>

          {/* Scrollable Grouped Navigation */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-6 space-y-6">
            {/* MODELS & STATS */}
            <div className="space-y-2.5">
              <div className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Models &amp; Stats
              </div>

              <Link
                href="/model"
                onClick={e => {
                  setMobileMoreOpen(false);
                  if (!isProUser && !isUserLoading && !isProfileLoading) {
                    e.preventDefault();
                    setModelUpgradeOpen(true);
                  }
                }}
                className={cn(
                  'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                  pathname === '/model' || pathname === '/soccer-cl' || pathname === '/soccer-pl'
                    ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                    : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                )}
              >
                <span className="h-9 w-9 rounded-xl border border-emerald-500/30 bg-emerald-500/15 flex items-center justify-center shrink-0">
                  <Cpu className="h-[18px] w-[18px] text-emerald-400" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">Models</span>
                {!isProUser && <Lock className="h-4 w-4 text-emerald-400/90 shrink-0" />}
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>

              {isProUser && (
                <Link
                  href="/accuracy"
                  onClick={() => setMobileMoreOpen(false)}
                  className={cn(
                    'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                    pathname === '/accuracy'
                      ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                      : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                  )}
                >
                  <span className="h-9 w-9 rounded-xl border border-cyan-500/30 bg-cyan-500/15 flex items-center justify-center shrink-0">
                    <TrendingUp className="h-[18px] w-[18px] text-cyan-400" />
                  </span>
                  <span className="text-[15px] font-semibold text-white flex-1 truncate">Track Record</span>
                  <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                </Link>
              )}

              <Link
                href="/stats"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                  pathname === '/stats'
                    ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                    : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                )}
              >
                <span className="h-9 w-9 rounded-xl border border-sky-500/30 bg-sky-500/15 flex items-center justify-center shrink-0">
                  <BarChart3 className="h-[18px] w-[18px] text-sky-400" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">My Stats</span>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>
            </div>

            {/* RESOURCES */}
            <div className="space-y-2.5">
              <div className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Resources
              </div>

              <Link
                href="/teams"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                  pathname === '/teams'
                    ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                    : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                )}
              >
                <span className="h-9 w-9 rounded-xl border border-amber-500/30 bg-amber-500/15 flex items-center justify-center shrink-0">
                  <Shield className="h-[18px] w-[18px] text-amber-400" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">Teams</span>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>

              <Link
                href="/coaching"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                  pathname === '/coaching'
                    ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                    : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                )}
              >
                <span className="h-9 w-9 rounded-xl border border-indigo-500/30 bg-indigo-500/15 flex items-center justify-center shrink-0">
                  <GraduationCap className="h-[18px] w-[18px] text-indigo-400" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">Coaching</span>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>

              <Link
                href="/store"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                  pathname === '/store'
                    ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                    : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                )}
              >
                <span className="h-9 w-9 rounded-xl border border-orange-500/30 bg-orange-500/15 flex items-center justify-center shrink-0">
                  <ShoppingCart className="h-[18px] w-[18px] text-orange-400" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">Store</span>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>
            </div>

            {/* PREFERENCES */}
            <div className="space-y-2.5">
              <div className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Preferences
              </div>

              <Link
                href="/settings"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                  pathname === '/settings'
                    ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                    : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                )}
              >
                <span className="h-9 w-9 rounded-xl border border-slate-600/40 bg-slate-700/25 flex items-center justify-center shrink-0">
                  <Settings className="h-[18px] w-[18px] text-slate-300" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">Settings</span>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>

              <InstallAppMoreTile onClose={() => setMobileMoreOpen(false)} />
            </div>

            {/* LEGAL & INFO */}
            <div className="space-y-2.5">
              <div className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Legal &amp; Info
              </div>

              <Link
                href="/terms"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                  pathname === '/terms'
                    ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                    : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                )}
              >
                <span className="h-9 w-9 rounded-xl border border-slate-600/40 bg-slate-700/25 flex items-center justify-center shrink-0">
                  <FileText className="h-[18px] w-[18px] text-slate-300" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">Terms of Service</span>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>

              <Link
                href="/privacy"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'w-full flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition-colors active:scale-[0.99]',
                  pathname === '/privacy'
                    ? 'border-[#01BDC6]/50 bg-[#01BDC6]/[0.08]'
                    : 'border-white/[0.08] bg-[#10161e] hover:bg-[#141c26]'
                )}
              >
                <span className="h-9 w-9 rounded-xl border border-slate-600/40 bg-slate-700/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="h-[18px] w-[18px] text-slate-300" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">Privacy Policy</span>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>

              <Link
                href="/settings"
                onClick={() => setMobileMoreOpen(false)}
                className="w-full flex items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-[#10161e] hover:bg-[#141c26] px-4 py-3.5 transition-colors active:scale-[0.99]"
              >
                <span className="h-9 w-9 rounded-xl border border-slate-600/40 bg-slate-700/25 flex items-center justify-center shrink-0">
                  <Settings className="h-[18px] w-[18px] text-slate-300" />
                </span>
                <span className="text-[15px] font-semibold text-white flex-1 truncate">Settings &amp; Privacy Controls</span>
                <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
              </Link>

              <div className="rounded-2xl border border-white/[0.06] bg-[#0c1118] px-4 py-3 text-[11px] leading-relaxed text-slate-400 space-y-1.5">
                <p className="font-semibold text-slate-300">Educational &amp; Strategy Simulation Platform</p>
                <p>
                  StatLoq is an analytics and betting simulation platform for educational and entertainment purposes only. Not a licensed sportsbook. Virtual coins have zero cash value.
                </p>
                <p className="text-slate-500">
                  Responsible gaming: <strong className="text-slate-300">1-800-GAMBLER</strong> ·{' '}
                  <a
                    href="https://www.ncpgambling.org"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#01BDC6] hover:underline"
                  >
                    ncpgambling.org
                  </a>{' '}
                  · &copy; {new Date().getFullYear()} StatLoq
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {showNav && <BetSlip />}
      <ModelUpgradeModal
        isOpen={modelUpgradeOpen}
        onClose={() => setModelUpgradeOpen(false)}
        onUpgrade={() => {
          setModelUpgradeOpen(false);
          setProCheckoutOpen(true);
        }}
      />
      <ProUpgradeModal
        isOpen={proCheckoutOpen}
        onClose={() => setProCheckoutOpen(false)}
      />
    </div>
    </InstallAppProvider>
  );
}