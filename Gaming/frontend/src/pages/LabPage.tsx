import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Zap, Activity, Thermometer, Cpu, ShieldAlert, Wind, Flame, Info, Gauge, 
  Download, Copy, Check, Play, Square, Trash2, AlertTriangle, Sparkles, X 
} from "lucide-react";
import type { TelemetryState, BenchmarkSummary } from "../types/telemetry";
import { useAuth } from '../lib/safeClerk';

const colorMap: Record<string, string> = {
  blue: "bg-blue-500",
  emerald: "bg-neon-yellow",
  orange: "bg-orange-500"
};

const metricExplanations: Record<string, string> = {
  cpuHeadroom: "The unused processing capacity of your CPU. Higher headroom means your processor has more reserve power to handle sudden spikes in game complexity.",
  gpuHeadroom: "The unused rendering capacity of your graphics card. High headroom ensures stable framerates and prevents frame drops during intense scenes.",
  vramLoad: "The percentage of video memory currently in use. Exceeding VRAM capacity forces the GPU to fetch assets from slower system RAM, causing major lag spikes.",
  bottleneck: "AI analysis of your hardware balance. Identifies whether the CPU or GPU is limiting your performance in the current game profile.",
  perfScore: "A dynamic real-time evaluation (out of 100) of system output efficiency. Factors in thermals, clock rates, and frame rate consistency.",
  stability: "Measures frametime consistency over the last 10 samples. Higher percentages mean smooth pacing and minimal micro-stuttering.",
  fanSpeed: "The rotational speed of your cooling fans. Automatically managed by the AI engine to balance temperature control and noise level.",
  powerTarget: "The current power consumed by your graphics card relative to its maximum design limit. Determines the ceiling for GPU core clocks.",
  cooling: "A rolling historical chart of your hardware temperatures. The AI monitors these curves to apply preemptive cooling adjustments.",
  interventions: "Real-time adjustments performed dynamically by the AI daemon to optimize cache allocation, CPU priority, and cooling profiles based on system load."
};

const InfoTooltip: React.FC<{
  explanation: string;
  align?: "left" | "right" | "center";
  position?: "top" | "bottom";
}> = ({ explanation, align = "left", position = "top" }) => {
  const alignClasses = {
    left: "left-0",
    right: "right-0",
    center: "left-1/2 -translate-x-1/2"
  };
  const arrowClasses = {
    left: "left-4",
    right: "right-4",
    center: "left-1/2 -translate-x-1/2"
  };

  const posClass = position === "top" ? "bottom-full mb-2" : "top-full mt-2";
  const arrowPosClass = position === "top"
    ? "top-full -mt-1 border-t-[#0a0a0f]"
    : "bottom-full -mb-1 border-b-[#0a0a0f]";

  return (
    <div className="relative group/tooltip inline-block shrink-0">
      <span className="p-0.5 hover:bg-white/5 rounded-full cursor-pointer text-zinc-600 hover:text-neon-green transition-colors block">
        <Info className="w-3.5 h-3.5" />
      </span>
      <div className={`absolute ${posClass} ${alignClasses[align]} w-60 p-3 bg-[#0a0a0f] border border-white/10 text-[10px] text-zinc-400 rounded-xl shadow-2xl opacity-0 invisible group-hover/tooltip:opacity-100 group-hover/tooltip:visible transition-all duration-200 z-50 pointer-events-none normal-case leading-relaxed font-medium`}>
        {explanation}
        <div className={`absolute ${arrowPosClass} ${arrowClasses[align]} border-4 border-transparent`} />
      </div>
    </div>
  );
};

const HeadroomCard: React.FC<{
  label: string;
  value: number;
  color: string;
  explanationKey: string;
  tooltipAlign?: "left" | "right" | "center";
}> = ({ label, value, color, explanationKey, tooltipAlign = "left" }) => (
  <div className="bg-gradient-to-br from-white/[0.08] to-transparent border border-white/15 rounded-2xl p-4 sm:p-6 shadow-[0_0_15px_rgba(118,185,0,0.03)] flex flex-col justify-between min-w-0">
    <div className="flex items-center justify-between gap-2 mb-3">
      <div className="flex items-center gap-2 min-w-0">
        <Cpu className="w-3 h-3 text-zinc-500 shrink-0" />
        <span className="text-[9px] font-black text-zinc-500 uppercase tracking-widest truncate">
          {label}
        </span>
      </div>
      <InfoTooltip explanation={metricExplanations[explanationKey]} align={tooltipAlign} position="bottom" />
    </div>
    <div className="mb-2">
      <span className="text-2xl sm:text-3xl font-black text-white leading-none">
        {value}%
      </span>
    </div>
    <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${value}%` }}
        transition={{ duration: 0.6, ease: "easeOut" }}
        className={`h-full ${colorMap[color] || "bg-zinc-500"}`}
      />
    </div>
  </div>
);

type CoolingMode = "silent" | "balanced" | "max";

const LabPage: React.FC<{
  state: TelemetryState | null;
  sendCommand: (type: string, payload?: any) => void;
}> = ({ state, sendCommand }) => {
  const { userId } = useAuth();
  const [stabilityHistory, setStabilityHistory] = useState<number[]>(Array(10).fill(0));
  const [tempHistory, setTempHistory] = useState<number[]>([]);
  const [coolingMode, setCoolingMode] = useState<CoolingMode>("balanced");
  const [coolingFeedback, setCoolingFeedback] = useState<string | null>(null);

  // Benchmark suite state & callbacks
  const [copiedReport, setCopiedReport] = useState(false);
  const isBenchmarkRecording = Boolean(state?.benchmark_recording);

  // One-Click Game Mode & System Health State
  const isGameModeActive = Boolean(state?.game_mode_status?.active || (state as any)?.optimization_status?.active);
  const [memoryCleanedMsg, setMemoryCleanedMsg] = useState<string | null>(null);
  const [isCrashModalOpen, setIsCrashModalOpen] = useState(false);

  const handleToggleGameMode = useCallback(() => {
    if (isGameModeActive) {
      sendCommand("disable_game_mode", {});
      sendCommand("revert_optimization", { userId });
    } else {
      sendCommand("enable_game_mode", { power_mode: "max", userId });
    }
  }, [isGameModeActive, sendCommand, userId]);

  const handleCleanMemory = useCallback(() => {
    sendCommand("clean_standby_memory", {});
    setMemoryCleanedMsg("Working sets compacted");
    setTimeout(() => setMemoryCleanedMsg(null), 3000);
  }, [sendCommand]);

  const cachedSummary: BenchmarkSummary | null = useMemo(() => {
    if (state?.benchmark_summary) return state.benchmark_summary;
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('mc_latest_benchmark_summary');
        if (saved) return JSON.parse(saved);
      } catch (_) {}
    }
    return null;
  }, [state?.benchmark_summary]);

  const handleToggleBenchmark = useCallback(() => {
    if (isBenchmarkRecording) {
      sendCommand("stop_benchmark_session");
    } else {
      sendCommand("start_benchmark_session");
    }
  }, [isBenchmarkRecording, sendCommand]);

  const handleOpenBenchmarkModal = useCallback(() => {
    window.dispatchEvent(new CustomEvent("open-benchmark-modal", { detail: cachedSummary }));
  }, [cachedSummary]);

  const handleExportJson = useCallback((summary: BenchmarkSummary | null) => {
    if (!summary) return;
    const jsonStr = JSON.stringify(summary, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `benchmark_${(summary.game_title || "session").toLowerCase().replace(/\s+/g, "_")}_${summary.timestamp || Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  const handleCopyReport = useCallback((summary: BenchmarkSummary | null) => {
    if (!summary) return;
    const dateStr = summary.timestamp ? new Date(summary.timestamp * 1000).toLocaleString() : new Date().toLocaleString();
    const text = [
      `# ⚡ Mission Control Benchmark Report`,
      `**Game:** ${summary.game_title || "Game Benchmark"}`,
      `**Date:** ${dateStr}`,
      `---`,
      `- **Average FPS:** ${summary.avg_fps} FPS`,
      `- **1% Low:** ${summary.one_percent_low} FPS`,
      `- **Min / Max FPS:** ${summary.min_fps} / ${summary.max_fps} FPS`,
      `- **Total Frames:** ${summary.total_frames?.toLocaleString() ?? 0}`,
      `- **GPU Utilization / Temp:** ${summary.gpu_avg_pct ?? 0}% @ ${summary.gpu_max_temp ?? 0}°C`,
      `- **CPU Utilization / Temp:** ${summary.cpu_avg_pct ?? 0}% @ ${summary.cpu_max_temp ?? 0}°C`,
      `- **Peak VRAM:** ${summary.vram_max_mb ? Math.round(summary.vram_max_mb) : 0} MB`,
      `- **Bottleneck Assessment:** ${summary.bottleneck?.toUpperCase() ?? "BALANCED"}`
    ].join("\n");
    navigator.clipboard.writeText(text);
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 2000);
  }, []);

  // Refs to track last update time (debounce history updates)
  const lastHistoryUpdateRef = useRef<number>(0);
  const lastTempUpdateRef = useRef<number>(0);
  const HISTORY_UPDATE_INTERVAL = 150; // Stability history debounce
  const TEMP_SAMPLE_INTERVAL = 1000; // Real 30s thermal timeline (1 sample/sec)

  // Track if we've recently sent a VRAM warning to avoid notification spam
  const vramWarningSentRef = useRef<boolean>(false);

  const isGameActive = !!(
    state?.is_game_active ||
    (state as any)?.game_mode_manual ||
    (state as any)?.optimization_status?.active
  );

  useEffect(() => {
    if ((state as any)?.cooling_mode) {
      setCoolingMode((state as any).cooling_mode as CoolingMode);
    }
  }, [(state as any)?.cooling_mode]);

  // Debounced history updates - track real telemetry only (no random jitter)
  useEffect(() => {
    if (!state) return;
    const now = Date.now();
    if (now - lastHistoryUpdateRef.current < HISTORY_UPDATE_INTERVAL) {
      return;
    }
    lastHistoryUpdateRef.current = now;

    const rawTemp = state.gpu_metrics?.temp ?? state.gpu_metrics?.temperature ?? state.cpu_temp ?? 0;
    const temp = (typeof rawTemp === 'number' && !isNaN(rawTemp) && rawTemp > 0) ? rawTemp : 0;

    setStabilityHistory(prev => {
      const fps = state.fps ?? 0;
      let val: number;
      if (isGameActive && fps > 5) {
        val = Math.max(0, Math.min(100, fps * 1.66));
      } else {
        // Real system headroom stability computed from live CPU, RAM, and temperature
        const cpu = typeof state.cpu_pct === 'number' ? state.cpu_pct : 0;
        const mem = typeof state.mem_pct === 'number' ? state.mem_pct : 0;
        let score = 100;
        if (mem > 80) score -= (mem - 80) * 1.2;
        if (cpu > 75) score -= (cpu - 75) * 1.0;
        if (temp > 75) score -= (temp - 75) * 1.5;
        val = Math.max(0, Math.min(100, Math.round(score)));
      }
      return [...prev.slice(1), val];
    });

    // Sample real temperature at 1Hz for a meaningful 30-second thermal timeline
    if (temp > 0 && now - lastTempUpdateRef.current >= TEMP_SAMPLE_INTERVAL) {
      lastTempUpdateRef.current = now;
      setTempHistory(prev => [...prev.slice(-29), temp]);
    }
  }, [state, isGameActive]);

  useEffect(() => {
    if (!coolingFeedback) return;
    const t = setTimeout(() => setCoolingFeedback(null), 3000);
    return () => clearTimeout(t);
  }, [coolingFeedback]);

  const avgStability = useMemo(() => stabilityHistory.reduce((a, b) => a + b, 0) / 10, [stabilityHistory]);
  const hasTelemetry = Boolean(state);
  const stabilityPercent = useMemo(() =>
    hasTelemetry ? Math.min(99.9, avgStability).toFixed(1) : "0.0",
    [hasTelemetry, avgStability]
  );

  // Auto-scaled real thermal chart + Min / Avg / Max stats
  const { pathD, areaD, tempMin, tempAvg, tempMax } = useMemo(() => {
    if (tempHistory.length === 0) {
      return { pathD: "", areaD: "", tempMin: null, tempAvg: null, tempMax: null };
    }
    const minVal = Math.min(...tempHistory);
    const maxVal = Math.max(...tempHistory);
    const avgVal = tempHistory.reduce((a, b) => a + b, 0) / tempHistory.length;
    const pad = Math.max(3, (maxVal - minVal) * 0.45);
    const yMin = minVal - pad;
    const yMax = maxVal + pad;
    const span = Math.max(1, yMax - yMin);
    const step = tempHistory.length > 1 ? 100 / (tempHistory.length - 1) : 100;

    const pts = tempHistory.map((t, i) => {
      const x = tempHistory.length > 1 ? i * step : 100;
      const y = 38 - Math.max(2, Math.min(36, ((t - yMin) / span) * 34));
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const pathD = tempHistory.length === 1
      ? `M0,${pts[0].split(",")[1]} L100,${pts[0].split(",")[1]}`
      : pts.join(" ");
    const areaD = `${pathD} L100,40 L0,40 Z`;
    return {
      pathD,
      areaD,
      tempMin: Math.round(minVal),
      tempAvg: Math.round(avgVal),
      tempMax: Math.round(maxVal),
    };
  }, [tempHistory]);

  // Memoize real CPU calculations (no random jitter)
  const { cpuHeadroom, cpuPctVal } = useMemo(() => {
    const baseCpuPct = (state && typeof state.cpu_pct === 'number' && !isNaN(state.cpu_pct)) ? state.cpu_pct : 0;
    const cpuPctVal = Math.round(Math.max(0, Math.min(100, baseCpuPct)));
    const cpuHeadroom = Math.round(Math.max(0, Math.min(100, 100 - cpuPctVal)));
    return { cpuHeadroom, cpuPctVal };
  }, [state?.cpu_pct]);

  // Memoize real GPU calculations (no random jitter)
  const { gpuHeadroom, vramLoad } = useMemo(() => {
    const gpuUtilVal = state?.gpu_metrics?.utilization ?? state?.gpu_metrics?.gpu_util;
    const baseGpuUtil = (gpuUtilVal !== undefined && typeof gpuUtilVal === 'number' && !isNaN(gpuUtilVal)) ? gpuUtilVal : 0;
    const gpuHeadroom = Math.round(Math.max(0, Math.min(100, 100 - baseGpuUtil)));
    const baseVramLoad = (state?.gpu_metrics?.vram_percent !== undefined && typeof state?.gpu_metrics?.vram_percent === 'number' && !isNaN(state?.gpu_metrics?.vram_percent)) ? state.gpu_metrics.vram_percent : 0;
    const vramLoad = Math.round(Math.max(0, Math.min(100, baseVramLoad)));
    return { gpuHeadroom, vramLoad };
  }, [state?.gpu_metrics]);

  // Roadmap Item 4: HUD Notification & Native Toast Integration
  useEffect(() => {
    if (vramLoad > 90) {
      if (!vramWarningSentRef.current) {
        vramWarningSentRef.current = true;

        // Trigger native OS notification
        if ("Notification" in window && Notification.permission !== "denied") {
          Notification.requestPermission().then(permission => {
            if (permission === "granted") {
              new Notification("⚠️ VRAM Warning", {
                body: `VRAM running critically high (${Math.round(vramLoad)}% used) - Stealth Boost applied.`
              });
            }
          });
        }
      }
    } else if (vramLoad < 80) {
      // Reset the warning lock when VRAM drops back to a safe level
      vramWarningSentRef.current = false;
    }
  }, [vramLoad]);

  // Memoize real fan speed (no simulated fallback)
  const fanSpeed = useMemo(() => {
    const fanSpeedRaw = state?.gpu_metrics?.fan_speed;
    if (typeof fanSpeedRaw === 'number' && !isNaN(fanSpeedRaw) && fanSpeedRaw > 0) {
      return Math.round(Math.max(0, Math.min(100, fanSpeedRaw)));
    }
    return null;
  }, [state?.gpu_metrics?.fan_speed]);

  // Memoize real GPU power draw & limit (no simulated fallback)
  const { powerTarget, powerLabel } = useMemo(() => {
    const powerDrawRaw = state?.gpu_metrics?.power_draw;
    const maxLimitRaw = state?.gpu_metrics?.power_limit_max;
    const powerLimitRaw = state?.gpu_metrics?.power_limit;

    const hasDraw = typeof powerDrawRaw === 'number' && !isNaN(powerDrawRaw) && powerDrawRaw >= 0;
    const rawLimit = (typeof maxLimitRaw === 'number' && !isNaN(maxLimitRaw) && maxLimitRaw > 0)
      ? maxLimitRaw
      : (typeof powerLimitRaw === 'number' && !isNaN(powerLimitRaw) && powerLimitRaw > 0)
        ? powerLimitRaw
        : null;

    if (!hasDraw) {
      return { powerTarget: 0, powerLabel: '—' };
    }
    if (!rawLimit) {
      return { powerTarget: 0, powerLabel: `${powerDrawRaw.toFixed(1)}W` };
    }

    const powerPercent = Math.min(100, Math.round((powerDrawRaw / rawLimit) * 100));
    const limitTag = maxLimitRaw && maxLimitRaw > 0 ? 'MAX' : 'LIMIT';
    return {
      powerTarget: powerPercent,
      powerLabel: `${powerDrawRaw.toFixed(1)}W / ${rawLimit.toFixed(0)}W ${limitTag} (${powerPercent}%)`,
    };
  }, [state?.gpu_metrics?.power_draw, state?.gpu_metrics?.power_limit, state?.gpu_metrics?.power_limit_max]);

  // Memoize real temperature (no simulated fallback)
  const { currentTemp, tempColor } = useMemo(() => {
    const rawTemp = state?.gpu_metrics?.temp ?? state?.gpu_metrics?.temperature ?? state?.cpu_temp ?? 0;
    const temp = (typeof rawTemp === 'number' && !isNaN(rawTemp) && rawTemp > 0) ? Math.round(rawTemp) : null;
    const color = temp === null ? '#71717a' : temp >= 85 ? '#f43f5e' : temp >= 70 ? '#f97316' : '#76b900';
    return { currentTemp: temp, tempColor: color };
  }, [state?.gpu_metrics?.temp, state?.gpu_metrics?.temperature, state?.cpu_temp]);

  // Memoize handler
  const handleCoolingMode = useCallback((mode: CoolingMode) => {
    setCoolingMode(mode);
    sendCommand("set_cooling_mode", { mode, userId });
    const labels: Record<CoolingMode, string> = {
      silent: fanSpeed !== null
        ? "Silent mode applied — low power target"
        : "Windows Power Saver applied. Adjust chassis fans in your OEM app.",
      balanced: fanSpeed !== null
        ? "Balanced mode restored"
        : "Windows Balanced plan restored. Chassis fans are OEM-managed.",
      max: fanSpeed !== null
        ? "Max Cooling engaged — full power target"
        : "Windows High Performance applied. Set max fans in your OEM app.",
    };
    setCoolingFeedback(labels[mode]);
  }, [sendCommand, userId, fanSpeed]);


  return (
    <div className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 flex flex-col gap-y-5 sm:gap-y-7 overflow-y-auto overflow-x-hidden custom-scrollbar">

      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-2xl sm:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-neon-green to-white drop-shadow-[0_0_12px_rgba(118, 185, 0,0.8)] tracking-tighter uppercase mb-0.5 leading-none">
            Performance &amp; Stability Lab
          </h2>
          <p className="text-[11px] font-bold text-zinc-500">
            Real-time Bottleneck Detection &amp; AI-Managed Optimizations
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className={`w-1.5 h-1.5 rounded-full ${state ? "bg-neon-yellow shadow-[0_0_5px_#10b981]" : "bg-zinc-600"}`} />
          <span className={`text-[9px] font-black uppercase tracking-widest ${state ? "text-neon-yellow" : "text-zinc-500"}`}>
            Neural Engine: {state ? "Available" : "Standby"}
          </span>
        </div>
      </div>

      {/* ── One-Click Game Mode & Tactical System Control ── */}
      <div className="relative bg-gradient-to-br from-[#0e0e14]/90 via-[#09090e]/95 to-[#050508]/98 border border-white/10 hover:border-white/20 rounded-3xl p-5 sm:p-6 shadow-[0_16px_40px_rgba(0,0,0,0.6)] flex flex-col gap-5 min-w-0 shrink-0 overflow-hidden group transition-all duration-300">
        {/* Subtle Ambient Radial Lighting & Top Cyber Highlight */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-neon-green/[0.04] rounded-full blur-[100px] pointer-events-none -translate-y-1/2 translate-x-1/2" />
        <div className="absolute top-0 left-8 right-8 h-px bg-gradient-to-r from-transparent via-neon-green/25 to-transparent pointer-events-none" />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10 min-w-0">
          <div className="flex items-start gap-4 min-w-0 flex-1">
            <div className={`relative w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 shadow-lg transition-all duration-300 ${
              isGameModeActive
                ? 'bg-gradient-to-br from-neon-green/20 to-neon-green/5 border-neon-green/50 text-neon-green shadow-[0_0_24px_rgba(118,185,0,0.35)]'
                : 'bg-gradient-to-br from-white/[0.06] to-white/[0.01] border-white/10 text-zinc-400 group-hover:border-neon-green/30 group-hover:text-neon-green group-hover:shadow-[0_0_15px_rgba(118,185,0,0.15)]'
            }`}>
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-sm sm:text-base font-black text-white tracking-wide uppercase">
                  One-Click Game Mode
                </h3>
                <span className={`px-2.5 py-0.5 rounded-full text-[8.5px] font-mono font-black uppercase tracking-widest flex items-center gap-1.5 transition-all shrink-0 ${
                  isGameModeActive
                    ? 'bg-neon-green/15 text-neon-green border border-neon-green/30 shadow-[0_0_12px_rgba(118,185,0,0.25)]'
                    : 'bg-white/5 text-zinc-400 border border-white/10'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${isGameModeActive ? 'bg-neon-green animate-pulse shadow-[0_0_6px_#76b900]' : 'bg-zinc-600'}`} />
                  {isGameModeActive ? 'Engaged & Active' : 'Standby / Nominal'}
                </span>
              </div>
              <p className="text-[11px] font-medium text-zinc-400 mt-1 leading-relaxed">
                Boosts power plan, clears standby RAM, and prioritizes active game processes.
              </p>
            </div>
          </div>

          {/* Action Controls */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0 pl-0 sm:pl-16 xl:pl-0">
            <button
              type="button"
              onClick={handleCleanMemory}
              className="px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-white/20 text-zinc-300 hover:text-white font-bold text-[10px] uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer active:scale-95 shadow-sm whitespace-nowrap"
              title="Clean Standby Memory"
            >
              <Trash2 className="w-3.5 h-3.5 text-amber-400" />
              <span>{memoryCleanedMsg || 'Purge Standby RAM'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleGameMode}
              className={`px-6 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest transition-all flex items-center gap-2.5 cursor-pointer active:scale-95 shadow-lg whitespace-nowrap ${
                isGameModeActive
                  ? 'bg-gradient-to-r from-red-600 to-rose-500 hover:from-red-500 hover:to-rose-400 text-white shadow-[0_0_25px_rgba(239,68,68,0.4)] border border-red-400/40'
                  : 'bg-gradient-to-r from-neon-green via-emerald-400 to-neon-green hover:brightness-110 text-black shadow-[0_0_25px_rgba(118,185,0,0.35)] border border-neon-green/50'
              }`}
            >
              <Zap className={`w-4 h-4 ${isGameModeActive ? 'text-white fill-current' : 'text-black fill-current'}`} />
              <span>{isGameModeActive ? 'Undo Game Mode' : 'Engage Game Mode'}</span>
            </button>
          </div>
        </div>

        {/* Live Optimization Status (Real-Time, With Icons) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-white/5 relative z-10 w-full">
          <div className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${
            isGameModeActive
              ? 'bg-neon-green/10 border-neon-green/30 text-neon-green'
              : 'bg-white/[0.02] border-white/5 text-zinc-400'
          }`}>
            <span className="flex items-center gap-2 text-[9.5px] font-mono font-bold uppercase tracking-wider">
              <Zap className={`w-3.5 h-3.5 shrink-0 ${isGameModeActive ? 'text-neon-green' : 'text-zinc-500'}`} />
              Power Plan
            </span>
            <span className="text-[9.5px] font-mono font-black uppercase">
              {isGameModeActive ? 'High Performance' : 'Balanced'}
            </span>
          </div>

          <div className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${
            memoryCleanedMsg
              ? 'bg-amber-500/10 border-amber-400/30 text-amber-300'
              : 'bg-white/[0.02] border-white/5 text-zinc-400'
          }`}>
            <span className="flex items-center gap-2 text-[9.5px] font-mono font-bold uppercase tracking-wider">
              <Cpu className={`w-3.5 h-3.5 shrink-0 ${memoryCleanedMsg ? 'text-amber-400' : 'text-zinc-500'}`} />
              Memory Load
            </span>
            <span className="text-[9.5px] font-mono font-black uppercase text-white">
              {memoryCleanedMsg || (typeof state?.mem_pct === 'number' ? `${Math.round(state.mem_pct)}%` : '—')}
            </span>
          </div>

          <div className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${
            isGameModeActive
              ? 'bg-cyan-500/10 border-cyan-400/30 text-cyan-300'
              : 'bg-white/[0.02] border-white/5 text-zinc-400'
          }`}>
            <span className="flex items-center gap-2 text-[9.5px] font-mono font-bold uppercase tracking-wider">
              <Activity className={`w-3.5 h-3.5 shrink-0 ${isGameModeActive ? 'text-cyan-400' : 'text-zinc-500'}`} />
              Game Mode
            </span>
            <span className="text-[9.5px] font-mono font-black uppercase">
              {isGameModeActive ? 'Engaged' : 'Standby'}
            </span>
          </div>
        </div>
      </div>

      {/* ── Benchmark Session & Export Suite ── */}
      <div className="relative bg-gradient-to-br from-[#0e0e14]/90 via-[#09090e]/95 to-[#050508]/98 border border-white/10 hover:border-white/20 rounded-3xl p-5 sm:p-6 shadow-[0_16px_40px_rgba(0,0,0,0.6)] flex flex-col gap-5 min-w-0 shrink-0 overflow-hidden group transition-all duration-300">
        {/* Subtle Ambient Radial Lighting & Top Cyber Highlight */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-cyan-500/[0.03] rounded-full blur-[100px] pointer-events-none -translate-y-1/2 translate-x-1/2" />
        <div className="absolute top-0 left-8 right-8 h-px bg-gradient-to-r from-transparent via-cyan-400/20 to-transparent pointer-events-none" />

        <div className="flex flex-col gap-4 relative z-10 min-w-0">
          <div className="flex items-start gap-4 min-w-0 flex-1">
            <div className={`relative w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 shadow-lg transition-all duration-300 ${
              isBenchmarkRecording
                ? 'bg-gradient-to-br from-red-500/20 to-rose-500/5 border-red-500/40 text-red-400 shadow-[0_0_20px_rgba(239,68,68,0.3)] animate-pulse'
                : 'bg-gradient-to-br from-white/[0.06] to-white/[0.01] border-white/10 text-zinc-400 group-hover:border-neon-green/30 group-hover:text-neon-green group-hover:shadow-[0_0_15px_rgba(118,185,0,0.15)]'
            }`}>
              <Gauge className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h3 className="text-sm sm:text-base font-black text-white tracking-wide uppercase">
                  Benchmark Session <span className="text-zinc-500 font-mono text-xs">&amp; Frametime Analysis</span>
                </h3>
                {isBenchmarkRecording ? (
                  <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 text-[8.5px] font-mono font-black uppercase tracking-widest animate-pulse shadow-[0_0_12px_rgba(239,68,68,0.25)] shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                    Recording Active
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-neon-green/10 border border-neon-green/20 text-neon-green text-[8.5px] font-mono font-black uppercase tracking-widest shadow-[0_0_8px_rgba(118,185,0,0.15)] shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-neon-green animate-pulse" />
                    Ready to Benchmark
                  </span>
                )}
              </div>
              <p className="text-[11px] font-medium text-zinc-400 mt-1.5 max-w-3xl leading-relaxed">
                Record 1% lows, frametime consistency curves, and thermal bottlenecks. Export publication-grade JSON and Markdown reports anytime.
              </p>

              {/* Quick Summary Chips if a session was recorded */}
              {cachedSummary && (
                <div className="flex items-center gap-2 sm:gap-3 flex-wrap mt-3.5 font-mono text-[10px]">
                  <span className="px-3 py-1 rounded-xl bg-white/[0.04] border border-white/10 text-zinc-300 font-bold">
                    Game: <span className="text-white font-black">{cachedSummary.game_title}</span>
                  </span>
                  <span className="px-3 py-1 rounded-xl bg-neon-green/10 border border-neon-green/25 text-neon-green font-bold shadow-[0_0_8px_rgba(118,185,0,0.15)]">
                    Avg: <span className="text-white font-black">{cachedSummary.avg_fps} FPS</span>
                  </span>
                  <span className="px-3 py-1 rounded-xl bg-neon-yellow/10 border border-neon-yellow/25 text-neon-yellow font-bold shadow-[0_0_8px_rgba(191,255,0,0.15)]">
                    1% Low: <span className="text-white font-black">{cachedSummary.one_percent_low} FPS</span>
                  </span>
                  <span className="px-3 py-1 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 font-bold">
                    Bottleneck: <span className="text-cyan-400 font-black uppercase">{cachedSummary.bottleneck ?? 'BALANCED'}</span>
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 flex-wrap shrink-0 pl-0 sm:pl-16 2xl:pl-0">
          <button
            type="button"
            onClick={handleToggleBenchmark}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl border text-xs font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95 ${
              isBenchmarkRecording
                ? 'bg-gradient-to-r from-red-600 to-rose-500 hover:from-red-500 hover:to-rose-400 text-white border-red-400/50 shadow-[0_0_20px_rgba(239,68,68,0.35)]'
                : 'bg-neon-green/10 hover:bg-neon-green/20 border-neon-green/30 text-neon-green hover:border-neon-green/50 shadow-[0_0_15px_rgba(118,185,0,0.15)]'
            }`}
          >
            {isBenchmarkRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Benchmark</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start Benchmark</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!cachedSummary}
            onClick={handleOpenBenchmarkModal}
            className="flex items-center gap-2 px-4 py-2.5 bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30 disabled:hover:bg-white/[0.04] disabled:cursor-not-allowed border border-white/10 hover:border-white/20 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-95 shadow-sm"
            title="Open comprehensive graphical benchmark summary report"
          >
            <Gauge className="w-3.5 h-3.5 text-neon-green" />
            <span>View Summary</span>
          </button>

          <button
            type="button"
            disabled={!cachedSummary}
            onClick={() => handleExportJson(cachedSummary)}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30 disabled:hover:bg-white/[0.04] disabled:cursor-not-allowed border border-white/10 hover:border-white/20 text-zinc-300 hover:text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-95 shadow-sm"
            title="Export raw benchmark metrics to JSON file"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            disabled={!cachedSummary}
            onClick={() => handleCopyReport(cachedSummary)}
            className="flex items-center gap-2 px-3.5 py-2.5 bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30 disabled:hover:bg-white/[0.04] disabled:cursor-not-allowed border border-white/10 hover:border-white/20 text-zinc-300 hover:text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer active:scale-95 shadow-sm"
            title="Copy formatted Markdown benchmark report to clipboard"
          >
            {copiedReport ? <Check className="w-3.5 h-3.5 text-neon-green" /> : <Copy className="w-3.5 h-3.5 text-amber-400" />}
            <span>{copiedReport ? 'Copied!' : 'Copy Report'}</span>
          </button>
          </div>
        </div>
      </div>

      {/* ── Headroom Row ── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 shrink-0">
        <HeadroomCard label="CPU Headroom" value={cpuHeadroom} color="blue" explanationKey="cpuHeadroom" tooltipAlign="left" />
        <HeadroomCard label="GPU Headroom" value={gpuHeadroom} color="emerald" explanationKey="gpuHeadroom" tooltipAlign="center" />
        <HeadroomCard label="VRAM Load" value={Math.round(vramLoad)} color="orange" explanationKey="vramLoad" tooltipAlign="right" />
      </div>

      {/* ── Main Grid ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-6">

        {/* ── LEFT: Bottleneck + Stability ── */}
        <div className="flex flex-col gap-4 h-full">

          {/* Bottleneck */}
          <div className="bg-white/[0.06] border border-white/15 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-4 flex-1 shadow-[0_0_15px_rgba(118, 185, 0,0.03)]">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-neon-green shrink-0" />
                  <h3 className="text-base font-black text-white tracking-tight">Bottleneck Analysis</h3>
                </div>
                <InfoTooltip explanation={metricExplanations.bottleneck} align="right" position="top" />
              </div>
              <p className="text-xs font-medium text-zinc-400 leading-relaxed">
                {(() => {
                  if (isGameActive) {
                    return state?.gpu_tip || state?.nvidia_tip || `AI managing Boost Mode optimizations. System set to Best Performance plan.`;
                  }
                  if (!hasTelemetry) {
                    return "Connecting to system telemetry...";
                  }
                  const memPct = Math.round(state?.mem_pct ?? 0);
                  if (memPct >= 88) {
                    return `Memory pressure high (${memPct}% RAM used). Close background apps before launching a game.`;
                  }
                  if (cpuPctVal >= 80) {
                    return `CPU load elevated (${cpuPctVal}%). Background tasks may limit minimum FPS.`;
                  }
                  if (currentTemp !== null && currentTemp >= 82) {
                    return `Thermal headroom tightening (${currentTemp}°C). Consider raising fan curve in your OEM app.`;
                  }
                  return `Balanced headroom — CPU ${cpuPctVal}% · RAM ${memPct}% · GPU ready (${gpuHeadroom}% free).`;
                })()}
              </p>
              {hasTelemetry && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {([
                    { label: "CPU", val: `${cpuPctVal}%`, hot: cpuPctVal >= 80 },
                    { label: "RAM", val: `${Math.round(state?.mem_pct ?? 0)}%`, hot: Math.round(state?.mem_pct ?? 0) >= 88 },
                    { label: "TEMP", val: currentTemp !== null ? `${currentTemp}°C` : "—", hot: currentTemp !== null && currentTemp >= 82 },
                  ]).map((item) => (
                    <div
                      key={item.label}
                      className={`px-2.5 py-2 rounded-xl border text-center ${
                        item.hot
                          ? "bg-amber-500/10 border-amber-500/25"
                          : "bg-black/25 border-white/5"
                      }`}
                    >
                      <span className="text-[8px] font-black uppercase tracking-widest text-zinc-500 block">
                        {item.label}
                      </span>
                      <span className={`text-xs font-mono font-black tabular-nums ${item.hot ? "text-amber-400" : "text-zinc-200"}`}>
                        {item.val}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {(() => {
              const liveScore = isGameActive
                ? (state?.perf_score ?? Math.round(avgStability))
                : Math.round(avgStability);
              const scoreTextColor = !hasTelemetry
                ? "text-zinc-500"
                : liveScore >= 80
                ? "text-neon-yellow"
                : liveScore >= 50
                ? "text-amber-400"
                : "text-rose-400";
              const scoreBarColor = !hasTelemetry
                ? "bg-white/10"
                : liveScore >= 80
                ? "bg-neon-yellow"
                : liveScore >= 50
                ? "bg-amber-400"
                : "bg-rose-400";
              return (
                <div className="p-4 bg-black/30 border border-white/8 rounded-2xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[9px] font-black text-zinc-400 uppercase tracking-widest">
                        {isGameActive ? "Performance Score" : "Live System Score"}
                      </p>
                      <InfoTooltip explanation={metricExplanations.perfScore} align="center" position="top" />
                    </div>
                    <span className={`text-xl font-black font-mono tabular-nums leading-none ${scoreTextColor}`}>
                      {hasTelemetry ? `${liveScore}` : "—"}
                      {hasTelemetry && <span className="text-[11px] font-bold text-zinc-500">/100</span>}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
                    <motion.div
                      animate={{ width: hasTelemetry ? `${Math.min(100, Math.max(0, liveScore))}%` : "0%" }}
                      transition={{ duration: 0.5, ease: "easeOut" }}
                      className={`h-full rounded-full ${scoreBarColor}`}
                    />
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Stability Monitor */}
          <div className="bg-white/[0.06] border border-white/15 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-[0_0_15px_rgba(118, 185, 0,0.03)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-zinc-400 shrink-0" />
                <h4 className="text-sm font-black text-white uppercase tracking-tight">Stability Monitor</h4>
                <InfoTooltip explanation={metricExplanations.stability} align="left" position="top" />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-zinc-500">
                  {!hasTelemetry ? "Standby" : avgStability >= 80 ? "Optimal" : avgStability >= 55 ? "Moderate" : "Strained"}
                </span>
                <span className="text-[10px] font-mono font-black text-neon-yellow px-2 py-0.5 bg-neon-yellow/10 rounded-md border border-neon-yellow/25 tabular-nums">
                  {`${stabilityPercent}%`}
                </span>
              </div>
            </div>
            <div className="h-14 flex items-end gap-1.5 px-2 py-1.5 rounded-xl bg-black/25 border border-white/5">
              {stabilityHistory.map((val, i) => {
                const ageOpacity = 0.4 + ((i + 1) / stabilityHistory.length) * 0.6;
                return (
                  <motion.div
                    key={i}
                    initial={{ height: 6 }}
                    animate={{ height: hasTelemetry ? Math.max(6, (val / 100) * 40) : 6 }}
                    style={{ opacity: hasTelemetry && val > 0 ? ageOpacity : 0.25 }}
                    className={`flex-1 rounded-md transition-all duration-300 ${hasTelemetry && val > 0
                      ? val >= 80
                        ? "bg-neon-green"
                        : val >= 55
                        ? "bg-amber-400"
                        : "bg-rose-400"
                      : "bg-white/20"
                      }`}
                    transition={{ type: "spring", bounce: 0, duration: 0.45 }}
                  />
                );
              })}
            </div>
            <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden">
              <motion.div
                animate={{ width: hasTelemetry ? `${Math.min(100, Math.max(0, avgStability))}%` : "0%" }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="h-full rounded-full bg-neon-green"
              />
            </div>
          </div>
        </div>

        {/* ── CENTER: Thermal Lab ── */}
        <div className="bg-white/[0.06] border border-white/15 rounded-3xl p-5 sm:p-7 space-y-5 shadow-[0_0_15px_rgba(118, 185, 0,0.03)]">
          <div className="flex items-center gap-2">
            <Thermometer className="w-4 h-4 text-orange-400 shrink-0" />
            <h3 className="text-base font-black text-white tracking-tight">Thermal &amp; Hardware Lab</h3>
          </div>

          {/* Fan Speed */}
          <div className="space-y-2">
            <div className="flex justify-between items-center gap-2 text-[10px] font-black uppercase tracking-widest">
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-500">Fan Speed Control</span>
                <InfoTooltip explanation={metricExplanations.fanSpeed} align="left" position="top" />
              </div>
              {fanSpeed !== null ? (
                <span className="shrink-0 text-neon-yellow">{fanSpeed}%</span>
              ) : (
                <span className="shrink-0 text-zinc-400">OEM Managed</span>
              )}
            </div>
            {fanSpeed !== null ? (
              <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                <motion.div
                  animate={{ width: `${fanSpeed}%` }}
                  transition={{ duration: 0.6, ease: "easeOut" }}
                  className="h-full bg-neon-yellow"
                />
              </div>
            ) : (() => {
              const mux = state?.system_specs?.hardware?.mux_switch ?? (state?.system_specs as any)?.mux_switch;
              const installedSuites = (mux?.installed_oem_suites ?? []) as Array<{
                id: string;
                name: string;
                category: string;
                protocol: string;
              }>;
              const primaryOem = mux?.primary_oem;
              const fanCapableSuites = installedSuites.filter(
                (s) => s.category === "oem_suite" || s.category === "fan_control"
              );
              if (
                fanCapableSuites.length === 0 &&
                primaryOem &&
                (primaryOem.category === "oem_suite" || primaryOem.category === "fan_control")
              ) {
                fanCapableSuites.push(primaryOem);
              }
              return fanCapableSuites.length > 0 ? (
                <div className="space-y-1.5">
                  {fanCapableSuites.map((suite) => (
                    <button
                      key={suite.id}
                      type="button"
                      onClick={() =>
                        sendCommand("open_oem_software", {
                          protocol: suite.protocol,
                          suite_id: suite.id,
                        })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neon-yellow/[0.06] hover:bg-neon-yellow/[0.12] border border-neon-yellow/20 hover:border-neon-yellow/40 text-[10.5px] font-bold text-zinc-100 hover:text-neon-yellow flex items-center justify-between gap-2 transition-all cursor-pointer group"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Wind className="w-3.5 h-3.5 text-neon-yellow shrink-0" />
                        <span className="truncate">{suite.name}</span>
                      </span>
                      <span className="text-[8.5px] font-mono font-black uppercase tracking-wider text-neon-yellow/80 group-hover:text-neon-yellow shrink-0">
                        Fan Curves ↗
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[9.5px] text-zinc-500">
                  Chassis fan speeds are locked to your laptop firmware / OEM app.
                </p>
              );
            })()}
          </div>

          {/* Power Target */}
          <div className="space-y-2">
            <div className="flex justify-between items-center gap-2 text-[10px] font-black uppercase tracking-widest">
              <div className="flex items-center gap-1.5">
                <span className="text-zinc-500">Power Target</span>
                <InfoTooltip explanation={metricExplanations.powerTarget} align="left" position="top" />
              </div>
              <span className={`shrink-0 text-right text-orange-400`}>
                {powerLabel}
              </span>
            </div>
            <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
              <motion.div
                animate={{ width: `${powerTarget}%` }}
                transition={{ duration: 0.6, ease: "easeOut" }}
                className="h-full bg-orange-500"
              />
            </div>
          </div>

          {/* Cooling Analytics Chart */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-black text-zinc-600 uppercase tracking-widest">
                  Cooling Analytics
                </span>
                <InfoTooltip explanation={metricExplanations.cooling} align="left" position="top" />
              </div>
              <span className={`text-[10px] font-black uppercase ${currentTemp === null ? "text-zinc-500" : currentTemp >= 85 ? "text-rose-400" :
                currentTemp >= 70 ? "text-orange-400" : "text-neon-green"
                }`}>
                {currentTemp !== null ? `${currentTemp}°C` : "—"}
              </span>
            </div>
            <div className="h-24 bg-black/30 border border-white/8 relative overflow-hidden rounded-xl">
              <div className="absolute inset-0 flex flex-col justify-between py-3 px-0 pointer-events-none">
                <div className="border-t border-dashed border-white/[0.06]" />
                <div className="border-t border-dashed border-white/[0.06]" />
                <div className="border-t border-dashed border-white/[0.06]" />
              </div>
              <svg className="absolute inset-0 w-full h-full" preserveAspectRatio="none" viewBox="0 0 100 40">
                {pathD && (
                  <>
                    <path d={pathD} fill="none" stroke={tempColor} strokeWidth="1.4" strokeLinecap="round"
                      className="transition-all duration-500 ease-linear" />
                    <path d={areaD} fill="url(#coolingGrad)" opacity="0.14"
                      className="transition-all duration-500 ease-linear" />
                  </>
                )}
                <defs>
                  <linearGradient id="coolingGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor={tempColor} />
                    <stop offset="100%" stopColor="transparent" />
                  </linearGradient>
                </defs>
              </svg>
            </div>
            <div className="flex items-center justify-between text-[9px] font-mono text-zinc-500 px-0.5">
              <span>
                {tempMin !== null ? `Min ${tempMin}° · Avg ${tempAvg}° · Max ${tempMax}°` : "Waiting for sensor..."}
              </span>
              <span>{tempHistory.length}s / 30s</span>
            </div>
          </div>

          {/* Feedback Toast */}
          <AnimatePresence>
            {coolingFeedback && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="px-3 py-2 rounded-xl bg-neon-green/10 border border-neon-green/20 text-[10px] font-bold text-neon-green text-center"
              >
                {coolingFeedback}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Cooling Mode Buttons */}
          <div className="space-y-2 pt-1">
            {fanSpeed === null && (
              <p className="text-[9px] font-mono text-zinc-500 text-center whitespace-nowrap truncate">
                Windows Power Plan · Chassis fans via OEM app
              </p>
            )}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-black/30 border border-white/8">
            <button aria-label="button" type="button"
              onClick={() => handleCoolingMode("silent")}
              className={`py-2.5 rounded-xl border text-[9px] font-black uppercase tracking-widest transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${coolingMode === "silent"
                ? "bg-blue-500/15 border-blue-500/40 text-blue-400 shadow-[0_0_10px_rgba(59,130,246,0.15)]"
                : "border-white/5 text-zinc-500 hover:text-white hover:border-white/10"
                }`}
            >
              <Wind className="w-3.5 h-3.5" />
              Silent
            </button>
            <button aria-label="button" type="button"
              onClick={() => handleCoolingMode("balanced")}
              className={`py-2.5 rounded-xl border text-[9px] font-black uppercase tracking-widest transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${coolingMode === "balanced"
                ? "bg-white/8 border-white/20 text-white"
                : "border-white/5 text-zinc-500 hover:text-white hover:border-white/10"
                }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Balanced
            </button>
            <button aria-label="button" type="button"
              onClick={() => handleCoolingMode("max")}
              className={`py-2.5 rounded-xl border text-[9px] font-black uppercase tracking-widest transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${coolingMode === "max"
                ? "bg-orange-500/15 border-orange-500/40 text-orange-400 shadow-[0_0_10px_rgba(249,115,22,0.15)]"
                : "border-white/5 text-zinc-500 hover:text-white hover:border-white/10"
                }`}
            >
              <Flame className="w-3.5 h-3.5" />
              Max
            </button>
            </div>
          </div>
        </div>

        {/* ── RIGHT: AI Interventions ── */}
        <div className="bg-white/[0.06] border border-white/15 rounded-3xl p-5 sm:p-7 space-y-4 md:col-span-2 xl:col-span-1 shadow-[0_0_15px_rgba(118, 185, 0,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-neon-green shrink-0" />
              <h3 className="text-base font-black text-white tracking-tight">AI Interventions</h3>
            </div>
            <InfoTooltip explanation={metricExplanations.interventions} align="right" position="top" />
          </div>

          <div className="space-y-3">
            {/* VRAM */}
            <div className="p-4 rounded-2xl bg-neon-green/5 border border-neon-green/20 flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-neon-green/12 border border-neon-green/25 text-neon-green flex items-center justify-center shrink-0 mt-0.5">
                <Gauge className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-[10px] font-black text-neon-green uppercase tracking-widest">VRAM Manager</h5>
                  <span className="text-[10px] font-mono font-bold text-neon-green shrink-0">
                    {vramLoad}%
                  </span>
                </div>
                <p className="text-[10px] font-medium text-zinc-400 leading-relaxed">
                  {vramLoad > 85
                    ? "VRAM pressure high. Initiating aggressive standby cache flush and resource unmapping."
                    : "Memory optimal. Actively monitoring memory fragmentation and caching."}
                </p>
              </div>
            </div>

            {/* CPU */}
            <div className="p-4 rounded-2xl bg-neon-yellow/5 border border-neon-yellow/20 flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-neon-yellow/12 border border-neon-yellow/25 text-neon-yellow flex items-center justify-center shrink-0 mt-0.5">
                <Cpu className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-[10px] font-black text-neon-yellow uppercase tracking-widest">System Optimization</h5>
                  <span className="text-[10px] font-mono font-bold text-neon-yellow shrink-0">
                    {cpuPctVal}% CPU
                  </span>
                </div>
                <p className="text-[10px] font-medium text-zinc-400 leading-relaxed">
                  {cpuPctVal > 85
                    ? `High CPU utilization. Elevated '${state?.current_game || "system"}' thread priority.`
                    : `System resources stable. Maintained '${state?.current_game || "system"}' priority.`}
                </p>
              </div>
            </div>

            {/* Active Cooling Profile */}
            <div className={`p-4 rounded-2xl flex items-start gap-3 transition-all ${coolingMode === "silent"
              ? "bg-blue-500/5 border border-blue-500/20"
              : coolingMode === "max"
                ? "bg-orange-500/5 border border-orange-500/20"
                : "bg-white/[0.03] border border-white/10"
              }`}>
              <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${coolingMode === "silent"
                ? "bg-blue-500/12 border-blue-500/25 text-blue-400"
                : coolingMode === "max"
                  ? "bg-orange-500/12 border-orange-500/25 text-orange-400"
                  : "bg-white/[0.06] border-white/15 text-zinc-300"
                }`}>
                {coolingMode === "silent" ? (
                  <Wind className="w-4 h-4" />
                ) : coolingMode === "max" ? (
                  <Flame className="w-4 h-4" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h5 className={`text-[10px] font-black uppercase tracking-widest ${coolingMode === "silent" ? "text-blue-400" :
                    coolingMode === "max" ? "text-orange-400" : "text-zinc-300"
                    }`}>Cooling Profile</h5>
                  <span className={`text-[10px] font-mono font-bold uppercase shrink-0 ${coolingMode === "silent" ? "text-blue-400" :
                    coolingMode === "max" ? "text-orange-400" : "text-zinc-300"
                    }`}>{coolingMode}</span>
                </div>
                <p className="text-[10px] font-medium text-zinc-500 leading-relaxed">
                  {coolingMode === "silent"
                    ? "Low-power profile active. Fan speed reduced for quiet operation."
                    : coolingMode === "max"
                      ? "Maximum cooling engaged. Full power target unlocked for peak performance."
                      : "Balanced profile active. Power and cooling automatically managed."}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Crash Diagnostics Modal ── */}
      <AnimatePresence>
        {isCrashModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-[#0e0e14] border border-white/15 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl relative overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setIsCrashModalOpen(false)}
                className="absolute top-5 right-5 p-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="p-2.5 rounded-2xl bg-neon-yellow/10 border border-neon-yellow/30 text-neon-yellow">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-tight">
                    System Health &amp; Crash Report
                  </h3>
                  <p className="text-[10px] text-zinc-500 font-bold font-mono">
                    {state?.crash_analysis?.timestamp || new Date().toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white/3 border border-white/6 mb-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400">Status</span>
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border uppercase ${
                    state?.crash_analysis?.detected
                      ? 'bg-red-500/20 text-red-400 border-red-500/30'
                      : 'bg-neon-green/20 text-neon-green border-neon-green/30'
                  }`}>
                    {state?.crash_analysis?.detected ? 'Anomaly Logged' : 'Stability Nominal'}
                  </span>
                </div>
                <p className="text-xs font-semibold text-zinc-200 leading-relaxed">
                  {state?.crash_analysis?.summary || 'No unhandled DirectX, Vulkan, or TDR driver exceptions detected in the current session.'}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="p-2 rounded-xl bg-black/30 border border-white/5 text-center">
                    <span className="text-[8px] font-mono uppercase text-zinc-500 block">CPU Temp</span>
                    <span className="text-xs font-black font-mono text-white">
                      {typeof state?.cpu_temp === 'number' ? `${Math.round(state.cpu_temp)}°C` : '—'}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/30 border border-white/5 text-center">
                    <span className="text-[8px] font-mono uppercase text-zinc-500 block">GPU Temp</span>
                    <span className="text-xs font-black font-mono text-white">
                      {typeof (state?.gpu_metrics?.temp ?? state?.gpu_metrics?.temperature) === 'number'
                        ? `${Math.round((state?.gpu_metrics?.temp ?? state?.gpu_metrics?.temperature) as number)}°C`
                        : '—'}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-black/30 border border-white/5 text-center">
                    <span className="text-[8px] font-mono uppercase text-zinc-500 block">Memory</span>
                    <span className="text-xs font-black font-mono text-white">
                      {typeof state?.mem_pct === 'number' ? `${Math.round(state.mem_pct)}%` : '—'}
                    </span>
                  </div>
                </div>
                <div className="text-[10px] font-mono text-zinc-400">
                  <span className="font-bold text-zinc-500">Likely Root Cause: </span>
                  {state?.crash_analysis?.likely_cause || 'None'}
                </div>
              </div>

              <div className="space-y-2 mb-6">
                <h4 className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
                  Live System Diagnostics
                </h4>
                <div className="space-y-1.5">
                  {(state?.crash_analysis?.recommendations || [
                    (state?.mem_pct ?? 0) >= 85
                      ? `Memory load is high (${Math.round(state?.mem_pct || 0)}%) — run Purge Standby RAM before launching.`
                      : 'Memory headroom is healthy for gaming.',
                    (state?.cpu_temp ?? 0) >= 85
                      ? `CPU temperature is elevated (${Math.round(state?.cpu_temp || 0)}°C) — engage Game Mode or Max Cooling.`
                      : 'CPU and GPU thermals are within safe operating margins.',
                  ]).map((rec, i) => (
                    <div key={i} className="flex items-start gap-2 text-[11px] text-zinc-300">
                      <span className="text-neon-green font-bold shrink-0">✓</span>
                      <span>{rec}</span>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsCrashModalOpen(false)}
                className="w-full py-2.5 rounded-xl bg-neon-green hover:bg-neon-green text-black font-black text-xs uppercase tracking-widest transition-all cursor-pointer shadow-[0_0_15px_rgba(118,185,0,0.3)]"
              >
                Acknowledge &amp; Dismiss
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default LabPage;
