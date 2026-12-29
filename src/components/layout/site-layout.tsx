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
  Gamepad2,
  Settings,
  User as UserIcon,
  CalendarDays,
  Flame,
  Zap,
  ReceiptText,
  Menu,
  BarChart3,
  Cpu,
  TrendingUp,
  X,
  Shield,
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
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { BetSlip } from '@/components/dashboard/BetSlip';
import { ModelUpgradeModal } from '@/components/shared/ModelUpgradeModal';
import { ProUpgradeModal } from '@/components/dashboard/ProUpgradeModal';
import { TabInstructionBanner } from '@/components/shared/TabInstructionBanner';
import { VerifyEmailBanner } from '@/components/shared/VerifyEmailBanner';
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

export function SiteLayout({ children }: { children: React.ReactNode }) {
  const { user, isUserLoading } = useUser();
  const { isRealMoneyMode, toggleRealMoneyMode } = useAppMode();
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

  const isMoreRouteActive =
    pathname === '/teams' ||
    pathname === '/model' ||
    pathname === '/soccer-cl' ||
    pathname === '/soccer-pl' ||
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
        <div className="fixed top-0 left-0 right-0 z-[100] h-6 bg-emerald-500/10 backdrop-blur-sm pointer-events-none flex items-center justify-center overflow-hidden border-b border-emerald-500/20">
          <div className="flex animate-[slide_10s_linear_infinite] whitespace-nowrap text-[10px] font-bold tracking-[0.2em] text-emerald-400/60 uppercase">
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
            "sticky top-0 z-30 w-full border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-xl transition-all duration-300",
            isRealMoneyMode && "mt-6 border-emerald-500/20 shadow-[0_4px_20px_-4px_rgba(16,185,129,0.1)]"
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
            <div className="flex-shrink-0 flex items-center gap-2 md:gap-3 ml-auto pl-1 md:pl-3 bg-slate-950 z-20">
              {/* ── Real Money Mode Toggle Switch (Brought Back in a Sleek Pill) ── */}
              <div
                className="flex items-center gap-1.5 md:gap-2 bg-slate-900/80 border border-slate-800 px-2 md:px-3 py-1 rounded-full shadow-inner"
                title={`Real Money Mode: ${isRealMoneyMode ? 'Active (Live)' : 'Off (Simulation Mode)'}`}
              >
                <div
                  className={cn(
                    "flex items-center gap-1.5 text-xs font-semibold transition-colors",
                    !isRealMoneyMode ? "text-brand-400 font-bold" : "text-slate-500"
                  )}
                >
                  <Gamepad2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sim</span>
                </div>

                <Switch
                  checked={isRealMoneyMode}
                  onCheckedChange={toggleRealMoneyMode}
                  className={cn(
                    "data-[state=checked]:bg-emerald-500",
                    "data-[state=unchecked]:bg-brand-500",
                    "cursor-pointer"
                  )}
                  aria-label="Toggle Real Money Mode"
                />

                <div
                  className={cn(
                    "flex items-center gap-1.5 text-xs font-semibold transition-colors",
                    isRealMoneyMode ? "text-emerald-400 font-bold" : "text-slate-500"
                  )}
                >
                  <Wallet className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Live</span>
                </div>
              </div>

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
      {showNav && (
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-800/90 bg-slate-950/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-5 h-16">
            {[
              { href: '/dashboard', label: 'Games', icon: CalendarDays, active: pathname === '/dashboard', duotone: false },
              { href: '/player-props', label: 'Props', icon: Flame, active: pathname === '/player-props', duotone: true },
              { href: '/parlay-builder', label: 'Parlays', icon: Zap, active: pathname === '/parlay-builder', duotone: true },
              { href: '/my-picks', label: 'Picks', icon: ReceiptText, active: pathname === '/my-picks', duotone: true },
            ].map(item => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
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
                        'absolute top-0 inset-x-4 h-[2px] rounded-full',
                        isRealMoneyMode ? 'bg-emerald-400' : 'bg-teal-400'
                      )}
                    />
                  )}
                  <Icon
                    strokeWidth={2.2}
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
                    'absolute top-0 inset-x-4 h-[2px] rounded-full',
                    isRealMoneyMode ? 'bg-emerald-400' : 'bg-teal-400'
                  )}
                />
              )}
              <Menu strokeWidth={2.2} className="h-5 w-5" />
              <span>More</span>
            </button>
          </div>
        </nav>
      )}

      {/* ── Mobile "More" Drawer Sheet (Hidden on desktop md+) ── */}
      {showNav && mobileMoreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="More menu"
        >
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileMoreOpen(false)}
          />
          <div className="relative rounded-t-2xl border-t border-slate-800 bg-slate-950 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] shadow-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-700" />
            <div className="flex items-center justify-between mb-3 px-1">
              <span className="text-sm font-bold text-white">More</span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800"
                aria-label="Close more menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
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
                  'flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-3 text-sm font-medium',
                  pathname === '/model' || pathname === '/soccer-cl' || pathname === '/soccer-pl'
                    ? 'border-[#01BDC6]/50 text-white'
                    : 'text-slate-200'
                )}
              >
                <Cpu className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className="truncate">Models</span>
                {!isProUser && <Lock className="ml-auto h-3.5 w-3.5 text-emerald-400/90 shrink-0" />}
              </Link>

              <Link
                href="/stats"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-3 text-sm font-medium',
                  pathname === '/stats' ? 'border-[#01BDC6]/50 text-white' : 'text-slate-200'
                )}
              >
                <BarChart3 className="h-4 w-4 text-sky-400 shrink-0" />
                <span className="truncate">My Stats</span>
              </Link>

              <Link
                href="/teams"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-3 text-sm font-medium',
                  pathname === '/teams' ? 'border-[#01BDC6]/50 text-white' : 'text-slate-200'
                )}
              >
                <Shield className="h-4 w-4 text-slate-300 shrink-0" />
                <span className="truncate">Teams</span>
              </Link>

              {isProUser && (
                <Link
                  href="/accuracy"
                  onClick={() => setMobileMoreOpen(false)}
                  className={cn(
                    'flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-3 text-sm font-medium',
                    pathname === '/accuracy' ? 'border-[#01BDC6]/50 text-white' : 'text-slate-200'
                  )}
                >
                  <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span className="truncate">Track Record</span>
                </Link>
              )}

              <Link
                href="/store"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-3 text-sm font-medium',
                  pathname === '/store' ? 'border-[#01BDC6]/50 text-white' : 'text-slate-200'
                )}
              >
                <ShoppingCart className="h-4 w-4 text-amber-400 shrink-0" />
                <span className="truncate">Store</span>
              </Link>

              <Link
                href="/coaching"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-3 text-sm font-medium',
                  pathname === '/coaching' ? 'border-[#01BDC6]/50 text-white' : 'text-slate-200'
                )}
              >
                <GraduationCap className="h-4 w-4 text-indigo-400 shrink-0" />
                <span className="truncate">Coaching</span>
              </Link>

              <Link
                href="/settings"
                onClick={() => setMobileMoreOpen(false)}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-3 text-sm font-medium',
                  pathname === '/settings' ? 'border-[#01BDC6]/50 text-white' : 'text-slate-200'
                )}
              >
                <Settings className="h-4 w-4 text-slate-400 shrink-0" />
                <span className="truncate">Settings</span>
              </Link>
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
  );
}