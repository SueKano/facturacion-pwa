import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  for (const callback of subscribers) {
    callback();
  }
}

export function checkIsInstalledPwa(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMedia = window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    'standalone' in window.navigator &&
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
  return standaloneMedia || iosStandalone;
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifySubscribers();
  });
}

export function usePwaInstall() {
  const [canInstallPrompt, setCanInstallPrompt] = useState<boolean>(
    Boolean(deferredPrompt)
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(checkIsInstalledPwa);

  useEffect(() => {
    const syncState = () => {
      setCanInstallPrompt(Boolean(deferredPrompt));
      setIsInstalled(checkIsInstalledPwa());
    };

    subscribers.add(syncState);
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    mediaQuery.addEventListener('change', syncState);

    return () => {
      subscribers.delete(syncState);
      mediaQuery.removeEventListener('change', syncState);
    };
  }, []);

  const triggerInstall = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      deferredPrompt = null;
      notifySubscribers();
      return true;
    }
    return false;
  };

  return {
    canInstallPrompt: canInstallPrompt && !isInstalled,
    isInstalled,
    triggerInstall
  };
}
