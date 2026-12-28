declare module 'virtual:pwa-register' {
  export interface RegisterSWOptions {
    immediate?: boolean;
    onNeedRefresh?: () => void;
    onOfflineReady?: () => void;
    onRegistered?: (registration: ServiceWorkerRegistration | undefined) => void;
    onRegisteredSW?: (swScriptUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
    onRegisterError?: (error: unknown) => void;
  }

  export function registerSW(options?: RegisterSWOptions): (reloadPage?: boolean) => Promise<void>;
}

interface Window {
  toggleSidebar?: (forceOpen?: boolean) => void;
  signOutApp?: () => Promise<void> | void;
  forceSyncNow?: () => Promise<void> | void;
  navigateFromMenu?: (pageId: string) => Promise<void> | void;
  navigate?: (pageId: string, options?: { historyMode?: 'push' | 'replace' | 'none' }) => Promise<void>;
  openBoxScore?: (matchId: string) => Promise<void> | void;
  showPlayerStats?: (playerId: string) => Promise<void> | void;
  _modalConfirm?: (() => void) | null;
}
