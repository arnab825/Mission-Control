import React, { useEffect, useRef } from 'react';
import { 
  Sparkles, 
  RefreshCw, 
  Download, 
  History, 
  CheckCircle2, 
  AlertTriangle,
  Cpu,
  ChevronDown,
  ChevronRight,
  Send,
  Tag,
  PackageCheck,
  PlusCircle,
  Wrench,
  Trash2,
} from 'lucide-react';
import type { TelemetryState } from '../types/telemetry';
import { ReportGlitchModal } from '../components/ReportGlitchModal';
import { UpdateSetupModal } from '../components/UpdateSetupModal';

interface UpdatesPageProps {
  state: TelemetryState | null;
  sendCommand: (type: string, payload?: any) => void;
  defaultTab?: 'check' | 'rollback' | 'changelogs';
}

const compareSemVer = (a: string, b: string): number => {
  const cleanA = a.replace(/^v/, '');
  const cleanB = b.replace(/^v/, '');
  const pa = cleanA.split('.').map(Number);
  const pb = cleanB.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na < nb) return -1;
    if (na > nb) return 1;
  }
  return 0;
};

type NativeUpdateState = {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'paused' | 'up-to-date' | 'downloaded' | 'installed' | 'error' | 'not-supported' | 'cancelled';
  version?: string;
  date?: string;
  notes?: string;
  message?: string;
  percent?: number;
};

// Module-level cache so navigating away from Updates and switching back never loses current/next release state
let cachedNativeUpdate: NativeUpdateState | null = null;
let cachedElectronVersion = '';
let cachedUpdateState: any = null;
let cachedChangelogsData: any = null;

export const UpdatesPage: React.FC<UpdatesPageProps> = ({ 
  state, 
  sendCommand,
  defaultTab = 'check'
}) => {
  const [activeTab, setActiveTab] = React.useState<'check' | 'rollback' | 'changelogs'>(defaultTab);
  const [expandedVersions, setExpandedVersions] = React.useState<Record<string, boolean>>({});
  const logEndRef = useRef<HTMLDivElement>(null);
  const [nativeUpdate, setNativeUpdate] = React.useState<NativeUpdateState>(() => cachedNativeUpdate || { status: 'idle' });
  const [isManualChecking, setIsManualChecking] = React.useState(false);
  const [toastMessage, setToastMessage] = React.useState<string | null>(null);
  const manualCheckStatusRef = useRef<'idle' | 'checking'>('idle');
  const [rollbackInfo, setRollbackInfo] = React.useState<{ exists: boolean; version?: string } | null>(null);
  const [rollbackConfirm, setRollbackConfirm] = React.useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = React.useState(false);
  const [electronVersion, setElectronVersion] = React.useState<string>(() => cachedElectronVersion);
  const [releaseHealth, setReleaseHealth] = React.useState<{ status?: string; stable?: boolean; crashes?: number; crashCount?: number } | null>(null);
  const [preflightRisks, setPreflightRisks] = React.useState<{ riskLevel: string; warnings: string[] } | null>(null);
  const [isSetupModalOpen, setIsSetupModalOpen] = React.useState(false);
  const [setupModalMode, setSetupModalMode] = React.useState<'install' | 'rollback'>('install');

  useEffect(() => {
    if (window.electronAPI?.getAppVersion) {
      window.electronAPI.getAppVersion().then((v: string) => {
        if (v) {
          cachedElectronVersion = v;
          setElectronVersion(v);
        }
      }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (nativeUpdate && nativeUpdate.status !== 'idle') {
      cachedNativeUpdate = nativeUpdate;
    } else if (nativeUpdate?.status === 'idle') {
      cachedNativeUpdate = null;
    }
  }, [nativeUpdate]);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    sendCommand('get_changelogs');
    if (activeTab === 'check') {
      sendCommand('check_updates');
      // Load persisted update state (pause/resume + available/up-to-date support)
      if (window.electronAPI?.getElectronUpdateState) {
        window.electronAPI.getElectronUpdateState().then((savedState: any) => {
          const RESTORABLE_STATUSES = new Set(['downloading', 'paused', 'available', 'downloaded', 'up-to-date']);
          if (savedState && savedState.status && RESTORABLE_STATUSES.has(savedState.status)) {
            cachedNativeUpdate = savedState;
            setNativeUpdate(savedState);
          } else {
            window.electronAPI?.checkElectronUpdates?.();
          }
        });
      } else {
        window.electronAPI?.checkElectronUpdates?.();
      }
      // Check if a rollback backup exists
      if ((window.electronAPI as any)?.checkRollbackBackup) {
        (window.electronAPI as any).checkRollbackBackup().then((info: any) => {
          setRollbackInfo(info);
        }).catch(() => {});
      }
    }
  }, [activeTab]);

  if (state?.update_state && state.update_state.status && state.update_state.status !== 'idle') {
    cachedUpdateState = state.update_state;
  }
  if (state?.changelogs) {
    cachedChangelogsData = state.changelogs;
  }

  const updateState = (state?.update_state && state.update_state.status !== 'idle' ? state.update_state : cachedUpdateState) || state?.update_state || { status: 'idle' };
  const installState = state?.update_install_state;
  const changelogsData = state?.changelogs || cachedChangelogsData;

  useEffect(() => {
    if (window.electronAPI?.onElectronUpdateStatus) {
      const cleanup = window.electronAPI.onElectronUpdateStatus((_event, data) => {
        console.log('[React NativeUpdate] Received event data:', data);
        if (data) {
          // Don't let electron-updater's stale 'up-to-date' override the UI
          // when the Python backend already confirmed a newer version is available.
          if (data.status === 'up-to-date' && updateState?.status === 'available') {
            console.log('[React NativeUpdate] Ignoring native up-to-date — backend confirmed update available.');
            return;
          }
          // First boot after a successful upgrade: refresh the displayed version
          // and show a toast so the user sees the new version number immediately.
          if (data.status === 'installed' && data.version) {
            setElectronVersion(data.version);
            setToastMessage(`\u2713 Successfully updated to v${data.version}`);
            setNativeUpdate({ status: 'idle' });
            return;
          }
          setNativeUpdate(data);
          if (data.status === 'downloaded') {
            setSetupModalMode('install');
            setIsSetupModalOpen(true);
          }
        }
      });
      return () => {
        cleanup();
      };
    }
  }, [updateState?.status]);


  useEffect(() => {
    if (changelogsData?.changelog && changelogsData.changelog.length > 0) {
      const firstVer = changelogsData.changelog[0].version;
      setExpandedVersions(prev => {
        if (Object.keys(prev).length === 0) {
          return { [firstVer]: true };
        }
        return prev;
      });
    }
  }, [changelogsData]);

  const toggleVersion = (version: string) => {
    setExpandedVersions(prev => ({
      ...prev,
      [version]: !prev[version]
    }));
  };
  
  // Auto scroll terminal logs
  useEffect(() => {
    if (installState?.step) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [installState?.step]);

  useEffect(() => {
    if (isManualChecking) {
      if (updateState?.status === 'checking') {
        manualCheckStatusRef.current = 'checking';
      }
      if (manualCheckStatusRef.current === 'checking') {
        if (updateState?.status === 'up_to_date') {
          setToastMessage("Mission Control is already up to date!");
          setIsManualChecking(false);
          manualCheckStatusRef.current = 'idle';
        } else if (updateState?.status === 'available') {
          setToastMessage("New update is available for download!");
          setIsManualChecking(false);
          manualCheckStatusRef.current = 'idle';
        } else if (updateState?.status === 'failed') {
          setToastMessage("Update check failed: " + (updateState.reason || 'Network error'));
          setIsManualChecking(false);
          manualCheckStatusRef.current = 'idle';
        }
      }
    }
  }, [updateState?.status, isManualChecking]);

  useEffect(() => {
    if (isManualChecking) {
      const timer = setTimeout(() => {
        if (isManualChecking) {
          setIsManualChecking(false);
          manualCheckStatusRef.current = 'idle';
          setToastMessage("Update check completed.");
        }
      }, 10000);
      return () => clearTimeout(timer);
    }
  }, [isManualChecking]);

  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => {
        setToastMessage(null);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  useEffect(() => {
    if (installState?.status === 'success') {
      const timer = setTimeout(() => {
        window.location.reload();
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [installState?.status]);

  const currentVersion = (electronVersion || state?.version || '---').replace(/^v/i, '');

  const getReleaseHighlightsForVersion = (version: string) => {
    if (!version || version === '---') return null;
    const cleanTarget = version.replace(/^v/i, '').trim();
    let match = null;

    if (updateState?.changelog && Array.isArray(updateState.changelog)) {
      match = updateState.changelog.find((log: any) => log?.version && log.version.replace(/^v/i, '').trim() === cleanTarget);
    }
    if (!match && changelogsData?.changelog && Array.isArray(changelogsData.changelog)) {
      match = changelogsData.changelog.find((log: any) => log?.version && log.version.replace(/^v/i, '').trim() === cleanTarget);
    }
    // Fallback: use top changelog entry if version string matching fails
    if (!match) {
      const topLog = updateState?.changelog?.[0] || changelogsData?.changelog?.[0];
      if (topLog && topLog.highlights) {
        match = topLog;
      }
    }
    if (match) {
      // Ensure if highlights is a single string with semicolons/newlines, it gets split into separate bullet points
      if (Array.isArray(match.highlights)) {
        const splitHighlights: string[] = [];
        match.highlights.forEach((h: string) => {
          h.split(/;|\n|\|/).forEach(part => {
            const trimmed = part.trim();
            if (trimmed) splitHighlights.push(trimmed);
          });
        });
        return { ...match, highlights: splitHighlights };
      }
      return match;
    }
    const rawNotes = updateState?.notes || nativeUpdate?.notes;
    if (rawNotes) {
      const splitNotes = String(rawNotes).split(/;|\n|\||\*|-/).map((s: string) => s.trim()).filter(Boolean);
      if (splitNotes.length > 0) {
        return { version, highlights: splitNotes };
      }
    }
    return null;
  };

  const rawTargetVersion = nativeUpdate?.version || updateState?.latest_version || (changelogsData?.changelog?.[0]?.version);
  const targetVersion = rawTargetVersion ? rawTargetVersion.replace(/^v/i, '') : currentVersion;

  useEffect(() => {
    if (targetVersion && targetVersion !== currentVersion) {
      if ((window.electronAPI as any)?.getReleaseStability) {
        (window.electronAPI as any).getReleaseStability(`v${targetVersion}`).then((health: any) => {
          setReleaseHealth(health);
        }).catch(() => {});
      }
      if ((window.electronAPI as any)?.auditPreflightRisks) {
        (window.electronAPI as any).auditPreflightRisks(`v${targetVersion}`).then((risks: any) => {
          setPreflightRisks(risks);
        }).catch(() => {});
      }
    } else {
      setReleaseHealth(null);
      setPreflightRisks(null);
    }
  }, [targetVersion, currentVersion]);

  const isNativeStale = Boolean(
    nativeUpdate?.status === 'downloaded' &&
    nativeUpdate?.version &&
    targetVersion &&
    compareSemVer(targetVersion, nativeUpdate.version) > 0
  );

  return (
    <div className="flex-1 flex flex-col h-full bg-zinc-950 overflow-hidden relative font-['Inter',system-ui,sans-serif]">
      {/* Animated Background Highlights */}
      <div className="absolute -top-40 -left-40 w-80 h-80 bg-neon-green/10 rounded-full blur-[100px] pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-80 h-80 bg-purple-500/10 rounded-full blur-[100px] pointer-events-none" />

      {/* Page Header */}
      <div className="relative z-10 flex items-center justify-between px-6 sm:px-8 py-5 border-b border-white/5 bg-zinc-950/60 shrink-0">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-neon-green/10 border border-neon-green/25 text-neon-green flex items-center justify-center shrink-0">
            <RefreshCw className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black tracking-widest uppercase text-white">Updates &amp; Patch Notes</h3>
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Mission Control Engine</p>
          </div>
        </div>
      </div>

        {/* Tab Navigation */}
        <div className="relative z-10 flex border-b border-white/5 bg-zinc-950/40 shrink-0">
          <button aria-label="button" type="button"
            onClick={() => {
              setActiveTab('check');
              sendCommand('check_updates');
            }}
            className={`flex-1 py-3 text-center text-[10px] font-black uppercase tracking-widest border-r border-b-2 transition-all ${
              activeTab === 'check' 
                ? 'border-r-white/5 border-b-neon-green text-neon-green bg-neon-green/2' 
                : 'border-r-white/5 border-b-transparent text-zinc-500 hover:text-zinc-300 hover:bg-white/1'
            }`}
          >
            <span className="flex items-center justify-center gap-2">
              <Sparkles className="w-3.5 h-3.5" />
              Intelligence Core Check
            </span>
          </button>
          
          <button aria-label="button" type="button"
            onClick={() => {
              setActiveTab('rollback');
            }}
            className={`flex-1 py-3 text-center text-[10px] font-black uppercase tracking-widest border-r border-b-2 transition-all ${
              activeTab === 'rollback' 
                ? 'border-r-white/5 border-b-amber-500 text-amber-500 bg-amber-500/5' 
                : 'border-r-white/5 border-b-transparent text-zinc-500 hover:text-zinc-300 hover:bg-white/1'
            }`}
          >
            <span className="flex items-center justify-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5" />
              Uninstall / Rollback
            </span>
          </button>
          
          <button aria-label="button" type="button"
            onClick={() => {
              setActiveTab('changelogs');
              sendCommand('get_changelogs');
            }}
            className={`flex-1 py-3 text-center text-[10px] font-black uppercase tracking-widest border-b-2 transition-all ${
              activeTab === 'changelogs'
                ? 'border-neon-green text-neon-green bg-neon-green/2'
                : 'border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-white/1'
            }`}
          >
            <span className="flex items-center justify-center gap-2">
              <History className="w-3.5 h-3.5" />
              Neural Patch Notes
            </span>
          </button>
        </div>

        {/* Scrollable Content Workspace */}
        <div className="relative z-10 flex-1 overflow-y-auto p-4 sm:p-8 custom-scrollbar">
          
          {/* TAB 1: Check & Install Status */}
          {activeTab === 'check' && (
            <div className="space-y-6">
              
              {/* Native Client Update Alert (Squirrel) */}
              {(!installState || installState.status === 'use_native') && nativeUpdate.status === 'downloaded' && !isNativeStale && (
                <div className="p-6 bg-linear-to-r from-purple-500/10 to-neon-green/10 border border-neon-green/30 rounded-3xl space-y-4 shadow-[0_0_20px_rgba(118, 185, 0,0.15)] relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-neon-green/5 rounded-full blur-[60px] pointer-events-none" />
                  <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[8px] font-black tracking-widest uppercase border border-purple-500/30">NATIVE DESKTOP UPGRADE</span>
                        <span className="px-2 py-0.5 rounded bg-neon-green/10 text-neon-green text-[8px] font-bold font-mono">v{nativeUpdate.version || 'Latest'}</span>
                      </div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-white mt-1">Desktop Client Update Ready</h4>
                      <p className="text-[10px] text-zinc-400 font-bold uppercase leading-relaxed">
                        A new Electron core wrapper version has been securely downloaded and is ready to apply.
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button aria-label="button" type="button"
                        disabled={isManualChecking}
                        onClick={() => {
                          manualCheckStatusRef.current = 'checking';
                          setIsManualChecking(true);
                          sendCommand('check_updates');
                          window.electronAPI?.checkElectronUpdates?.();
                        }}
                        className="px-5 py-3 bg-white/5 hover:bg-white/10 text-white text-[9px] font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer hover:scale-[1.02] disabled:opacity-50"
                      >
                        {isManualChecking ? 'Checking...' : 'Check Again'}
                      </button>
                      <button aria-label="button" type="button"
                        onClick={() => {
                          setSetupModalMode('install');
                          setIsSetupModalOpen(true);
                        }}
                        className="flex items-center gap-2 px-6 py-3 bg-linear-to-r from-purple-500 to-neon-green hover:from-purple-400 hover:to-neon-green text-black text-[9px] font-black uppercase tracking-widest rounded-xl shadow-[0_0_20px_rgba(118, 185, 0,0.3)] transition-all hover:scale-[1.02] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Launch Setup Wizard
                      </button>
                    </div>
                  </div>

                  {nativeUpdate.notes && (
                    <div className="bg-black/40 border border-white/5 rounded-2xl p-4 space-y-2 overflow-hidden">
                      <h5 className="text-[8px] font-black text-neon-green uppercase tracking-widest">Wrapper Release Notes:</h5>
                      <div 
                        className="text-[9px] text-zinc-400 leading-relaxed font-mono max-h-48 overflow-y-auto custom-scrollbar break-words break-all whitespace-pre-wrap [word-break:break-word] [&_ul]:list-disc [&_ul]:pl-4 [&_ul]:space-y-1 [&_li]:mt-1"
                        dangerouslySetInnerHTML={{ __html: nativeUpdate.notes }}
                      />
                    </div>
                  )}
                </div>
              )}

              {(!installState || installState.status === 'use_native') && nativeUpdate.status === 'available' && (
                <div className="p-6 bg-linear-to-r from-neon-green/5 to-zinc-900/50 border border-neon-green/30 rounded-3xl space-y-4 shadow-[0_0_20px_rgba(118, 185, 0,0.1)]">
                  <div className="flex items-center justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-neon-green/20 text-neon-green text-[8px] font-black tracking-widest uppercase border border-neon-green/30">UPDATE FOUND</span>
                        <span className="px-2 py-0.5 rounded bg-white/5 text-zinc-300 text-[8px] font-bold font-mono">v{nativeUpdate.version}</span>
                      </div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-white mt-2">New Neural Patch Available</h4>
                      <p className="text-[10px] text-zinc-400 font-bold uppercase leading-relaxed">
                        Review the changes below and choose when to download.
                      </p>
                    </div>
                  </div>

                  {releaseHealth && releaseHealth.status === 'unstable' && (
                    <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-2xl flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <h5 className="text-[10px] font-black uppercase tracking-widest text-red-400">Unstable Release Detected</h5>
                        <p className="text-[9px] text-red-300 font-medium">This version has been marked as unstable due to {releaseHealth.crashes ?? releaseHealth.crashCount ?? 0} reported crashes. Proceed with caution.</p>
                      </div>
                    </div>
                  )}

                  {preflightRisks && preflightRisks.warnings && preflightRisks.warnings.length > 0 && (
                    <div className="p-4 bg-orange-500/10 border border-orange-500/30 rounded-2xl flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <h5 className="text-[10px] font-black uppercase tracking-widest text-orange-400">Pre-Update Advisories</h5>
                        <ul className="text-[9px] text-orange-300 font-medium list-disc pl-4 space-y-0.5">
                          {preflightRisks.warnings.map((w, i) => <li key={i}>{w}</li>)}
                        </ul>
                      </div>
                    </div>
                  )}

                  {nativeUpdate.notes && (
                    <div className="bg-black/60 border border-white/5 rounded-2xl p-4 space-y-2 mt-2 overflow-hidden">
                      <h5 className="text-[8px] font-black text-neon-green uppercase tracking-widest">Patch Notes:</h5>
                      <div 
                        className="text-[10px] text-zinc-300 leading-relaxed font-mono max-h-40 overflow-y-auto custom-scrollbar break-words break-all whitespace-pre-wrap [word-break:break-word] [&_ul]:list-disc [&_ul]:pl-4 [&_ul]:space-y-1 [&_li]:mt-1"
                        dangerouslySetInnerHTML={{ __html: nativeUpdate.notes }}
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-3 pt-2">
                    <button aria-label="Install" type="button"
                      onClick={() => {
                        window.electronAPI?.downloadElectronUpdate?.();
                        setNativeUpdate(prev => ({ ...prev, status: 'downloading' }));
                      }}
                      className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-neon-green hover:bg-neon-green/90 text-black text-[9px] font-black uppercase tracking-widest rounded-xl transition-all hover:scale-[1.02]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download & Install
                    </button>
                    <button aria-label="Cancel" type="button"
                      onClick={() => setNativeUpdate({ status: 'idle' })}
                      className="px-6 py-3 bg-white/5 hover:bg-white/10 text-white text-[9px] font-black uppercase tracking-widest rounded-xl transition-all"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {(!installState || installState.status === 'use_native') && nativeUpdate.status === 'downloading' && (
                <div className="p-6 bg-neon-green/5 border border-neon-green/20 rounded-3xl space-y-4 shadow-[0_0_20px_rgba(118,185,0,0.1)]">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-neon-green/10 text-neon-green text-[8px] font-black tracking-widest uppercase border border-neon-green/25">DOWNLOADING PATCH</span>
                      </div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-zinc-200">Native Update in Progress</h4>
                      <p className="text-[10px] text-zinc-500 font-bold uppercase">
                        {nativeUpdate.message || 'Downloading Electron system wrapper update...'}
                      </p>
                    </div>
                    <div className="w-8 h-8 rounded-full border border-neon-green/20 flex items-center justify-center bg-neon-green/5 shrink-0">
                      <RefreshCw className="w-4 h-4 text-neon-green animate-spin" />
                    </div>
                  </div>

                  {/* Dynamic Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[9px] font-mono text-zinc-400">
                      <span>Download Progress</span>
                      <span>{nativeUpdate.percent || 0}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-neon-green transition-all duration-300" 
                        style={{ width: `${nativeUpdate.percent || 0}%` }}
                      />
                    </div>
                  </div>

                  {/* Pause / Cancel Actions */}
                  <div className="flex justify-end gap-3 pt-2">
                    <button aria-label="Pause" type="button"
                      onClick={() => {
                        const pausedPercent = nativeUpdate.percent || 0;
                        if ((window.electronAPI as any)?.pauseElectronUpdate) {
                          (window.electronAPI as any).pauseElectronUpdate();
                        } else {
                          window.electronAPI?.cancelElectronUpdate?.();
                        }
                        setNativeUpdate(prev => ({ ...prev, status: 'paused', percent: pausedPercent, message: `Paused at ${pausedPercent}% — click Resume to continue.` }));
                      }}
                      className="px-6 py-2.5 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 text-amber-400 text-[9px] font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer"
                    >
                      ⏸ Pause
                    </button>
                    <button aria-label="Cancel" type="button"
                      onClick={() => {
                        window.electronAPI?.cancelElectronUpdate?.();
                        setNativeUpdate({ status: 'idle' });
                      }}
                      className="px-6 py-2.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 hover:border-red-500/30 text-red-400 text-[9px] font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Paused Download State — persists across navigation and app restarts */}
              {(!installState || installState.status === 'use_native') && nativeUpdate.status === 'paused' && (
                <div className="p-6 bg-amber-500/5 border border-amber-500/20 rounded-3xl space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[8px] font-black tracking-widest uppercase border border-amber-500/25">⏸ DOWNLOAD PAUSED</span>
                        {nativeUpdate.version && <span className="px-2 py-0.5 rounded bg-white/5 text-zinc-300 text-[8px] font-bold font-mono">v{nativeUpdate.version}</span>}
                      </div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-amber-300 mt-1">Update Download Paused</h4>
                      <p className="text-[10px] text-zinc-400 font-bold uppercase">
                        {nativeUpdate.message || 'Download paused by user.'}
                      </p>
                    </div>
                    <div className="text-2xl font-black text-amber-400/60 font-mono shrink-0">
                      {nativeUpdate.percent || 0}%
                    </div>
                  </div>

                  {/* Frozen progress bar showing where it paused */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[9px] font-mono text-zinc-500">
                      <span>Paused at</span>
                      <span>{nativeUpdate.percent || 0}% of download</span>
                    </div>
                    <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-400/70 transition-all duration-300"
                        style={{ width: `${nativeUpdate.percent || 0}%` }}
                      />
                    </div>
                    <p className="text-[9px] text-zinc-500 font-mono">Progress is saved on disk — resume anytime, even after restarting Mission Control.</p>
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <button aria-label="Resume" type="button"
                      onClick={() => {
                        const resumePct = nativeUpdate.percent || 0;
                        window.electronAPI?.downloadElectronUpdate?.();
                        setNativeUpdate(prev => ({
                          ...prev,
                          status: 'downloading',
                          percent: resumePct,
                          message: resumePct > 0 ? `Resuming download from ${resumePct}%...` : 'Starting download...'
                        }));
                      }}
                      className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-neon-green hover:bg-neon-green/90 text-black text-[9px] font-black uppercase tracking-widest rounded-xl transition-all hover:scale-[1.02] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Resume Download
                    </button>
                    <button aria-label="Cancel" type="button"
                      onClick={() => {
                        window.electronAPI?.cancelElectronUpdate?.();
                        setNativeUpdate({ status: 'idle' });
                      }}
                      className="px-6 py-3 bg-white/5 hover:bg-white/10 text-white text-[9px] font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Scenario 1: Checking for updates (backend OR native) */}
              {(updateState?.status === 'checking' && !isManualChecking) || (nativeUpdate.status === 'checking' as any) ? (
                <div className="flex flex-col items-center justify-center py-12 gap-y-6">
                  <div className="relative">
                    {/* Ring Pulse scanner */}
                    <div className="absolute inset-0 rounded-full border border-neon-green/20 animate-ping opacity-75" />
                    <div className="w-16 h-16 rounded-full bg-neon-green/5 border border-neon-green/20 flex items-center justify-center shadow-[0_0_20px_rgba(118, 185, 0,0.1)]">
                      <RefreshCw className="w-6 h-6 text-neon-green animate-spin" />
                    </div>
                  </div>
                  <div className="text-center space-y-1">
                    <h4 className="text-xs font-black uppercase tracking-widest text-zinc-200">Neural Sync Active</h4>
                    <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">Verifying checksum values with remote hub...</p>
                  </div>
                </div>
              ) : null}

              {/* Scenario 2 & 3: Unified Update Available / Up to Date layout */}
              {(!updateState || updateState.status === 'available' || updateState.status === 'up_to_date' || updateState.status === 'idle') && updateState?.status !== 'checking' && !installState && (
                <div className="space-y-6">
                  {/* Status header banner */}
                  {updateState.status === 'available' ? (
                    <div className="space-y-3">
                      <div className="flex flex-col md:flex-row items-start md:items-center justify-between p-6 bg-neon-green/5 border border-neon-green/20 rounded-2xl gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-neon-green/10 text-neon-green text-[8px] font-black tracking-widest uppercase">
                              {updateState.is_patch ? 'HOTFIX' : 'NEW BUILD'}
                            </span>
                            <h4 className="text-xs font-black uppercase tracking-widest text-white">
                              {updateState.is_patch ? 'Patch Update Available' : 'Upgrade Available'}
                            </h4>
                          </div>
                          <p className="text-[10px] text-zinc-400 font-bold uppercase leading-relaxed">
                            {updateState.is_patch ? (
                              <>A new patch for version (<span className="text-neon-green font-mono">v{updateState.latest_version}</span>) is available. Apply now to get the latest fixes.</>
                            ) : (
                              <>A new version (<span className="text-neon-green font-mono">v{updateState.latest_version}</span>) is available. Upgrade now to access the latest improvements.</>
                            )}
                          </p>
                        </div>

                        <button aria-label="button" type="button"
                          onClick={() => {
                            if (nativeUpdate.status === 'downloaded') {
                              setSetupModalMode('install');
                              setIsSetupModalOpen(true);
                            } else if (window.electronAPI?.downloadElectronUpdate) {
                              setNativeUpdate({ status: 'downloading', percent: 0, message: 'Starting update download...' });
                              window.electronAPI.downloadElectronUpdate();
                            } else {
                              sendCommand('install_update');
                            }
                          }}
                          className="flex items-center gap-2 px-6 py-3 bg-neon-green hover:bg-neon-green text-black text-[9px] font-black uppercase tracking-widest rounded-xl shadow-[0_0_20px_rgba(118, 185, 0,0.3)] hover:shadow-[0_0_30px_rgba(118, 185, 0,0.5)] transition-all shrink-0 hover:scale-[1.02] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {nativeUpdate.status === 'downloaded' ? 'Launch Setup Wizard' : 'Upgrade Now'}
                        </button>
                      </div>

                      {releaseHealth && releaseHealth.status === 'unstable' && (
                        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-2xl flex items-start gap-3">
                          <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <h5 className="text-[10px] font-black uppercase tracking-widest text-red-400">Unstable Release Detected</h5>
                            <p className="text-[9px] text-red-300 font-medium">This version has been marked as unstable due to {releaseHealth.crashes ?? releaseHealth.crashCount ?? 0} reported crashes. Proceed with caution.</p>
                          </div>
                        </div>
                      )}

                      {preflightRisks && preflightRisks.warnings && preflightRisks.warnings.length > 0 && (
                        <div className="p-4 bg-orange-500/10 border border-orange-500/30 rounded-2xl flex items-start gap-3">
                          <AlertTriangle className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <h5 className="text-[10px] font-black uppercase tracking-widest text-orange-400">Pre-Update Advisories</h5>
                            <ul className="text-[9px] text-orange-300 font-medium list-disc pl-4 space-y-0.5">
                              {preflightRisks.warnings.map((w, i) => <li key={i}>{w}</li>)}
                            </ul>
                          </div>
                        </div>
                      )}

                      {nativeUpdate.status === 'error' && (
                        <div className="p-4 bg-red-500/10 border border-red-500/25 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-red-400">
                          <div className="flex items-start gap-2.5">
                            <AlertTriangle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
                            <div className="space-y-1">
                              <h5 className="text-[10px] font-black uppercase tracking-widest">Desktop Client Update Interrupted</h5>
                              <p className="text-[9px] font-medium leading-relaxed">
                                {(() => {
                                  const rawMsg = nativeUpdate.message || '';
                                  const msgLower = rawMsg.toLowerCase();
                                  if (msgLower.includes('latest.yml') || (msgLower.includes('404') && (msgLower.includes('github.com') || msgLower.includes('httperror')))) {
                                    return 'The release assets for this version are currently being compiled and published to GitHub. Please check back in a few minutes or download Setup.exe manually below.';
                                  }
                                  if (msgLower.includes('enotfound') || msgLower.includes('econnrefused') || msgLower.includes('etimedout') || msgLower.includes('internet_disconnected') || msgLower.includes('name_not_resolved')) {
                                    return 'Unable to reach update servers. Please check your network connection and try again.';
                                  }
                                  if (msgLower.includes('rate limit') || msgLower.includes('429')) {
                                    return 'GitHub update server rate limit exceeded. Please try again in a few minutes.';
                                  }
                                  let clean = rawMsg;
                                  const truncateIndex = clean.search(/\b(Headers:|HttpError:|\n\s*at\b|Stacktrace:)/i);
                                  if (truncateIndex > 0) {
                                    clean = clean.substring(0, truncateIndex).trim();
                                  }
                                  clean = clean.replace(/[\r\n]+/g, ' ').trim();
                                  if (clean.length > 220) {
                                    clean = clean.substring(0, 217) + '...';
                                  }
                                  return clean || 'An unexpected error occurred during update initialization.';
                                })()}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                setNativeUpdate({ status: 'downloading', percent: 0, message: 'Retrying update download...' });
                                if (window.electronAPI?.downloadElectronUpdate) {
                                  window.electronAPI.downloadElectronUpdate();
                                } else {
                                  sendCommand('install_update');
                                }
                              }}
                              className="px-4 py-2 bg-neon-green/20 hover:bg-neon-green/30 text-neon-green text-[8px] font-black uppercase tracking-widest rounded-xl border border-neon-green/30 transition-all text-center cursor-pointer"
                            >
                              Retry Download
                            </button>
                            <a href="https://github.com/arnab825/Mission-Control/releases" target="_blank" rel="noopener noreferrer"
                              className="px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-300 text-[8px] font-black uppercase tracking-widest rounded-xl border border-red-500/30 transition-all text-center"
                            >
                              Download Setup.exe Manually
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col md:flex-row items-start md:items-center justify-between p-5 sm:p-6 bg-zinc-900/40 border border-white/8 rounded-2xl gap-4">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-neon-green/12 border border-neon-green/25 text-neon-green flex items-center justify-center shrink-0">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-neon-green/10 text-neon-green text-[8px] font-black tracking-widest uppercase border border-neon-green/20">Platform Core</span>
                            <h4 className="text-xs font-black uppercase tracking-widest text-white">Mission Control is up to date</h4>
                          </div>
                          <p className="text-[10px] text-zinc-400 font-bold uppercase leading-relaxed">
                            You're running the latest version (<span className="text-zinc-200 font-mono">v{currentVersion}</span>).
                          </p>
                        </div>
                      </div>

                      <button aria-label="Check again for updates" type="button"
                        disabled={isManualChecking}
                        onClick={() => {
                          manualCheckStatusRef.current = 'checking';
                          setIsManualChecking(true);
                          sendCommand('check_updates');
                          window.electronAPI?.checkElectronUpdates?.();
                        }}
                        className="flex items-center gap-1.5 px-5 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 text-white text-[9.5px] font-black uppercase tracking-widest rounded-xl transition-all cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 text-zinc-300 ${isManualChecking ? 'animate-spin' : ''}`} />
                        {isManualChecking ? 'Checking...' : 'Check Again'}
                      </button>
                    </div>
                  )}

                  {/* Version Comparison Section */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-5 bg-zinc-900/25 border border-white/8 rounded-2xl flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/10 text-zinc-300 flex items-center justify-center shrink-0">
                        <Tag className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[9px] font-black text-zinc-500 uppercase tracking-wider block">Current Version</span>
                        <span className="text-xl font-mono font-black text-white leading-tight">v{currentVersion}</span>
                      </div>
                    </div>
                    <div className="p-5 bg-zinc-900/25 border border-neon-green/20 rounded-2xl flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-neon-green/10 border border-neon-green/25 text-neon-green flex items-center justify-center shrink-0">
                          <PackageCheck className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9px] font-black text-zinc-500 uppercase tracking-wider block">Latest Version</span>
                          <span className="text-xl font-mono font-black text-neon-green leading-tight">v{targetVersion}</span>
                        </div>
                      </div>
                      {currentVersion === targetVersion && (
                        <span className="px-2 py-0.5 rounded-full bg-neon-green/12 border border-neon-green/30 text-neon-green text-[8.5px] font-mono font-black uppercase shrink-0">
                          Synced
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Highlights section */}
                  {(() => {
                    const targetVer = targetVersion;
                    const highlightsData = getReleaseHighlightsForVersion(targetVer);
                    const classify = (text: string) => {
                      const lower = text.trim().toLowerCase();
                      if (lower.startsWith('added') || lower.startsWith('installed') || lower.startsWith('introduced')) {
                        return { label: 'Added', icon: PlusCircle, cls: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400' };
                      }
                      if (lower.startsWith('fixed') || lower.startsWith('resolved') || lower.startsWith('patched')) {
                        return { label: 'Fixed', icon: Wrench, cls: 'bg-amber-500/10 border-amber-500/25 text-amber-400' };
                      }
                      if (lower.startsWith('removed') || lower.startsWith('cleaned') || lower.startsWith('deleted')) {
                        return { label: 'Removed', icon: Trash2, cls: 'bg-rose-500/10 border-rose-500/25 text-rose-400' };
                      }
                      return { label: 'Update', icon: Sparkles, cls: 'bg-sky-500/10 border-sky-500/25 text-sky-400' };
                    };
                    return (
                      <div className="space-y-3">
                        <h5 className="text-[10px] font-black text-neon-green uppercase tracking-widest flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-neon-green" />
                          Release Highlights (v{targetVer})
                        </h5>

                        <div className="bg-zinc-950/90 border border-white/8 rounded-2xl p-4 sm:p-5 space-y-2.5">
                          {highlightsData && highlightsData.highlights?.length > 0 ? (
                            <ul className="space-y-2.5 max-h-64 overflow-y-auto custom-scrollbar pr-1.5">
                              {highlightsData.highlights.map((change: string, idx: number) => {
                                const meta = classify(change);
                                const Icon = meta.icon;
                                return (
                                  <li key={idx} className="flex items-start gap-2.5 px-3 py-2 rounded-xl bg-white/[0.02] border border-white/5 text-[10.5px] text-zinc-300 font-medium leading-relaxed">
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[8px] font-mono font-black uppercase shrink-0 mt-0.5 ${meta.cls}`}>
                                      <Icon className="w-2.5 h-2.5" />
                                      {meta.label}
                                    </span>
                                    <span className="break-words min-w-0 flex-1">{change}</span>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <p className="text-[10px] text-zinc-500 uppercase font-bold">No release documentation found for this version.</p>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {installState && (
                <div className="space-y-6">
                  {((installState.status !== 'use_native') ||
                    (nativeUpdate.status !== 'downloading' && nativeUpdate.status !== 'downloaded' && nativeUpdate.status !== 'available')) && (
                    <div className="flex flex-col items-center justify-center p-6 bg-neon-green/5 border border-neon-green/10 rounded-2xl gap-y-4">
                    {installState.status === 'installing' && (
                      <div className="w-10 h-10 rounded-full bg-neon-green/10 border border-neon-green/20 flex items-center justify-center shrink-0">
                        <RefreshCw className="w-5 h-5 text-neon-green animate-spin" />
                      </div>
                    )}
                    {installState.status === 'success' && (
                      <div className="w-10 h-10 rounded-full bg-neon-yellow/10 border border-neon-yellow/20 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-5 h-5 text-neon-yellow" />
                      </div>
                    )}
                    {installState.status === 'failed' && (
                      <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center shrink-0">
                        <AlertTriangle className="w-5 h-5 text-red-400" />
                      </div>
                    )}
                    {installState.status === 'use_native' && (
                      <div className="w-10 h-10 rounded-full bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                        <Download className="w-5 h-5 text-purple-400" />
                      </div>
                    )}
                    
                    <div className="text-center space-y-1">
                      <h4 className="text-xs font-black uppercase tracking-widest text-zinc-200">
                        {installState.status === 'installing' && 'Rebuilding Kernel Nodes'}
                        {installState.status === 'success' && 'Rebuild Successful'}
                        {installState.status === 'failed' && 'Platform Compile Failed'}
                        {installState.status === 'use_native' && 'Use Desktop Upgrade'}
                      </h4>
                      <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider">
                        {installState.status === 'installing' && (installState.step || 'Running automated Git Sync and dependency updates...')}
                        {installState.status === 'success' && 'Deploying nodes. Relaunching Python server...'}
                        {installState.status === 'failed' && (installState.reason || 'An error occurred during build processes.')}
                        {installState.status === 'use_native' && (installState.step || 'This is a packaged build. Use the native Desktop Upgrade button above to update.')}
                      </p>
                    </div>

                    {installState.status === 'use_native' && (
                      <button aria-label="button" type="button"
                        onClick={() => {
                          window.electronAPI?.checkElectronUpdates?.();
                        }}
                        className="flex items-center gap-2 px-6 py-3 bg-linear-to-r from-purple-500 to-neon-green hover:from-purple-400 hover:to-neon-green text-black text-[9px] font-black uppercase tracking-widest rounded-xl shadow-[0_0_20px_rgba(118,185,0,0.3)] transition-all hover:scale-[1.02] cursor-pointer mt-2"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Check Native Update
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

              {/* Scenario 5: Check Failed */}
              {updateState?.status === 'failed' && !installState && (
                <div className="flex flex-col items-center justify-center py-12 gap-y-6">
                  <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center shadow-[0_0_20px_rgba(239,68,68,0.1)]">
                    <AlertTriangle className="w-8 h-8 text-red-400" />
                  </div>
                  <div className="text-center space-y-2 max-w-sm">
                    <h4 className="text-xs font-black uppercase tracking-widest text-zinc-100">Verification Failure</h4>
                    <p className="text-[10px] text-zinc-500 font-bold uppercase leading-relaxed">
                      {updateState.reason || 'Failed to authenticate connection with the remote update server.'}
                    </p>
                  </div>
                  
                  <div className="flex gap-3">
                    <button aria-label="button" type="button"
                      onClick={() => sendCommand('check_updates')}
                      className="px-6 py-2 bg-neon-green text-black text-[9px] font-black uppercase tracking-widest rounded-xl hover:bg-neon-green shadow-[0_0_15px_rgba(118, 185, 0,0.2)] transition-all"
                    >
                      Retry Link
                    </button>
                  </div>
                </div>
              )}

              {/* Hardware Telemetry Hotfix & Glitch Scanner */}
              {!installState && (
                <div className="pt-6 border-t border-white/5 space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2.5">
                    <h5 className="text-[10px] font-black text-neon-green uppercase tracking-widest flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-neon-green" />
                      Telemetry Glitch Scanner
                    </h5>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsReportModalOpen(true)}
                        className="group relative overflow-hidden h-7 sm:h-8 px-3.5 rounded-xl bg-linear-to-r from-neon-green via-[#8ce500] to-neon-green border border-neon-green/60 text-zinc-950 text-[9px] sm:text-[10px] font-black uppercase tracking-wider shadow-[0_0_16px_rgba(118,185,0,0.35),inset_0_1px_1px_rgba(255,255,255,0.4)] hover:shadow-[0_0_24px_rgba(118,185,0,0.55),inset_0_1px_1px_rgba(255,255,255,0.6)] hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer flex items-center gap-2"
                        title="Report a hardware conflict or driver glitch to the community"
                      >
                        <div className="absolute inset-0 -translate-x-full group-hover:translate-x-full bg-linear-to-r from-transparent via-white/35 to-transparent transition-transform duration-700 pointer-events-none" />
                        <div className="p-1 rounded-md bg-black/15 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform duration-300">
                          <Send className="w-2.5 h-2.5 text-zinc-950" />
                        </div>
                        <span>Report Glitch / Issue</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => sendCommand('check_patches')}
                        className="group h-7 sm:h-8 px-3.5 rounded-xl bg-white/4 hover:bg-white/8 text-zinc-300 hover:text-white border border-white/10 hover:border-neon-green/40 shadow-[0_4px_12px_rgba(0,0,0,0.4)] hover:shadow-[0_0_16px_rgba(118,185,0,0.2)] text-[9px] sm:text-[10px] font-black uppercase tracking-wider hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer flex items-center gap-1.5"
                        title="Resync telemetry with hotfix database"
                      >
                        <RefreshCw className="w-3 h-3 text-neon-green group-hover:rotate-180 transition-transform duration-500" />
                        <span>Resync Telemetry</span>
                      </button>
                    </div>
                  </div>
                  
                  {state?.patches_sync?.status === 'checking' && (
                    <div className="flex items-center gap-2.5 p-4 bg-white/2 border border-white/5 rounded-2xl animate-pulse">
                      <RefreshCw className="w-3.5 h-3.5 text-neon-green animate-spin" />
                      <span className="text-[8px] font-black uppercase text-zinc-500 tracking-wider">Syncing with Next.js hotfix repository...</span>
                    </div>
                  )}

                  {state?.patches_sync?.status === 'failed' && (
                    <div className="flex items-center gap-2 p-4 bg-red-950/20 border border-red-500/15 rounded-2xl text-[8px] text-red-400 font-bold uppercase tracking-wide">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Sync failed: {state.patches_sync.error}
                    </div>
                  )}

                  {state?.patches_sync?.status === 'success' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[8px] font-black text-zinc-500 bg-black/40 border border-white/5 p-3.5 rounded-2xl">
                        <span>LOCAL NODE CAPTURE: <strong className="text-zinc-300 font-mono">{state.patches_sync.local_specs.gpu || 'NVIDIA GPU'} | {state.patches_sync.local_specs.os}</strong></span>
                        <span className="text-neon-green">{state.patches_sync.matched_issues.length} MATCHES</span>
                      </div>

                      {state?.patches_sync?.matched_issues.length === 0 ? (
                        <div className="p-4 bg-neon-yellow/5 border border-neon-yellow/15 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <CheckCircle2 className="w-4 h-4 text-neon-yellow shrink-0" />
                            <span className="text-[8px] font-black text-neon-yellow uppercase tracking-widest">
                              0 hardware conflicts matching your specs detected in database.
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsReportModalOpen(true)}
                            className="group h-7 px-3 rounded-xl bg-neon-green/10 hover:bg-neon-green/20 text-neon-green hover:text-white border border-neon-green/30 hover:border-neon-green/60 text-[9px] font-black uppercase tracking-wider transition-all shadow-[0_0_12px_rgba(118,185,0,0.15)] flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0"
                          >
                            <Send className="w-2.5 h-2.5" />
                            <span>Report New Glitch</span>
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 max-h-55 overflow-y-auto custom-scrollbar pr-1">
                          {state.patches_sync.matched_issues.map((issue: any) => (
                            <div key={issue.id} className="p-4 bg-white/2 border border-white/5 rounded-2xl space-y-2 relative overflow-hidden group hover:border-white/10 transition-all">
                              <div className="flex items-center justify-between flex-wrap gap-2">
                                <span className="text-[8px] font-black px-2 py-0.5 rounded bg-neon-green/10 border border-neon-green/25 text-neon-green uppercase tracking-wider">{issue.category}</span>
                                <span className="text-[8px] font-mono text-neon-green/80 px-2 py-0.5 rounded bg-neon-green/5 border border-neon-green/15 uppercase tracking-wider">{issue.match_reason}</span>
                              </div>
                              <h6 className="text-[10px] font-black text-zinc-200 uppercase tracking-wide leading-snug">{issue.title}</h6>
                              {issue.description && (
                                <p className="text-[9px] text-zinc-400 font-bold uppercase leading-relaxed mt-1">
                                  {issue.description}
                                </p>
                              )}
                              <div className="flex items-center justify-between text-[8px] text-zinc-500 font-bold uppercase pt-1">
                                <span>Target Context: <strong className="text-zinc-400">{issue.game || 'Global System'}</strong></span>
                                <span className="text-neon-green/90">{issue.votes} affected users</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* System Recovery Section */}
              {!installState && (
                <div className="pt-6 border-t border-white/5 space-y-4">
                  <h5 className="text-[10px] font-black text-red-400 uppercase tracking-widest flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-red-400" />
                    System Recovery & Rollback
                  </h5>

                  {/* Rollback confirm dialog */}
                  {rollbackConfirm ? (
                    <div className="p-5 bg-red-500/10 border border-red-500/30 rounded-2xl space-y-3">
                      <p className="text-[10px] font-black text-red-300 uppercase tracking-wide">⚠ Confirm Rollback</p>
                      <p className="text-[9px] text-zinc-400 font-bold uppercase leading-relaxed">
                        The app will close, restore the previous backup
                        {rollbackInfo?.version ? ` (v${rollbackInfo.version})` : ''}, and relaunch.
                        Unsaved changes will be lost.
                      </p>
                      <div className="flex gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setRollbackConfirm(false);
                            setSetupModalMode('rollback');
                            setIsSetupModalOpen(true);
                          }}
                          className="flex-1 px-4 py-2.5 bg-red-500/20 hover:bg-red-500/30 text-red-300 text-[8px] font-black uppercase tracking-widest rounded-xl border border-red-500/30 transition cursor-pointer"
                        >
                          Yes, Rollback & Restart
                        </button>
                        <button
                          type="button"
                          onClick={() => setRollbackConfirm(false)}
                          className="px-4 py-2.5 bg-white/5 hover:bg-white/10 text-zinc-400 text-[8px] font-black uppercase tracking-widest rounded-xl transition cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : rollbackInfo?.exists ? (
                    <div className="p-5 bg-red-500/5 border border-red-500/10 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <h6 className="text-[10px] font-black text-zinc-200 uppercase tracking-wide">Offline Backup Restoration</h6>
                          {rollbackInfo.version && (
                            <span className="px-2 py-0.5 rounded bg-white/5 text-zinc-400 text-[8px] font-mono border border-white/5">backup: v{rollbackInfo.version}</span>
                          )}
                        </div>
                        <p className="text-[9px] text-zinc-500 font-bold uppercase leading-relaxed">
                          A backup of your previous installation is available. Restore it if the current version is unstable.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSetupModalMode('rollback');
                          setIsSetupModalOpen(true);
                        }}
                        className="px-4 py-2.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 text-[8px] font-black uppercase tracking-widest rounded-xl border border-red-500/20 hover:border-red-500/30 transition cursor-pointer shrink-0"
                      >
                        Rollback Core Version
                      </button>
                    </div>
                  ) : (
                    <div className="p-5 bg-white/2 border border-white/5 rounded-2xl">
                      <p className="text-[9px] text-zinc-600 font-bold uppercase">
                        No rollback backup available. A backup is created automatically when you install an update via "Restart & Relaunch".
                      </p>
                    </div>
                  )}
                </div>
              )}
              {/* System Recovery Section - Moved to Tab */}
            </div>
          )}

          {/* TAB 2: Uninstall / Rollback */}
          {activeTab === 'rollback' && (
            <div className="space-y-6">
              {rollbackConfirm ? (
                <div className="p-5 bg-red-500/10 border border-red-500/30 rounded-2xl space-y-3">
                  <p className="text-[10px] font-black text-red-300 uppercase tracking-wide">⚠ Confirm Rollback</p>
                  <p className="text-[9px] text-zinc-400 font-bold uppercase leading-relaxed">
                    The app will close, restore the previous backup
                    {rollbackInfo?.version ? ` (v${rollbackInfo.version})` : ''}, and relaunch.
                    Unsaved changes will be lost.
                  </p>
                  <div className="flex gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setRollbackConfirm(false);
                        setSetupModalMode('rollback');
                        setIsSetupModalOpen(true);
                      }}
                      className="flex-1 px-4 py-2.5 bg-red-500/20 hover:bg-red-500/30 text-red-300 text-[8px] font-black uppercase tracking-widest rounded-xl border border-red-500/30 transition cursor-pointer"
                    >
                      Yes, Rollback & Restart
                    </button>
                    <button
                      type="button"
                      onClick={() => setRollbackConfirm(false)}
                      className="px-4 py-2.5 bg-white/5 hover:bg-white/10 text-zinc-400 text-[8px] font-black uppercase tracking-widest rounded-xl transition cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : rollbackInfo?.exists && rollbackInfo?.version ? (
                <div className="p-6 bg-amber-500/10 border border-amber-500/30 rounded-3xl flex flex-col items-center justify-center text-center gap-4 shadow-[0_0_40px_rgba(245,158,11,0.1)] py-12">
                  <div className="w-16 h-16 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center mb-2">
                    <AlertTriangle className="w-8 h-8 text-amber-400" />
                  </div>
                  <div className="space-y-2 max-w-md">
                    <h5 className="text-sm font-black uppercase tracking-widest text-amber-400">Emergency Rollback System</h5>
                    <p className="text-[10px] text-amber-300/80 leading-relaxed font-medium">
                      If the current version is experiencing critical instability, you can instantly uninstall the current update and revert to the last known stable version (v{rollbackInfo.version}).
                    </p>
                  </div>
                  <button aria-label="button" type="button"
                    onClick={() => {
                      setSetupModalMode('rollback');
                      setIsSetupModalOpen(true);
                    }}
                    className="mt-4 px-8 py-4 bg-amber-500 hover:bg-amber-400 text-black text-[10px] font-black uppercase tracking-widest rounded-xl transition-all hover:scale-105 shadow-[0_0_20px_rgba(245,158,11,0.3)] cursor-pointer"
                  >
                    Uninstall Update & Rollback
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center h-full min-h-[400px] text-zinc-500 space-y-4">
                  <CheckCircle2 className="w-12 h-12 opacity-50" />
                  <p className="text-xs font-bold uppercase tracking-widest">No Rollback Available</p>
                  <p className="text-[10px] text-zinc-600">The current build is stable and no previous backups are detected.</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Changelogs */}
          {activeTab === 'changelogs' && (
            <div className="space-y-6">
              {!changelogsData ? (
                <div className="flex flex-col items-center justify-center py-16">
                  <RefreshCw className="w-6 h-6 text-neon-green animate-spin mb-4" />
                  <span className="text-[9px] font-black text-zinc-500 uppercase tracking-widest">Parsing Release Archives...</span>
                </div>
              ) : changelogsData.error ? (
                <div className="flex flex-col items-center justify-center py-12 gap-y-4">
                  <AlertTriangle className="w-8 h-8 text-red-400" />
                  <p className="text-[10px] text-zinc-500 uppercase font-black">Archive Access Denied: {changelogsData.error}</p>
                </div>
              ) : (
                <div className="relative pl-6 border-l border-white/5 space-y-6">
                  {(() => {
                    const activeHighlightsVer = updateState?.status === 'available' ? updateState.latest_version : currentVersion;
                    const previousReleases = changelogsData.changelog?.filter((entry: any) => {
                      return compareSemVer(entry.version, activeHighlightsVer) <= 0;
                    }) || [];

                    if (previousReleases.length === 0) {
                      return (
                        <div className="p-6 bg-zinc-900/10 border border-white/5 rounded-2xl text-center">
                          <p className="text-[10px] text-zinc-500 uppercase font-bold">No previous releases in history.</p>
                        </div>
                      );
                    }

                    return previousReleases.map((entry: any) => {
                      const isExpanded = !!expandedVersions[entry.version];
                      return (
                        <div key={entry.version} className="relative space-y-2">
                          {/* Timeline dot */}
                          <div className={`absolute -left-7.75 top-2.5 w-2.5 h-2.5 rounded-full border border-[#08080c] ${
                            isExpanded 
                              ? 'bg-neon-green shadow-[0_0_8px_#76b900]' 
                              : 'bg-zinc-700'
                          }`} />

                          {/* Collapsible Trigger Header */}
                          <button aria-label="button" type="button"
                            onClick={() => toggleVersion(entry.version)}
                            className="w-full flex items-center justify-between gap-4 p-2 -mx-2 hover:bg-white/2 border border-transparent hover:border-white/5 rounded-xl transition-all text-left group"
                          >
                            <div className="flex items-center gap-3">
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-neon-green" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-300" />
                              )}
                              <div className="flex items-center gap-2">
                                <h4 className={`text-xs font-black uppercase tracking-wider transition-colors ${
                                  isExpanded ? 'text-white' : 'text-zinc-400 group-hover:text-zinc-200'
                                }`}>
                                  {entry.title}
                                </h4>
                                <span className={`px-2 py-0.5 rounded text-[8px] font-bold font-mono transition-colors ${
                                  isExpanded 
                                    ? 'bg-neon-green/10 text-neon-green/90 border border-neon-green/25' 
                                    : 'bg-white/5 text-zinc-500 border border-white/5 group-hover:text-zinc-400'
                                }`}>
                                  v{entry.version}
                                </span>
                              </div>
                            </div>
                            <span className="text-[9px] font-black text-zinc-500 uppercase tracking-widest">{entry.date}</span>
                          </button>

                          {/* Collapsible Details Content */}
                          <div className={`overflow-hidden transition-all duration-300 ${
                            isExpanded ? 'max-h-125 opacity-100' : 'max-h-0 opacity-0 pointer-events-none'
                          }`}>
                            <div className="bg-white/[0.025] border border-white/10 rounded-2xl p-4 sm:p-5 mt-1.5">
                              <ul className="space-y-2.5">
                                {entry.highlights?.map((change: string, idx: number) => {
                                  const lower = change.trim().toLowerCase();
                                  const tag = lower.startsWith('fix')
                                    ? { label: 'FIXED', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' }
                                    : lower.startsWith('add') || lower.startsWith('new')
                                    ? { label: 'ADDED', cls: 'bg-neon-green/15 text-neon-green border-neon-green/30' }
                                    : lower.startsWith('upgrad') || lower.startsWith('improv') || lower.startsWith('optim')
                                    ? { label: 'UPGRADED', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30' }
                                    : { label: 'UPDATE', cls: 'bg-white/5 text-zinc-400 border-white/10' };
                                  return (
                                    <li key={idx} className="flex gap-3 items-start text-[11px] text-zinc-200 font-medium leading-relaxed">
                                      <span className={`px-1.5 py-0.5 rounded text-[7.5px] font-mono font-black uppercase tracking-wider border shrink-0 mt-0.5 ${tag.cls}`}>
                                        {tag.label}
                                      </span>
                                      <span className="break-words min-w-0 flex-1 [word-break:break-word]">{change}</span>
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="relative z-10 px-8 py-5 border-t border-white/5 bg-zinc-950/60 flex items-center justify-between text-[9px] font-black text-zinc-500 uppercase tracking-widest shrink-0">
          <span className="flex items-center gap-1.5">
            <span className="w-1 h-1 rounded-full bg-neon-green shadow-[0_0_5px_#76b900] animate-pulse" />
            Active Version: v{currentVersion}
          </span>
          <span className="text-[8px] font-bold text-zinc-600">Mission Control PLATFORM CORE</span>
        </div>
        
        {toastMessage && (
          <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-5 py-4 bg-zinc-900/90 border border-neon-green/30 text-white rounded-2xl shadow-[0_4px_30px_rgba(118,185,0,0.15)] backdrop-blur-md animate-in fade-in slide-in-from-bottom-5 duration-300">
            <div className="w-5 h-5 rounded-full bg-neon-green/10 flex items-center justify-center">
              <CheckCircle2 className="w-3.5 h-3.5 text-neon-green" />
            </div>
            <span className="text-[10px] font-black uppercase tracking-wider">{toastMessage}</span>
            <button 
              onClick={() => setToastMessage(null)}
              className="text-zinc-500 hover:text-white text-[10px] font-bold uppercase ml-2 tracking-widest"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Report Glitch & Hardware Conflict Community Modal */}
        <ReportGlitchModal
          isOpen={isReportModalOpen}
          onClose={() => setIsReportModalOpen(false)}
          localSpecs={state?.patches_sync?.local_specs}
          telemetry={state}
          appVersion={state?.version || currentVersion}
          onSuccess={() => {
            sendCommand('check_patches');
            setToastMessage('Issue submitted to developer community!');
          }}
        />

        {/* Dedicated Setup UI for Updates & Rollback */}
        <UpdateSetupModal
          isOpen={isSetupModalOpen}
          onClose={() => setIsSetupModalOpen(false)}
          mode={setupModalMode}
          version={setupModalMode === 'install' ? (nativeUpdate.version || targetVersion) : currentVersion}
          backupVersion={rollbackInfo?.version || 'Previous'}
          onProceed={() => {
            setIsSetupModalOpen(false);
            if (setupModalMode === 'install') {
              window.electronAPI?.quitAndInstallElectronUpdate?.();
            } else {
              window.electronAPI?.rollbackElectronUpdate?.();
            }
          }}
        />
    </div>
  );
};
