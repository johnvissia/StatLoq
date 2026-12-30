'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';

const DISMISS_KEY = 'statloq_install_banner_dismissed';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstallAppContextValue {
  ready: boolean;
  isStandalone: boolean;
  isIOS: boolean;
  isIOSChrome: boolean;
  hasNativePrompt: boolean;
  triggerInstall: () => Promise<void>;
  openGuide: () => void;
}

const InstallAppContext = createContext<InstallAppContextValue>({
  ready: false,
  isStandalone: false,
  isIOS: false,
  isIOSChrome: false,
  hasNativePrompt: false,
  triggerInstall: async () => {},
  openGuide: () => {},
});

export function useInstallApp() {
  return useContext(InstallAppContext);
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function detectIOS(): { isIOS: boolean; isIOSChrome: boolean } {
  if (typeof navigator === 'undefined') return { isIOS: false, isIOSChrome: false };
  const ua = navigator.userAgent || '';
  const isIOSDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isChrome = /CriOS/.test(ua);
  return { isIOS: isIOSDevice, isIOSChrome: isIOSDevice && isChrome };
}

export function InstallAppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isIOSChrome, setIsIOSChrome] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    setIsStandalone(detectStandalone());
    const iosInfo = detectIOS();
    setIsIOS(iosInfo.isIOS);
    setIsIOSChrome(iosInfo.isIOSChrome);
    setReady(true);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
      setGuideOpen(false);
    };

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsStandalone(true);
        setGuideOpen(false);
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  useEffect(() => {
    if (!guideOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGuideOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [guideOpen]);

  const triggerInstall = useCallback(async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredPrompt(null);
        }
        return;
      } catch {
        // Fall through to manual instructions modal
      }
    }
    setGuideOpen(true);
  }, [deferredPrompt]);

  const openGuide = useCallback(() => setGuideOpen(true), []);

  return (
    <InstallAppContext.Provider
      value={{
        ready,
        isStandalone,
        isIOS,
        isIOSChrome,
        hasNativePrompt: Boolean(deferredPrompt),
        triggerInstall,
        openGuide,
      }}
    >
      {children}

      {guideOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install StatLoq app"
        >
          <button
            type="button"
            aria-label="Close install instructions"
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setGuideOpen(false)}
          />
          <div className="relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-800 bg-slate-950 px-5 pt-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] sm:p-6 shadow-2xl">
            <div className="sm:hidden mx-auto mb-3 h-1 w-10 rounded-full bg-slate-700" />
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/apple-touch-icon.png"
                  alt="StatLoq app icon"
                  className="h-12 w-12 rounded-xl border border-slate-800 shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-white leading-tight">
                    Install StatLoq App
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Add to your home screen for full-screen access
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-2.5 text-sm text-slate-200">
                <div className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#01BDC6]/15 text-[#01BDC6] text-xs font-bold">
                    1
                  </span>
                  <div className="min-w-0 leading-snug">
                    Tap the{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-white">
                      <Share className="h-3.5 w-3.5 text-[#01BDC6]" /> Share
                    </span>{' '}
                    button {isIOSChrome ? 'in the top-right address bar.' : 'at the bottom of Safari.'}
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#01BDC6]/15 text-[#01BDC6] text-xs font-bold">
                    2
                  </span>
                  <div className="min-w-0 leading-snug">
                    Scroll down and tap{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-white">
                      <PlusSquare className="h-3.5 w-3.5 text-[#01BDC6]" /> Add to Home Screen
                    </span>
                    .
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#01BDC6]/15 text-[#01BDC6] text-xs font-bold">
                    3
                  </span>
                  <div className="min-w-0 leading-snug">
                    Tap <span className="font-semibold text-white">Add</span> in the top-right corner. StatLoq will appear on your iPhone home screen like an app.
                  </div>
                </div>

                <p className="text-[11px] text-slate-400 pt-1 px-0.5 leading-relaxed">
                  Tip: Open <span className="text-slate-200 font-medium">statloq.com</span> in Safari or Chrome directly (not inside a text/social app preview).
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 text-sm text-slate-200">
                <div className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#01BDC6]/15 text-[#01BDC6] text-xs font-bold">
                    1
                  </span>
                  <div className="min-w-0 leading-snug">
                    <span className="font-semibold text-white">Android (Chrome):</span> Tap{' '}
                    <MoreVertical className="inline h-3.5 w-3.5 text-[#01BDC6]" /> →{' '}
                    <span className="font-semibold text-white">Install app</span>.
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#01BDC6]/15 text-[#01BDC6] text-xs font-bold">
                    2
                  </span>
                  <div className="min-w-0 leading-snug">
                    <span className="font-semibold text-white">iPhone / iPad:</span> Open in Safari, tap{' '}
                    <Share className="inline h-3.5 w-3.5 text-[#01BDC6]" />{' '}
                    <span className="font-semibold text-white">Share</span> →{' '}
                    <span className="font-semibold text-white">Add to Home Screen</span>.
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#01BDC6]/15 text-[#01BDC6] text-xs font-bold">
                    3
                  </span>
                  <div className="min-w-0 leading-snug">
                    <span className="font-semibold text-white">Desktop (Chrome / Edge):</span> Click the{' '}
                    <Download className="inline h-3.5 w-3.5 text-[#01BDC6]" /> install icon in the address bar.
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="mt-4 w-full h-10 rounded-xl bg-[#01BDC6] hover:bg-[#00a8b0] text-slate-950 font-semibold text-sm transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </InstallAppContext.Provider>
  );
}

export function InstallAppBanner() {
  const { ready, isStandalone, triggerInstall } = useInstallApp();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) === '1');
    } catch {
      setDismissed(false);
    }
  }, []);

  if (!ready || isStandalone || dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div className="md:hidden mb-4 flex items-center justify-between gap-2.5 rounded-xl border border-[#01BDC6]/25 bg-[#01BDC6]/[0.06] px-3 py-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <img
          src="/apple-touch-icon.png"
          alt="StatLoq"
          className="h-9 w-9 rounded-lg border border-slate-800 shrink-0"
        />
        <div className="min-w-0">
          <p className="text-xs font-bold text-white leading-tight truncate">
            Get the StatLoq App
          </p>
          <p className="text-[11px] text-slate-400 leading-tight truncate">
            Add to your Home Screen
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void triggerInstall()}
          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#01BDC6] hover:bg-[#00a8b0] text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
        >
          <Smartphone className="h-3.5 w-3.5" />
          Install
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss install app banner"
          className="h-7 w-7 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
