import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import {
  X,
  Wine,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  FolderPlus,
  Settings2,
  Stethoscope,
  ExternalLink,
  Save,
  Info,
  Trash2,
  Copy,
  Check,
  Terminal,
  Sparkles,
  ChevronDown,
} from 'lucide-react';
import type {
  WineDiagnosticReport,
  WineGameConfig,
  WineLaunchStatus,
  WineProtonState,
} from '../types/telemetry';

interface WineProtonModalProps {
  onClose: () => void;
  wineState?: WineProtonState;
  launchStatus?: WineLaunchStatus;
  diagnosticReport?: WineDiagnosticReport;
  errorMessage?: string | null;
  libraryGames?: Array<{ title?: string; name?: string; exe_path?: string; path?: string }>;
  sendCommand: (type: string, payload?: any) => void;
}

type TabType = 'runners' | 'prefixes' | 'diagnostics';

const DEFAULT_FORM = {
  game_title: '',
  runner_id: 'ge-proton',
  exe_path: '',
  dxvk_enabled: true,
  vkd3d_enabled: true,
  dxvk_async: true,
  esync: true,
  fsync: true,
  nvapi: false,
  dll_overrides: '',
  launch_args: '',
};

export const WineProtonModal: React.FC<WineProtonModalProps> = ({
  onClose,
  wineState,
  launchStatus,
  diagnosticReport,
  errorMessage,
  libraryGames = [],
  sendCommand,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('runners');
  const [runnerPathInputs, setRunnerPathInputs] = useState<Record<string, string>>({});
  const [form, setForm] = useState(DEFAULT_FORM);
  const [diagTitle, setDiagTitle] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [runnerMenuOpen, setRunnerMenuOpen] = useState(false);
  const runnerMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!runnerMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (runnerMenuRef.current && !runnerMenuRef.current.contains(e.target as Node)) {
        setRunnerMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [runnerMenuOpen]);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    sendCommand('get_wine_state');
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, [sendCommand]);

  const showNotice = (msg: string) => {
    setSavedNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setSavedNotice(null), 2500);
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const runners = wineState?.runners || [];
  const gameConfigs = wineState?.game_configs || [];
  const isLinux = wineState?.is_linux ?? false;
  const actualLibraryGames = React.useMemo(
    () =>
      libraryGames.filter((g: any) => {
        const cls = String(g?.classification || g?.type || 'GAME').toUpperCase();
        return cls === 'GAME' && Boolean(g?.title || g?.name);
      }),
    [libraryGames]
  );

  const commandPreview = useMemo(() => {
    const slug = (form.game_title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'default-game').slice(0, 64);
    const baseDir = wineState?.prefixes_dir || '~/.local/share/mission-control/prefixes';
    const sep = baseDir.includes('\\') ? '\\' : '/';
    const prefixPath = `${baseDir}${sep}${slug}`;
    const selectedRunner = runners.find((r) => r.id === form.runner_id);
    const runnerBin = selectedRunner?.exe_path || form.runner_id;
    const isProton = (selectedRunner?.kind ?? (form.runner_id.includes('wine') ? 'wine' : 'proton')) === 'proton';

    const envParts: string[] = [`WINEPREFIX="${prefixPath}"`];
    if (!form.esync) envParts.push('PROTON_NO_ESYNC=1');
    if (!form.fsync) envParts.push('PROTON_NO_FSYNC=1');
    if (form.dxvk_enabled) {
      envParts.push(form.dxvk_async ? 'DXVK_ASYNC=1' : 'DXVK_ASYNC=0');
    } else {
      envParts.push('PROTON_USE_WINED3D=1');
    }
    if (form.nvapi) envParts.push('PROTON_ENABLE_NVAPI=1');
    if (form.dll_overrides.trim()) envParts.push(`WINEDLLOVERRIDES="${form.dll_overrides.trim()}"`);

    const targetExe = form.exe_path.trim() || '<game.exe>';
    const args = form.launch_args.trim();
    const cmdParts = isProton
      ? [runnerBin, 'run', `"${targetExe}"`, args].filter(Boolean)
      : [runnerBin, `"${targetExe}"`, args].filter(Boolean);

    return `${envParts.join(' ')} ${cmdParts.join(' ')}`;
  }, [form, runners, wineState?.prefixes_dir]);

  const loadConfigIntoForm = (cfg: WineGameConfig) => {
    setForm({
      game_title: cfg.game_title,
      runner_id: cfg.runner_id,
      exe_path: cfg.exe_path || '',
      dxvk_enabled: cfg.dxvk_enabled,
      vkd3d_enabled: cfg.vkd3d_enabled,
      dxvk_async: cfg.dxvk_async,
      esync: cfg.esync,
      fsync: cfg.fsync,
      nvapi: cfg.nvapi,
      dll_overrides: cfg.dll_overrides || '',
      launch_args: cfg.launch_args || '',
    });
    setDiagTitle(cfg.game_title);
    setActiveTab('prefixes');
  };

  const handleSaveRunnerPath = (runnerId: string, overridePath?: string) => {
    const path = (overridePath ?? runnerPathInputs[runnerId] ?? '').trim();
    sendCommand('configure_wine_runner', { runner_id: runnerId, exe_path: path });
    if (overridePath !== undefined) {
      setRunnerPathInputs((prev) => ({ ...prev, [runnerId]: overridePath }));
    }
    showNotice(path ? `Saved custom path for ${runnerId}.` : `Cleared custom path for ${runnerId}.`);
  };

  const handleSaveGameConfig = () => {
    if (!form.game_title.trim()) return;
    sendCommand('configure_wine_game', { ...form, game_title: form.game_title.trim() });
    showNotice(`Saved compatibility profile for ${form.game_title.trim()}.`);
  };

  const handleCreatePrefix = () => {
    if (!form.game_title.trim()) return;
    sendCommand('create_wine_prefix', { game_title: form.game_title.trim() });
    showNotice(`Created isolated prefix for ${form.game_title.trim()}.`);
  };

  const handleDeleteGameConfig = (gameTitle: string, e: React.MouseEvent) => {
    e.stopPropagation();
    sendCommand('delete_wine_game', { game_title: gameTitle });
    if (form.game_title.trim().toLowerCase() === gameTitle.trim().toLowerCase()) {
      setForm(DEFAULT_FORM);
    }
    showNotice(`Removed profile for ${gameTitle}.`);
  };

  const applyPreset = (preset: 'ge-async' | 'exp-nvapi' | 'wine-standalone') => {
    if (preset === 'ge-async') {
      setForm((f) => ({
        ...f,
        runner_id: 'ge-proton',
        dxvk_enabled: true,
        vkd3d_enabled: true,
        dxvk_async: true,
        esync: true,
        fsync: true,
        nvapi: false,
      }));
    } else if (preset === 'exp-nvapi') {
      setForm((f) => ({
        ...f,
        runner_id: 'proton-exp',
        dxvk_enabled: true,
        vkd3d_enabled: true,
        dxvk_async: true,
        esync: true,
        fsync: true,
        nvapi: true,
      }));
    } else {
      setForm((f) => ({
        ...f,
        runner_id: 'wine-ge',
        dxvk_enabled: true,
        vkd3d_enabled: false,
        dxvk_async: true,
        esync: true,
        fsync: false,
        nvapi: false,
      }));
    }
  };

  const handleLaunchGame = () => {
    if (!form.game_title.trim()) return;
    sendCommand('configure_wine_game', { ...form, game_title: form.game_title.trim() });
    sendCommand('launch_wine_game', {
      game_title: form.game_title.trim(),
      exe_path: form.exe_path.trim() || undefined,
    });
  };

  const handleDiagnose = (title?: string) => {
    const target = (title ?? diagTitle ?? form.game_title).trim();
    if (!target) return;
    setDiagTitle(target);
    sendCommand('diagnose_wine_log', { game_title: target });
    setActiveTab('diagnostics');
  };

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-6 pt-12 sm:pt-14"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl max-h-[85vh] min-w-0 flex flex-col bg-[#0c0e14] border border-rose-500/25 rounded-2xl shadow-[0_0_50px_rgba(244,63,94,0.12)] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center">
              <Wine className="w-5 h-5 text-rose-400" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-lg font-black text-white uppercase tracking-wide">
                  Wine &amp; Proton Launcher
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0">
                  {wineState?.installed_count ?? 0} / {wineState?.total_supported ?? 5} Ready
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                Manage GE-Proton, Proton Experimental, Wine-GE runners, isolated WINEPREFIX sandboxes, and DXVK/VKD3D overrides.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => sendCommand('get_wine_state')}
              className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title="Refresh runners"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Platform notice on Windows / non-Linux */}
        {wineState && !isLinux && (
          <div className="mx-5 mt-4 flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 text-xs">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <div>
              <span className="font-bold">Windows Host Detected:</span> Native Windows games launch directly here. You can still pre-configure runners, isolated prefixes, DXVK/VKD3D flags, and inspect launch diagnostics for Linux / Steam Deck deployment.
            </div>
          </div>
        )}

        {/* Notifications */}
        {(savedNotice || errorMessage) && (
          <div className="mx-5 mt-3 space-y-2">
            {savedNotice && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {savedNotice}
              </div>
            )}
            {errorMessage && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/25 text-red-300 text-xs font-medium">
                <AlertTriangle className="w-3.5 h-3.5" />
                {errorMessage}
              </div>
            )}
          </div>
        )}

        {/* Tabs */}
        <div className="flex items-center gap-1 sm:gap-2 px-4 sm:px-5 pt-3 border-b border-white/10 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('runners')}
            className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'runners'
                ? 'border-rose-400 text-rose-300'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Wine className="w-3.5 h-3.5" />
            Runners ({runners.length || 5})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('prefixes')}
            className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'prefixes'
                ? 'border-rose-400 text-rose-300'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Prefixes &amp; Overrides ({gameConfigs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('diagnostics')}
            className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2.5 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'diagnostics'
                ? 'border-rose-400 text-rose-300'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Stethoscope className="w-3.5 h-3.5" />
            Diagnostics
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 min-w-0">
          {activeTab === 'runners' && (
            <div className="space-y-3">
              {runners.map((runner) => (
                <div
                  key={runner.id}
                  className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white">{runner.name}</span>
                        <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase rounded bg-white/5 text-zinc-300 border border-white/10">
                          {runner.kind}
                        </span>
                        {runner.is_installed ? (
                          <span className="flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" />
                            Installed{runner.version ? ` · ${runner.version}` : ''}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-zinc-500/15 text-zinc-400 border border-zinc-500/30">
                            Not Detected
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 mt-1">{runner.description}</p>
                      {runner.exe_path && (
                        <p className="text-[11px] font-mono text-zinc-500 mt-1 break-all">
                          {runner.exe_path}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setForm((f) => ({ ...f, runner_id: runner.id }));
                          setActiveTab('prefixes');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/15 border border-white/10 hover:border-rose-500/35 text-[10px] font-bold uppercase tracking-wider text-zinc-200 hover:text-rose-200 cursor-pointer transition-all"
                      >
                        Use in Profile
                      </button>
                      {runner.website && (
                        <a
                          href={runner.website}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-[10px] font-bold uppercase tracking-wider text-rose-300 hover:text-rose-200 transition-all"
                        >
                          Docs <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                    <input
                      type="text"
                      value={runnerPathInputs[runner.id] ?? runner.custom_exe_path ?? ''}
                      onChange={(e) =>
                        setRunnerPathInputs((prev) => ({ ...prev, [runner.id]: e.target.value }))
                      }
                      placeholder={`Custom path to ${runner.name} binary or folder`}
                      className="w-full min-w-0 flex-1 h-9 px-3 rounded-xl bg-black/45 border border-white/10 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500/50 font-mono"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      {(runnerPathInputs[runner.id] ?? runner.custom_exe_path ?? '') && (
                        <button
                          type="button"
                          onClick={() => handleSaveRunnerPath(runner.id, '')}
                          className="h-9 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-zinc-300 text-xs font-bold uppercase tracking-wider cursor-pointer transition-all"
                          title="Clear custom path"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSaveRunnerPath(runner.id)}
                        className="h-9 px-4 rounded-xl bg-gradient-to-r from-rose-500/25 to-rose-600/20 hover:from-rose-500/35 hover:to-rose-600/30 border border-rose-500/40 text-rose-100 text-xs font-bold uppercase tracking-wider cursor-pointer transition-all shadow-[0_0_15px_rgba(244,63,94,0.12)]"
                      >
                        Save Path
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'prefixes' && (
            <div className="space-y-4">
              {/* Saved configs list */}
              {gameConfigs.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-zinc-400">
                    Configured Game Prefixes
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {gameConfigs.map((cfg) => (
                      <div
                        key={cfg.slug}
                        role="button"
                        tabIndex={0}
                        onClick={() => loadConfigIntoForm(cfg)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') loadConfigIntoForm(cfg);
                        }}
                        className="text-left p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 transition-colors cursor-pointer group"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white truncate">{cfg.game_title}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`px-1.5 py-0.5 text-[9px] font-bold uppercase rounded border ${
                                cfg.prefix_exists
                                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                                  : 'bg-zinc-500/10 text-zinc-400 border-zinc-500/25'
                              }`}
                            >
                              {cfg.prefix_exists ? 'Prefix' : 'No Prefix'}
                            </span>
                            {cfg.log_exists && (
                              <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                                Log
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-rose-500/15 text-rose-300 border border-rose-500/25">
                              {cfg.runner_id}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteGameConfig(cfg.game_title, e)}
                              className="p-1 rounded hover:bg-red-500/20 text-zinc-500 hover:text-red-300 transition-colors cursor-pointer"
                              title="Delete profile"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <p className="text-[10px] font-mono text-zinc-500 truncate mt-1">{cfg.prefix_path}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Editor */}
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-black uppercase tracking-wider text-white">
                    Configure Game Compatibility Profile
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="flex items-center gap-1 text-[10px] text-zinc-400 mr-1">
                      <Sparkles className="w-3 h-3 text-rose-400" /> Presets:
                    </span>
                    <button
                      type="button"
                      onClick={() => applyPreset('ge-async')}
                      className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-zinc-200 cursor-pointer transition-colors"
                    >
                      GE-Proton + Async
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('exp-nvapi')}
                      className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-zinc-200 cursor-pointer transition-colors"
                    >
                      Proton Exp + NVAPI
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('wine-standalone')}
                      className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-zinc-200 cursor-pointer transition-colors"
                    >
                      Wine-GE Standalone
                    </button>
                  </div>
                </div>

                {actualLibraryGames.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mr-1">
                      Library Games:
                    </span>
                    {actualLibraryGames.slice(0, 8).map((g, i) => {
                      const title = g.title || g.name || '';
                      return (
                        <button
                          key={`${title}-chip-${i}`}
                          type="button"
                          onClick={() =>
                            setForm((f) => ({
                              ...f,
                              game_title: title,
                              exe_path: g.exe_path || g.path || f.exe_path,
                            }))
                          }
                          className={`px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-all truncate max-w-[190px] ${
                            form.game_title === title
                              ? 'bg-rose-500/20 border-rose-500/40 text-rose-200 font-bold'
                              : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-zinc-300'
                          }`}
                          title={`Select ${title} from Library`}
                        >
                          {title}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                      Game Title
                    </label>
                    <input
                      list="wine-library-games"
                      type="text"
                      value={form.game_title}
                      onChange={(e) => {
                        const val = e.target.value;
                        const matched = actualLibraryGames.find(
                          (g) => (g.title || g.name || '').toLowerCase() === val.trim().toLowerCase()
                        );
                        setForm((f) => ({
                          ...f,
                          game_title: val,
                          exe_path: matched?.exe_path || matched?.path || f.exe_path,
                        }));
                      }}
                      placeholder="e.g. Need for Speed Heat"
                      className="w-full h-9 px-3 rounded-xl bg-black/45 border border-white/10 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500/50"
                    />
                    <datalist id="wine-library-games">
                      {actualLibraryGames.map((g, i) => {
                        const title = g.title || g.name || '';
                        return title ? <option key={`${title}-${i}`} value={title} /> : null;
                      })}
                    </datalist>
                  </div>

                  <div ref={runnerMenuRef} className="relative">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                      Runner
                    </label>
                    {(() => {
                      const runnerOptions = runners.length
                        ? runners
                        : [
                            { id: 'ge-proton', name: 'GE-Proton', kind: 'PROTON', is_installed: false },
                            { id: 'proton-exp', name: 'Proton Experimental', kind: 'PROTON', is_installed: false },
                            { id: 'proton-9', name: 'Proton 9', kind: 'PROTON', is_installed: false },
                            { id: 'wine-ge', name: 'Wine-GE', kind: 'WINE', is_installed: false },
                            { id: 'system-wine', name: 'System Wine', kind: 'WINE', is_installed: false },
                          ];
                      const selectedRunner = runnerOptions.find((r) => r.id === form.runner_id) || runnerOptions[0];
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() => setRunnerMenuOpen((o) => !o)}
                            className={`w-full h-9 px-3 rounded-xl bg-black/45 border text-xs text-white flex items-center justify-between gap-2 cursor-pointer transition-all ${
                              runnerMenuOpen
                                ? 'border-rose-500/60 ring-1 ring-rose-500/25'
                                : 'border-white/10 hover:border-white/25'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="font-semibold truncate">{selectedRunner.name}</span>
                              <span className="px-1.5 py-0.5 text-[9px] font-mono uppercase rounded bg-white/5 text-zinc-400 border border-white/10 shrink-0">
                                {selectedRunner.kind}
                              </span>
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform duration-150 ${
                                runnerMenuOpen ? 'rotate-180 text-rose-400' : ''
                              }`}
                            />
                          </button>

                          {runnerMenuOpen && (
                            <div className="absolute left-0 right-0 top-full mt-1.5 p-1.5 rounded-xl bg-[#0e111a]/98 border border-rose-500/30 backdrop-blur-xl shadow-[0_14px_35px_rgba(0,0,0,0.8)] z-50 space-y-1">
                              {runnerOptions.map((r) => {
                                const isSelected = r.id === form.runner_id;
                                return (
                                  <button
                                    key={r.id}
                                    type="button"
                                    onClick={() => {
                                      setForm((f) => ({ ...f, runner_id: r.id }));
                                      setRunnerMenuOpen(false);
                                    }}
                                    className={`w-full px-2.5 py-2 rounded-lg text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-all ${
                                      isSelected
                                        ? 'bg-rose-500/15 text-rose-200 border border-rose-500/30'
                                        : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white border border-transparent'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <span className="font-semibold truncate">{r.name}</span>
                                      <span className="px-1.5 py-0.5 text-[9px] font-mono uppercase rounded bg-white/5 text-zinc-400 border border-white/10">
                                        {r.kind}
                                      </span>
                                    </span>
                                    {isSelected && <Check className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                    Windows Executable Path
                  </label>
                  <input
                    type="text"
                    value={form.exe_path}
                    onChange={(e) => setForm((f) => ({ ...f, exe_path: e.target.value }))}
                    placeholder="/games/EldenRing/Game/eldenring.exe"
                    className="w-full px-3 py-2 rounded-lg bg-black/40 border border-white/10 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500/50 font-mono"
                  />
                </div>

                {/* Toggles */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  {[
                    { key: 'dxvk_enabled', label: 'DXVK (D3D9–11)' },
                    { key: 'vkd3d_enabled', label: 'VKD3D (D3D12)' },
                    { key: 'dxvk_async', label: 'DXVK Async' },
                    { key: 'esync', label: 'ESYNC' },
                    { key: 'fsync', label: 'FSYNC' },
                    { key: 'nvapi', label: 'NVAPI / DLSS' },
                  ].map((item) => {
                    const checked = form[item.key as keyof typeof form] as boolean;
                    return (
                      <label
                        key={item.key}
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-all ${
                          checked
                            ? 'bg-rose-500/12 border-rose-500/35 text-white'
                            : 'bg-black/30 border-white/10 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, [item.key]: e.target.checked }))
                          }
                          className="accent-rose-500"
                        />
                        <span className="font-medium">{item.label}</span>
                      </label>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                      WINEDLLOVERRIDES
                    </label>
                    <input
                      type="text"
                      value={form.dll_overrides}
                      onChange={(e) => setForm((f) => ({ ...f, dll_overrides: e.target.value }))}
                      placeholder="dinput8=n,b;winmm=n,b"
                      className="w-full px-3 py-2 rounded-lg bg-black/40 border border-white/10 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500/50 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                      Launch Arguments
                    </label>
                    <input
                      type="text"
                      value={form.launch_args}
                      onChange={(e) => setForm((f) => ({ ...f, launch_args: e.target.value }))}
                      placeholder="-fullscreen -skipintro"
                      className="w-full px-3 py-2 rounded-lg bg-black/40 border border-white/10 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500/50 font-mono"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleSaveGameConfig}
                    disabled={!form.game_title.trim()}
                    className="h-9 flex items-center gap-1.5 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 border border-white/15 text-white text-xs font-bold uppercase tracking-wider cursor-pointer transition-all"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Profile
                  </button>
                  <button
                    type="button"
                    onClick={handleCreatePrefix}
                    disabled={!form.game_title.trim()}
                    className="h-9 flex items-center gap-1.5 px-4 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-40 border border-indigo-500/35 text-indigo-200 text-xs font-bold uppercase tracking-wider cursor-pointer transition-all"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    Init Prefix
                  </button>
                  <button
                    type="button"
                    onClick={handleLaunchGame}
                    disabled={!form.game_title.trim()}
                    className="h-9 flex items-center gap-1.5 px-5 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500 disabled:opacity-40 border border-rose-400/50 text-white text-xs font-black uppercase tracking-wider cursor-pointer transition-all shadow-[0_0_20px_rgba(244,63,94,0.25)]"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Launch via Runner
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDiagnose(form.game_title)}
                    disabled={!form.game_title.trim()}
                    className="h-9 flex items-center gap-1.5 px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-40 border border-white/10 text-zinc-300 text-xs font-bold uppercase tracking-wider cursor-pointer transition-all"
                  >
                    <Stethoscope className="w-3.5 h-3.5" />
                    Scan Log
                  </button>
                </div>

                {/* Live Command Preview */}
                <div className="p-2.5 rounded-lg bg-black/50 border border-white/10 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                      <Terminal className="w-3 h-3 text-rose-400" />
                      Linux / Steam Deck Launch Command Preview
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('cmd-preview', commandPreview)}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] text-zinc-300 cursor-pointer transition-colors"
                    >
                      {copiedKey === 'cmd-preview' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      {copiedKey === 'cmd-preview' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p className="text-[11px] font-mono text-zinc-300 break-all leading-relaxed">
                    {commandPreview}
                  </p>
                </div>

                {launchStatus && (
                  <div
                    className={`mt-2 p-3 rounded-lg border text-xs ${
                      launchStatus.success
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    }`}
                  >
                    <p className="font-semibold">
                      {launchStatus.success
                        ? 'Game launched via Wine/Proton runner.'
                        : launchStatus.error || 'Launch did not start.'}
                    </p>
                    {launchStatus.command && (
                      <p className="font-mono text-[11px] opacity-80 mt-1 break-all">
                        {launchStatus.command.join(' ')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'diagnostics' && (
            <div className="space-y-4">
              {gameConfigs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 mr-1">
                    Configured Games:
                  </span>
                  {gameConfigs.map((cfg) => (
                    <button
                      key={cfg.slug}
                      type="button"
                      onClick={() => handleDiagnose(cfg.game_title)}
                      className={`px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
                        diagTitle === cfg.game_title
                          ? 'bg-rose-500/20 border-rose-500/40 text-rose-200 font-bold'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-300'
                      }`}
                    >
                      {cfg.game_title}
                      {cfg.log_exists ? ' •' : ''}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  list="wine-configured-games"
                  type="text"
                  value={diagTitle}
                  onChange={(e) => setDiagTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && diagTitle.trim()) {
                      handleDiagnose(diagTitle);
                    }
                  }}
                  placeholder="Enter game title to scan its prefix launch.log"
                  className="flex-1 h-9 px-3 rounded-xl bg-black/45 border border-white/10 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-rose-500/50"
                />
                <datalist id="wine-configured-games">
                  {gameConfigs.map((cfg) => (
                    <option key={cfg.slug} value={cfg.game_title} />
                  ))}
                </datalist>
                <button
                  type="button"
                  onClick={() => handleDiagnose(diagTitle)}
                  disabled={!diagTitle.trim()}
                  className="h-9 flex items-center justify-center gap-1.5 px-4 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 disabled:opacity-40 border border-rose-500/35 text-rose-100 text-xs font-bold uppercase tracking-wider cursor-pointer transition-all shrink-0"
                >
                  <Stethoscope className="w-3.5 h-3.5" />
                  Scan Launch Log
                </button>
              </div>

              {diagnosticReport ? (
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{diagnosticReport.game_title}</span>
                    <span className="text-[11px] text-zinc-400">{diagnosticReport.message}</span>
                  </div>
                  <p className="text-[10px] font-mono text-zinc-500 break-all">{diagnosticReport.log_path}</p>

                  {diagnosticReport.findings.length > 0 && (
                    <div className="space-y-2">
                      {diagnosticReport.findings.map((finding, idx) => (
                        <div
                          key={`${finding.category}-${idx}`}
                          className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 space-y-1"
                        >
                          <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                            <span>{finding.category}</span>
                            <span className="font-mono text-[10px] text-amber-300/80">
                              ({finding.match})
                            </span>
                          </div>
                          <p className="text-xs text-zinc-300">{finding.recommendation}</p>
                          {finding.winetricks_hint && (
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <p className="text-[11px] font-mono text-rose-300">
                                winetricks {finding.winetricks_hint}
                              </p>
                              <button
                                type="button"
                                onClick={() => copyText(`wt-${idx}`, `winetricks ${finding.winetricks_hint}`)}
                                className="flex items-center gap-1 px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] text-zinc-200 cursor-pointer transition-colors shrink-0"
                              >
                                {copiedKey === `wt-${idx}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                                {copiedKey === `wt-${idx}` ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {diagnosticReport.log_tail && diagnosticReport.log_tail.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        Latest Log Tail ({diagnosticReport.log_tail.length} lines)
                      </p>
                      <pre className="p-3 rounded-lg bg-black/50 border border-white/10 text-[11px] font-mono text-zinc-300 overflow-x-auto max-h-48 leading-relaxed">
                        {diagnosticReport.log_tail.join('\n')}
                      </pre>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8 text-center rounded-xl bg-white/[0.02] border border-white/10 text-xs text-zinc-400">
                  Run a log scan for any configured game prefix to detect missing .NET, VC++, DirectX, Vulkan, or Media Foundation runtimes.
                </div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
};
