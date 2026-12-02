export { };

declare global {
  interface Window {
    electronAPI?: {
      windowControls: (command: 'minimize' | 'maximize' | 'close') => void;
      getSystemStats: () => Promise<any>;
      saveSystemStats?: (stats: any) => Promise<boolean>;
      loadSettings: () => Promise<any>;
      saveSettings: (config: any) => Promise<boolean>;
      scanGames: () => Promise<any[]>;
      launchGame: (exePath: string) => Promise<{ success: boolean; error: string | null }>;
      updateHUDConfig: (config: any) => void;
      toggleHUD: () => void;
      selectDirectory: () => Promise<string | null>;
      selectFile?: (options?: { title?: string; extensions?: string[] }) => Promise<string | null>;
      getDesktopPath: () => Promise<string | null>;
      onGameFocusChanged?: (isActive: boolean, isFocused: boolean, gameTitle?: string, gamePid?: number) => void;
      updateTrayTelemetry?: (data: { fps?: number; gpuLoad?: number; gpuTemp?: number; isActive?: boolean }) => void;
      moveHUDWindow?: (deltaX: number, deltaY: number) => void;
      getConnectedDisplays?: () => Promise<Array<{ id: number; label: string; bounds: { x: number; y: number; width: number; height: number }; isPrimary: boolean }>>;
      onHUDMoved?: (callback: (coords: { x: number; y: number }) => void) => () => void;
      getAppVersion?: () => Promise<string>;
      checkElectronUpdates?: () => void;
      downloadElectronUpdate?: () => void;
      quitAndInstallElectronUpdate?: () => void;
      fetchGamingNews?: (forceRefresh?: boolean) => Promise<{ success: boolean; items: any[]; totalItems: number }>;
      fetchSteamTrending?: () => Promise<{ success: boolean; games: any[] }>;
      fetchLauncherTrending?: () => Promise<{ success: boolean; games: any[] }>;
      fetchLocalNode?: () => Promise<{ success: boolean; node?: any; error?: string }>;
      searchGamesLive?: (query: string) => Promise<{ success: boolean; games: any[] }>;
      openExternal?: (url: string) => Promise<{ success: boolean; error?: string }>;
      onElectronUpdateStatus?: (callback: (event: any, status: any) => void) => () => void;
      setProgressBar?: (value: number) => void;
      onNetworkStatusChanged?: (isOnline: boolean) => void;
      toggleOffscreenRendering?: (enable: boolean) => void;
      onHUDStatus?: (callback: (isVisible: boolean) => void) => () => void;
      cancelElectronUpdate?: () => void;
      rollbackElectronUpdate?: () => Promise<{ success: boolean; error?: string }>;
      getElectronUpdateState?: () => Promise<any>;
      getReleaseStability?: (version?: string) => Promise<any>;
      auditPreflightRisks?: () => Promise<{ safe: boolean; warnings: string[]; errors: string[] }>;
      markReleaseUnstable?: () => Promise<boolean>;
      onReleaseStabilityStatus?: (callback: (status: any) => void) => () => void;
      onRuntimeAnomaly?: (callback: (event: any, payload: any) => void) => () => void;
      onOpenDashboard?: (callback: () => void) => () => void;
      onToggleAgenticHotkey?: (callback: () => void) => () => void;
      onTakeScreenshotHotkey?: (callback: () => void) => () => void;
      onToggleBenchmarkHotkey?: (callback: () => void) => () => void;
      captureDesktopScreenshot?: () => Promise<{ success: boolean; file_name?: string; file_path?: string; size_kb?: number; created_at?: number; width?: number; height?: number; error?: string }>;
      isAuthPopup?: boolean;
      openAuthPopup?: (params: { strategy: string; mode?: 'login' | 'signup' | 'switch' | 'link' }) => Promise<{ success: boolean; error?: string }>;
      openAuthPopupUrl?: (url: string) => Promise<{ success: boolean; error?: string }>;
      openBrowserAuth?: (params?: { strategy?: string; mode?: 'login' | 'signup' | 'switch' | 'link'; reason?: string }) => Promise<{ success: boolean; error?: string; url?: string }>;
      onBrowserAuthStarted?: (callback: (data: any) => void) => () => void;
      notifyAuthSuccess?: (payload?: any) => void;
      closeAuthPopup?: () => void;
      onAuthCompleted?: (callback: (payload?: any) => void) => () => void;
      onAuthPopupClosed?: (callback: () => void) => () => void;
      clearAuth?: () => Promise<{ success: boolean }>;
      onAuthCleared?: (callback: () => void) => () => void;
    };
  }
}
