import { ipcRenderer, contextBridge } from 'electron'

// Expose window controls and safe, restricted IPC APIs
contextBridge.exposeInMainWorld('electronAPI', {
  windowControls: (command: 'minimize' | 'maximize' | 'close') => ipcRenderer.send('window-controls', command),
  getSystemStats: () => ipcRenderer.invoke('get-system-stats'),
  saveSystemStats: (stats: any) => ipcRenderer.invoke('save-system-stats', stats),
  loadSettings: () => ipcRenderer.invoke('load-settings'),
  saveSettings: (config: any) => ipcRenderer.invoke('save-settings', config),
  scanGames: () => ipcRenderer.invoke('scan-games'),
  launchGame: (exePath: string) => ipcRenderer.invoke('launch-game', exePath),
  updateHUDConfig: (config: any) => ipcRenderer.send('update-hud-config', config),
  toggleHUD: () => ipcRenderer.send('toggle-hud'),
  onGameFocusChanged: (isActive: boolean, isFocused: boolean, gameTitle?: string, gamePid?: number) => ipcRenderer.send('game-focus-changed', isActive, isFocused, gameTitle, gamePid),
  updateTrayTelemetry: (data: { fps?: number; gpuLoad?: number; gpuTemp?: number; isActive?: boolean }) => ipcRenderer.send('update-tray-telemetry', data),
  moveHUDWindow: (deltaX: number, deltaY: number) => ipcRenderer.send('move-hud-window', deltaX, deltaY),
  selectDirectory: () => ipcRenderer.invoke('select-directory'),
  selectFile: (options?: { title?: string; extensions?: string[] }) => ipcRenderer.invoke('select-file', options),
  getDesktopPath: () => ipcRenderer.invoke('get-desktop-path'),
  createDesktopShortcut: () => ipcRenderer.invoke('create-desktop-shortcut'),
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  openExternal: (url: string) => ipcRenderer.invoke('open-external', url),
  checkElectronUpdates: () => ipcRenderer.send('check-electron-updates'),
  downloadElectronUpdate: () => ipcRenderer.send('download-electron-update'),
  quitAndInstallElectronUpdate: () => ipcRenderer.send('quit-and-install-update'),
  fetchGamingNews: (forceRefresh?: boolean) => ipcRenderer.invoke('fetch-gaming-news', forceRefresh),
  fetchSteamTrending: () => ipcRenderer.invoke('fetch-steam-trending'),
  fetchLauncherTrending: () => ipcRenderer.invoke('fetch-launcher-trending'),
  fetchLocalNode: () => ipcRenderer.invoke('fetch-local-node'),
  searchGamesLive: (query: string) => ipcRenderer.invoke('search-games-live', query),
  getConnectedDisplays: () => ipcRenderer.invoke('get-connected-displays'),
  setProgressBar: (value: number) => ipcRenderer.send('set-progress-bar', value),
  restartBackend: () => ipcRenderer.send('restart-backend'),
  onNetworkStatusChanged: (isOnline: boolean) => ipcRenderer.send('network-status-changed', isOnline),
  toggleOffscreenRendering: (enable: boolean) => ipcRenderer.send('toggle-offscreen-rendering', enable),
  onHUDStatus: (callback: (isVisible: boolean) => void) => {
    const subscription = (_event: any, isVisible: boolean) => callback(isVisible)
    ipcRenderer.on('hud-status', subscription)
    return () => {
      ipcRenderer.off('hud-status', subscription)
    }
  },
  onElectronUpdateStatus: (callback: (event: any, status: any) => void) => {
    const subscription = (event: any, status: any) => callback(event, status)
    ipcRenderer.on('electron-update-status', subscription)
    return () => {
      ipcRenderer.off('electron-update-status', subscription)
    }
  },
  onHUDMoved: (callback: (coords: { x: number; y: number }) => void) => {
    const subscription = (_event: any, coords: any) => callback(coords)
    ipcRenderer.on('hud-moved', subscription)
    return () => {
      ipcRenderer.off('hud-moved', subscription)
    }
  },
  // Called when the native Windows toast notification is clicked (update available).
  // Triggers the React UpdaterModal to open non-disruptively.
  onOpenUpdaterModal: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on('open-updater-modal', subscription)
    return () => {
      ipcRenderer.off('open-updater-modal', subscription)
    }
  },
  // Opens the Changelogs tab in the Updates page (e.g. triggered from version badge click).
  onOpenChangelogsModal: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on('open-changelogs-modal', subscription)
    return () => {
      ipcRenderer.off('open-changelogs-modal', subscription)
    }
  },
  pauseElectronUpdate: () => ipcRenderer.send('pause-electron-update'),
  cancelElectronUpdate: () => ipcRenderer.send('cancel-electron-update'),
  setGamingActive: (isActive: boolean) => ipcRenderer.send('set-gaming-active', isActive),
  rollbackElectronUpdate: () => ipcRenderer.invoke('rollback-electron-update'),
  getElectronUpdateState: () => ipcRenderer.invoke('get-electron-update-state'),
  checkRollbackBackup: () => ipcRenderer.invoke('check-rollback-backup'),
  getReleaseStability: (version?: string) => ipcRenderer.invoke('get-release-stability', version),
  auditPreflightRisks: () => ipcRenderer.invoke('audit-preflight-risks'),
  markReleaseUnstable: () => ipcRenderer.invoke('mark-release-unstable'),
  onReleaseStabilityStatus: (callback: (status: any) => void) => {
    const subscription = (_event: any, status: any) => callback(status);
    ipcRenderer.on('release-stability-status', subscription);
    return () => {
      ipcRenderer.off('release-stability-status', subscription);
    }
  },
  onRuntimeAnomaly: (callback: (event: any, payload: any) => void) => {
    const subscription = (event: any, payload: any) => callback(event, payload);
    ipcRenderer.on('runtime-anomaly-detected', subscription);
    return () => {
      ipcRenderer.off('runtime-anomaly-detected', subscription);
    }
  },
  onOpenDashboard: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on('open-dashboard', subscription)
    return () => {
      ipcRenderer.off('open-dashboard', subscription)
    }
  },
  onToggleAgenticHotkey: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on('toggle-agentic-hotkey', subscription)
    return () => {
      ipcRenderer.off('toggle-agentic-hotkey', subscription)
    }
  },
  onTakeScreenshotHotkey: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on('take-screenshot-hotkey', subscription)
    return () => {
      ipcRenderer.off('take-screenshot-hotkey', subscription)
    }
  },
  onToggleBenchmarkHotkey: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on('toggle-benchmark-hotkey', subscription)
    return () => {
      ipcRenderer.off('toggle-benchmark-hotkey', subscription)
    }
  },
  onToggleRecordingHotkey: (callback: () => void) => {
    const subscription = () => callback()
    ipcRenderer.on('toggle-recording-hotkey', subscription)
    return () => {
      ipcRenderer.off('toggle-recording-hotkey', subscription)
    }
  },
  captureDesktopScreenshot: () => ipcRenderer.invoke('capture-desktop-screenshot'),
  exitAuthToApp: () => ipcRenderer.send('exit-auth-to-app'),
  openAuthPopup: (params: { strategy: string; mode?: 'login' | 'signup' | 'switch' | 'link' }) => ipcRenderer.invoke('open-auth-popup', params),
  openBrowserAuth: (params?: { strategy?: string; mode?: 'login' | 'signup' | 'switch' | 'link'; reason?: string }) => ipcRenderer.invoke('open-browser-auth', params),
  isAuthPopup: process.argv.includes('--is-auth-popup'),
  openAuthPopupUrl: (url: string) => ipcRenderer.invoke('open-auth-popup-url', url),
  notifyAuthSuccess: (data?: any) => ipcRenderer.send('notify-auth-success', data),
  closeAuthPopup: () => ipcRenderer.send('close-auth-popup'),
  onBrowserAuthStarted: (callback: (data: any) => void) => {
    const subscription = (_event: any, data: any) => callback(data);
    ipcRenderer.on('browser-auth-started', subscription);
    return () => {
      ipcRenderer.off('browser-auth-started', subscription);
    };
  },
  onAuthCompleted: (callback: (payload?: any) => void) => {
    const subscription = (_event: any, payload?: any) => callback(payload);
    ipcRenderer.on('auth-completed', subscription);
    return () => {
      ipcRenderer.off('auth-completed', subscription);
    };
  },
  onAuthPopupClosed: (callback: () => void) => {
    const subscription = () => callback();
    ipcRenderer.on('auth-popup-closed', subscription);
    return () => {
      ipcRenderer.off('auth-popup-closed', subscription);
    };
  },
  clearAuth: () => ipcRenderer.invoke('clear-auth'),
  onAuthCleared: (callback: () => void) => {
    const subscription = () => callback();
    ipcRenderer.on('auth-cleared', subscription);
    return () => {
      ipcRenderer.off('auth-cleared', subscription);
    };
  },
})

// Listen for custom window control events dispatched by injected auth exit bars on external pages
try {
  const g = globalThis as any;
  if (typeof g.addEventListener === 'function') {
    g.addEventListener('mc-auth-window-control', (event: any) => {
      const cmd = event.detail?.command;
      if (cmd === 'minimize' || cmd === 'maximize' || cmd === 'close') {
        ipcRenderer.send('window-controls', cmd);
      } else if (cmd === 'exit') {
        ipcRenderer.send('exit-auth-to-app');
      }
    });
  }
} catch (_) { }
