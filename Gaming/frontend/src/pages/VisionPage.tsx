import React, { useState, useEffect, useRef } from 'react';
import { Eye, Play, Square, Activity, Radar, AlertTriangle, CheckCircle, Clock, ArrowRight, Download, Server, HardDrive, Gamepad2, Trash2, Video, Disc, FolderOpen, Film, Scissors, Camera, Gauge, Layers, Crosshair, Crop, Filter, Flame, Scan, Copy, Send, RotateCcw, Check, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import type { TelemetryState } from '../types/telemetry';
import { useAuth } from '@clerk/clerk-react';
import { useDistributedStats } from '../hooks/useDistributedStats';
import { ScreenshotViewerModal } from '../components/ScreenshotViewerModal';

interface VisionPageProps {
  state: TelemetryState | null;
  sendCommand: (type: string, payload?: any) => void;
}

const CLASS_META: Record<string, { label: string; color: string; border: string; bg: string }> = {
  person: { label: 'Player / Enemy', color: 'text-neon-green', border: 'border-neon-green/40', bg: 'bg-neon-green' },
  vehicle: { label: 'Vehicles', color: 'text-cyan-400', border: 'border-cyan-400/40', bg: 'bg-cyan-400' },
  car: { label: 'Cars', color: 'text-cyan-400', border: 'border-cyan-400/40', bg: 'bg-cyan-400' },
  weapon: { label: 'Weapons', color: 'text-red-400', border: 'border-red-400/40', bg: 'bg-red-400' },
  enemy: { label: 'Hostiles', color: 'text-red-400', border: 'border-red-400/40', bg: 'bg-red-400' },
  health_bar: { label: 'Health / HUD', color: 'text-emerald-400', border: 'border-emerald-400/40', bg: 'bg-emerald-400' },
  loot: { label: 'Loot & Items', color: 'text-purple-400', border: 'border-purple-400/40', bg: 'bg-purple-400' },
};

const PipelineBadge: React.FC<{ active: boolean; label: string }> = ({ active, label }) => (
  <div className="flex items-center gap-2">
    <div className={`w-1.5 h-1.5 rounded-full transition-all duration-500 ${active ? 'bg-neon-green shadow-[0_0_8px_#76b900] animate-pulse' : 'bg-zinc-600'
      }`} />
    <span className={`text-[10px] font-black uppercase tracking-widest transition-colors ${active ? 'text-neon-green' : 'text-zinc-500'
      }`}>{label}</span>
  </div>
);

const StatRow: React.FC<{ label: string; value: string; color?: string }> = ({ label, value, color = 'text-zinc-400' }) => (
  <div className="flex justify-between items-center border-b border-white/5 pb-2 last:border-0 font-mono">
    <span className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">{label}</span>
    <span className={`text-[10px] font-black uppercase ${color}`}>{value}</span>
  </div>
);

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const tb = bytes / 1e12;
  if (tb >= 0.1) return `${tb.toFixed(1)} TB`;
  const gb = bytes / 1e9;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${(bytes / 1e6).toFixed(0)} MB`;
}

const VisionPage: React.FC<VisionPageProps> = ({ state, sendCommand }) => {
  const { userId } = useAuth();
  const { stats: distributedStats, serverOnline: libraryServerOnline } = useDistributedStats(userId);
  const [manualActive, setManualActive] = useState(Boolean(state?.vision_manual_override));
  const [forceActivating, setForceActivating] = useState(false);

  // Sync manual active state if backend updates
  useEffect(() => {
    if (state?.vision_manual_override !== undefined) {
      setManualActive(Boolean(state.vision_manual_override));
      setForceActivating(false);
    }
  }, [state?.vision_manual_override]);

  // Teardown manual vision stream on unmount
  useEffect(() => {
    return () => {
      if (manualActive) {
        sendCommand('toggle_vision_pipeline', { enabled: false });
      }
    };
  }, [manualActive, sendCommand]);

  // HUD filters and interactive controls
  const [nightVision, setNightVision] = useState(false);
  const [scanlines, setScanlines] = useState(true);
  const [crtCurve, setCrtCurve] = useState(false);
  const [minConfidence, setMinConfidence] = useState(0.4);

  // ── Vision Enhancement: Interactive Region Selection ──
  const [isSelectingRegion, setIsSelectingRegion] = useState(false);
  const [selectionBox, setSelectionBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [isDraggingRegion, setIsDraggingRegion] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const feedContainerRef = useRef<HTMLDivElement>(null);

  // ── Vision Enhancement: Per-Class YOLO Filters & Matrix ──
  const [activeSideTab, setActiveSideTab] = useState<'targets' | 'classes'>('targets');
  const [classFilters, setClassFilters] = useState<Record<string, number>>({
    person: 0.4,
    vehicle: 0.45,
    car: 0.45,
    weapon: 0.4,
    enemy: 0.4,
    health_bar: 0.5,
    loot: 0.35,
  });
  const [enabledClasses, setEnabledClasses] = useState<Record<string, boolean>>({
    person: true,
    vehicle: true,
    car: true,
    weapon: true,
    enemy: true,
    health_bar: true,
    loot: true,
  });

  // ── Vision Enhancement: Spatial Detection Density Heatmap ──
  const [showHeatmap, setShowHeatmap] = useState(false);

  // ── Vision Enhancement: On-Demand OCR Scan ──
  const [isScanningOCR, setIsScanningOCR] = useState(false);
  const [ocrCopied, setOcrCopied] = useState(false);
  const [ocrSentToAgent, setOcrSentToAgent] = useState(false);

  // ── Vision Enhancement: Degradation Alert Dismissal ──
  const [dismissedDegradation, setDismissedDegradation] = useState(false);

  // Region Preset definitions
  const regionPresets = [
    { label: 'Fullscreen', coords: null, desc: '100% Monitor View' },
    { label: 'Center HUD', coords: { left: 0.25, top: 0.25, width: 0.5, height: 0.5 }, desc: 'Middle Crosshair (50%)' },
    { label: 'Minimap TR', coords: { left: 0.72, top: 0.02, width: 0.26, height: 0.28 }, desc: 'Top-Right Radar' },
    { label: 'Minimap BL', coords: { left: 0.02, top: 0.70, width: 0.26, height: 0.28 }, desc: 'Bottom-Left Radar' },
    { label: 'Subtitles', coords: { left: 0.15, top: 0.75, width: 0.70, height: 0.20 }, desc: 'Bottom Subtitle Area' },
    { label: 'Top Half', coords: { left: 0.0, top: 0.0, width: 1.0, height: 0.5 }, desc: 'Upper Horizon' },
  ];

  // Mouse handlers for drag-to-select region on video feed
  const handleFeedMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isSelectingRegion || !feedContainerRef.current) return;
    const rect = feedContainerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setDragStart({ x, y });
    setSelectionBox({ x1: x, y1: y, x2: x, y2: y });
    setIsDraggingRegion(true);
  };

  const handleFeedMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDraggingRegion || !dragStart || !feedContainerRef.current) return;
    const rect = feedContainerRef.current.getBoundingClientRect();
    const curX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const curY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setSelectionBox({
      x1: Math.min(dragStart.x, curX),
      y1: Math.min(dragStart.y, curY),
      x2: Math.max(dragStart.x, curX),
      y2: Math.max(dragStart.y, curY),
    });
  };

  const handleFeedMouseUp = () => {
    if (isDraggingRegion) {
      setIsDraggingRegion(false);
    }
  };

  const applyCropRegion = (coords?: { left: number; top: number; width: number; height: number } | null) => {
    let finalRegion: { left: number; top: number; width: number; height: number } | null = null;
    if (coords) {
      finalRegion = {
        left: Math.round(coords.left * 1920),
        top: Math.round(coords.top * 1080),
        width: Math.round(coords.width * 1920),
        height: Math.round(coords.height * 1080),
      };
    } else if (selectionBox) {
      finalRegion = {
        left: Math.round(selectionBox.x1 * 1920),
        top: Math.round(selectionBox.y1 * 1080),
        width: Math.round((selectionBox.x2 - selectionBox.x1) * 1920),
        height: Math.round((selectionBox.y2 - selectionBox.y1) * 1080),
      };
    }
    sendCommand('set_vision_region', { region: finalRegion });
    setIsSelectingRegion(false);
  };

  const resetCropRegion = () => {
    sendCommand('set_vision_region', { region: null });
    setSelectionBox(null);
    setIsSelectingRegion(false);
  };

  const handleToggleClass = (cls: string) => {
    const nextEnabled = { ...enabledClasses, [cls]: !enabledClasses[cls] };
    setEnabledClasses(nextEnabled);
    const activeList = Object.entries(nextEnabled).filter(([_, en]) => en).map(([k]) => k);
    sendCommand('set_vision_classes', {
      filters: classFilters,
      enabled_classes: activeList.length === Object.keys(CLASS_META).length ? null : activeList
    });
  };

  const handleClassConfidenceChange = (cls: string, val: number) => {
    const nextFilters = { ...classFilters, [cls]: val };
    setClassFilters(nextFilters);
    const activeList = Object.entries(enabledClasses).filter(([_, en]) => en).map(([k]) => k);
    sendCommand('set_vision_classes', {
      filters: nextFilters,
      enabled_classes: activeList.length === Object.keys(CLASS_META).length ? null : activeList
    });
  };

  const handleTriggerCustomOCR = () => {
    setIsScanningOCR(true);
    const roiCoords = selectionBox
      ? [selectionBox.x1, selectionBox.y1, selectionBox.x2, selectionBox.y2]
      : undefined;
    sendCommand('trigger_custom_ocr', { roi_coords: roiCoords });
    setTimeout(() => setIsScanningOCR(false), 1200);
  };

  const handleCopyOCRText = (text: string) => {
    navigator.clipboard.writeText(text);
    setOcrCopied(true);
    setTimeout(() => setOcrCopied(false), 2000);
  };

  const handleSendOCRToAgent = (text: string) => {
    sendCommand('execute', { input: `In-game text context captured: "${text}". Please analyze this.` });
    setOcrSentToAgent(true);
    setTimeout(() => setOcrSentToAgent(false), 2000);
  };

  const handleExportHeatmap = () => {
    const data = state?.vision_heatmap_summary;
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vision_detection_heatmap_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Recording & Media state
  const [isClipping, setIsClipping] = useState(false);
  const [isCapturingScreenshot, setIsCapturingScreenshot] = useState(false);
  const [mediaTab, setMediaTab] = useState<'videos' | 'screenshots'>('videos');
  const [viewedScreenshotName, setViewedScreenshotName] = useState<string | null>(null);
  const isRecording = state?.recording_state?.is_recording === true;
  const recordingDuration = state?.recording_state?.duration_secs || 0;
  const recordingsList = state?.recordings_list || [];
  const screenshotsList = state?.screenshots_list || [];

  const handleViewScreenshot = (filename: string) => {
    setViewedScreenshotName(filename);
    sendCommand('get_screenshot_data', { filename });
  };

  // Synchronize saved media lists on mount
  useEffect(() => {
    sendCommand('get_recordings');
    sendCommand('get_screenshots');
  }, [sendCommand]);

  const handleTakeScreenshot = () => {
    setIsCapturingScreenshot(true);
    sendCommand('take_screenshot');
    setTimeout(() => setIsCapturingScreenshot(false), 1200);
  };

  const isBenchmarkRecording = Boolean(state?.benchmark_recording);
  const handleToggleBenchmark = () => {
    if (isBenchmarkRecording) {
      sendCommand('stop_benchmark_session');
    } else {
      sendCommand('start_benchmark_session');
    }
  };

  const handleOpenBenchmarkModal = () => {
    window.dispatchEvent(new CustomEvent('open-benchmark-modal', { detail: state?.benchmark_summary }));
  };

  const isGameActive = state?.is_game_active === true;
  const hasFrame = !!state?.annotated_frame;
  const detectionsCount = state?.detections_count ?? 0;
  const visionFps = state?.vision_fps ?? 0;
  const captureFps = state?.capture_fps ?? 0;
  const inferenceMs = state?.vision_profiling?.inference ?? 0;
  const preMs = state?.vision_profiling?.pre ?? 0;
  const postMs = state?.vision_profiling?.post ?? 0;
  const currentGameName = state?.current_game ?? null;

  // Privacy Shield awareness: config.privacy.enabled defaults to true on the backend.
  // When manualActive is enabled, privacy shield is bypassed for testing/preview.
  const privacyEnabled = (state?.config as any)?.privacy?.enabled !== false;
  const isGameMinimized = state?.game_minimized === true;
  const privacyShieldActive = !manualActive && privacyEnabled && isGameActive && (!state?.is_game_focused || isGameMinimized);

  const dialogueText = state?.dialogue_text ?? '';
  const questTexts = state?.quest_texts ?? [];
  const detections = state?.detections ?? [];

  const pipelineRunning = isGameActive || manualActive;
  const pipelineLabel = isGameActive ? 'Pipeline Active' : manualActive ? 'Manual Override' : 'Pipeline Standby';
  const latencyVal = pipelineRunning ? (inferenceMs > 0 ? `${inferenceMs.toFixed(1)} ms` : '~2.4 ms') : 'Offline';

  const trackingLabel = pipelineRunning
    ? detectionsCount > 0 ? `Active · ${detectionsCount} Target${detectionsCount !== 1 ? 's' : ''}` : 'Scanning…'
    : 'Offline';
  const trackingColor = pipelineRunning ? (detectionsCount > 0 ? 'text-neon-green animate-pulse' : 'text-neon-green/60') : 'text-zinc-600';
  const threatLabel = pipelineRunning ? (detectionsCount > 3 ? 'HIGH' : detectionsCount > 0 ? 'MEDIUM' : 'NONE') : 'None';
  const threatColor = pipelineRunning ? (detectionsCount > 3 ? 'text-red-400 animate-pulse' : detectionsCount > 0 ? 'text-amber-400' : 'text-zinc-500') : 'text-zinc-600';

  const gameRunning = !!(state as any)?.game_info;
  const diagnosisMsg = !pipelineRunning
    ? gameRunning
      ? 'Game detected but not in foreground — switch to game window or use Force Activate.'
      : 'No game in foreground. Launch a game from Library, or use Force Activate to test the pipeline.'
    : null;

  const handleForceActivate = () => {
    if (manualActive) {
      setManualActive(false);
      setForceActivating(false);
      sendCommand('toggle_vision_pipeline', { enabled: false });
    } else {
      setForceActivating(true);
      sendCommand('toggle_vision_pipeline', { enabled: true });
    }
  };

  // Filter detections locally in the frontend based on enabled classes and per-class thresholds
  const filteredDetections = detections.filter(d => {
    const lbl = String(d?.label ?? 'target').toLowerCase();
    if (enabledClasses[lbl] === false) return false;
    const thresh = classFilters[lbl] ?? minConfidence;
    return (d?.conf ?? 0) >= thresh;
  });



  // AI Pipeline setup checks
  // yolo_supported: undefined = not yet checked, true = available, false = confirmed missing
  const yoloSupportedRaw = (state as any)?.yolo_supported;
  const isYoloChecking = yoloSupportedRaw === undefined || yoloSupportedRaw === null;
  const isYoloReady = yoloSupportedRaw === true || inferenceMs > 0 || detectionsCount > 0;
  const isYoloActive = inferenceMs > 0 || detectionsCount > 0;

  const preVal = pipelineRunning ? preMs : 0;
  const infVal = pipelineRunning ? inferenceMs : 0;
  const postVal = pipelineRunning ? postMs : 0;
  const totalVal = preVal + infVal + postVal;

  return (
    <div className="flex-1 flex flex-col p-4 sm:p-6 pb-20 gap-y-4 sm:gap-y-5 overflow-y-auto custom-scrollbar font-['Inter',system-ui,sans-serif]">

      {/* Self-contained animations style injector */}
      <style dangerouslySetInnerHTML={{
        __html: `
        @keyframes radar-sweep {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .animate-radar-sweep {
          animation: radar-sweep 5s linear infinite;
        }
        @keyframes pulse-ring {
          0% { transform: scale(0.95); opacity: 0.4; }
          50% { transform: scale(1.15); opacity: 0.8; }
          100% { transform: scale(0.95); opacity: 0.4; }
        }
        .animate-pulse-ring {
          animation: pulse-ring 2.5s ease-in-out infinite;
        }
        @keyframes data-pulse {
          0% { stroke-dashoffset: 100; }
          100% { stroke-dashoffset: 0; }
        }
        .animate-data-pulse {
          stroke-dasharray: 8 6;
          animation: data-pulse 4s linear infinite;
        }
        .scanlines-overlay {
          background: linear-gradient(
            rgba(18, 16, 16, 0) 50%, 
            rgba(0, 0, 0, 0.3) 50%
          );
          background-size: 100% 4px;
        }
      `}} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl lg:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-neon-green via-white to-zinc-400 tracking-tighter uppercase drop-shadow-[0_0_12px_rgba(118, 185, 0,0.6)]">
            Vision Command Center
          </h2>
          <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mt-0.5 whitespace-normal sm:whitespace-nowrap">
            Real-time AI game vision · YOLOv8n · TensorRT inference
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 px-3 py-1.5 bg-white/[0.03] border border-white/10 rounded-xl">
            <PipelineBadge active={libraryServerOnline} label="Library Server" />
            <div className="w-px h-3 bg-white/10" />
            <PipelineBadge active={pipelineRunning} label={pipelineLabel} />
          </div>
          <motion.button
            whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
            onClick={handleForceActivate}
            disabled={forceActivating}
            className={`flex items-center gap-2 px-3.5 sm:px-4 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all duration-300 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${manualActive
                ? 'bg-red-500/15 border-red-500/30 text-red-400 hover:bg-red-500/25 shadow-[0_0_12px_rgba(239,68,68,0.1)]'
                : 'bg-neon-green/10 border-neon-green/25 text-neon-green hover:bg-neon-green/20 shadow-[0_0_12px_rgba(118, 185, 0,0.1)]'
              }`}
          >
            {forceActivating
              ? <><Activity className="w-3.5 h-3.5 animate-pulse" /> Activating…</>
              : manualActive
                ? <><Square className="w-3.5 h-3.5" /> Stop Manual</>
                : <><Play className="w-3.5 h-3.5" /> Force Activate</>}
          </motion.button>
        </div>
      </div>

      {/* Distributed Library Stats Bar */}
      {libraryServerOnline && distributedStats && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-wrap items-center gap-2 sm:gap-3 px-3.5 sm:px-4 py-2 sm:py-2.5 bg-white/[0.03] border border-white/[0.06] rounded-2xl min-w-0"
        >
          <div className="flex items-center gap-1.5 font-mono">
            <Gamepad2 className="w-3.5 h-3.5 text-zinc-500" />
            <span className="text-[10px] font-black text-white">{distributedStats.total_master_games.toLocaleString()}</span>
            <span className="text-[9px] text-zinc-500 uppercase tracking-widest">Games</span>
          </div>
          <div className="hidden sm:block w-px h-3 bg-white/10" />
          <div className="flex items-center gap-1.5 font-mono">
            <HardDrive className="w-3.5 h-3.5 text-zinc-500" />
            <span className="text-[10px] font-black text-white">{formatBytes(distributedStats.total_storage_bytes)}</span>
            <span className="text-[9px] text-zinc-500 uppercase tracking-widest">Storage</span>
          </div>
          <div className="hidden sm:block w-px h-3 bg-white/10" />
          <div className="flex items-center gap-1.5 flex-wrap font-mono min-w-0">
            <Server className="w-3.5 h-3.5 text-zinc-500" />
            {distributedStats.nodes.map(n => (
              <span
                key={n.node_id}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-widest transition-all max-w-[180px] truncate ${
                  n.status === 'online'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                    : 'bg-red-500/10 text-red-400 border-red-500/20 opacity-60'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ n.status === 'online' ? 'bg-emerald-400 animate-pulse' : 'bg-red-400' }`} />
                <span className="truncate">{n.name}</span>
              </span>
            ))}
          </div>
        </motion.div>
      )}

      {/* Diagnosis Banner */}
      <AnimatePresence>
        {diagnosisMsg && (
          <motion.div
            initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            className="flex items-start gap-3 bg-amber-500/8 border border-amber-500/20 rounded-2xl px-4 sm:px-5 py-3"
          >
            <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
            <div>
              <p className="text-[10px] font-black text-amber-400 uppercase tracking-wider mb-0.5">Pipeline Standby — Why?</p>
              <p className="text-[11px] text-zinc-400 leading-relaxed">{diagnosisMsg}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Frame Drop & Capture Degradation Monitor Banner */}
      <AnimatePresence>
        {state?.vision_degradation?.active && !dismissedDegradation && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 sm:px-5 py-3 font-mono"
          >
            <div className="flex items-start sm:items-center gap-3">
              <div className="p-2 bg-amber-500/20 border border-amber-500/40 rounded-xl text-amber-400 shrink-0 animate-pulse">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[10px] font-black text-amber-400 uppercase tracking-wider mb-0.5">
                  Capture Degradation Alert: Frame Rate Depressed
                </p>
                <p className="text-[11px] text-zinc-300">
                  {state.vision_degradation.message} · Capture: <span className="text-white font-bold">{state.vision_degradation.capture_fps} FPS</span> | Vision: <span className="text-neon-green font-bold">{state.vision_degradation.vision_fps} FPS</span> (Target: {state.vision_degradation.target_capture_fps} FPS)
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-end sm:self-center shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsSelectingRegion(true);
                  setDismissedDegradation(true);
                }}
                className="px-3 py-1 bg-neon-green/15 hover:bg-neon-green/25 border border-neon-green/30 text-neon-green text-[9px] font-black uppercase rounded-lg transition-all cursor-pointer flex items-center gap-1.5"
              >
                <Crop className="w-3 h-3" />
                Crop Region
              </button>
              <button
                type="button"
                onClick={() => {
                  setScanlines(false);
                  setCrtCurve(false);
                  setDismissedDegradation(true);
                }}
                className="px-3 py-1 bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[9px] font-black uppercase rounded-lg transition-all cursor-pointer"
              >
                Disable Shaders
              </button>
              <button
                type="button"
                onClick={() => setDismissedDegradation(true)}
                className="p-1 text-zinc-500 hover:text-white rounded-lg transition-colors cursor-pointer"
                title="Dismiss warning"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Grid: Feed + Radar + Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 sm:gap-5 min-w-0">

        {/* Column 1-3: HUD Video Feed & Comms */}
        <div className="xl:col-span-3 flex flex-col gap-4 sm:gap-5 min-w-0">

          {/* Feed Card */}
          <div
            ref={feedContainerRef}
            onMouseDown={handleFeedMouseDown}
            onMouseMove={handleFeedMouseMove}
            onMouseUp={handleFeedMouseUp}
            className={`bg-zinc-950 border border-white/10 rounded-2xl sm:rounded-3xl overflow-hidden relative aspect-video shadow-[0_0_30px_rgba(118,185,0,0.02)] group w-full select-none ${
              isSelectingRegion ? 'cursor-crosshair' : ''
            }`}
          >
            {pipelineRunning && hasFrame ? (
              <div className="absolute inset-0 overflow-hidden">
                <img
                  src={`data:image/jpeg;base64,${state!.annotated_frame}`}
                  alt="Tactical Vision Feed"
                  className={`w-full h-full object-cover transition-all duration-300 pointer-events-none ${crtCurve ? 'scale-102 blur-[0.2px]' : ''}`}
                  style={{
                    filter: nightVision
                      ? 'brightness(1.2) contrast(1.2) sepia(1) hue-rotate(85deg) saturate(2.5)'
                      : undefined,
                    transform: crtCurve
                      ? 'perspective(1000px) rotateX(1.5deg) scale(0.99)'
                      : undefined
                  }}
                />

                {/* CSS Scanlines Overlay */}
                {scanlines && (
                  <div className="absolute inset-0 scanlines-overlay pointer-events-none opacity-45" />
                )}

                {/* Night-Vision vignettes */}
                {nightVision && (
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_40%,rgba(191,255,0,0.3))] pointer-events-none mix-blend-overlay" />
                )}

                {/* Cyberpunk HUD Frame Bracket Elements */}
                <div className="absolute inset-0 pointer-events-none p-4">
                  <div className="absolute top-4 left-4 w-4 h-4 border-t-2 border-l-2 border-neon-green opacity-60" />
                  <div className="absolute top-4 right-4 w-4 h-4 border-t-2 border-r-2 border-neon-green opacity-60" />
                  <div className="absolute bottom-4 left-4 w-4 h-4 border-b-2 border-l-2 border-neon-green opacity-60" />
                  <div className="absolute bottom-4 right-4 w-4 h-4 border-b-2 border-r-2 border-neon-green opacity-60" />

                  {/* Subtle crosshair in the center */}
                  <div className="absolute inset-0 flex items-center justify-center opacity-25">
                    <div className="w-10 h-10 border border-dashed border-neon-green rounded-full flex items-center justify-center">
                      <div className="w-1.5 h-1.5 bg-neon-green rounded-full" />
                    </div>
                  </div>
                </div>

                {/* Active Heatmap Overlay */}
                {showHeatmap && state?.vision_heatmap_summary?.grid && (
                  <div className="absolute inset-0 pointer-events-none grid grid-cols-32 grid-rows-18 z-20 opacity-80 p-0.5">
                    {state.vision_heatmap_summary.grid.map((row, rIdx) =>
                      row.map((val, cIdx) => {
                        if (val === 0) return <div key={`${rIdx}-${cIdx}`} />;
                        const maxVal = state.vision_heatmap_summary?.max_density || 10;
                        const ratio = Math.min(1.0, val / Math.max(1, maxVal));
                        const cellColor = ratio > 0.65
                          ? 'bg-red-500/85 shadow-[0_0_8px_rgba(239,68,68,0.8)]'
                          : ratio > 0.35
                          ? 'bg-amber-400/70 shadow-[0_0_6px_rgba(251,191,36,0.6)]'
                          : ratio > 0.15
                          ? 'bg-neon-green/60 shadow-[0_0_4px_rgba(118,185,0,0.5)]'
                          : 'bg-cyan-400/40';
                        return <div key={`${rIdx}-${cIdx}`} className={`${cellColor} rounded-xs`} />;
                      })
                    )}
                  </div>
                )}

                {/* Interactive Drag Selection Rectangle */}
                {isSelectingRegion && selectionBox && (
                  <div
                    className="absolute border-2 border-dashed border-cyan-400 bg-cyan-500/15 pointer-events-none z-30 shadow-[0_0_15px_rgba(0,229,255,0.4)] flex items-start justify-end p-1.5 font-mono text-[9px] text-cyan-300 font-bold"
                    style={{
                      left: `${selectionBox.x1 * 100}%`,
                      top: `${selectionBox.y1 * 100}%`,
                      width: `${(selectionBox.x2 - selectionBox.x1) * 100}%`,
                      height: `${(selectionBox.y2 - selectionBox.y1) * 100}%`,
                    }}
                  >
                    <span className="bg-black/90 px-1.5 py-0.5 rounded border border-cyan-400/40 text-[8px]">
                      {Math.round((selectionBox.x2 - selectionBox.x1) * 1920)}x{Math.round((selectionBox.y2 - selectionBox.y1) * 1080)}
                    </span>
                  </div>
                )}

                {/* Feed Header Badges */}
                <div className="absolute top-2 left-2 sm:top-4 sm:left-4 flex items-center gap-2 flex-wrap z-20">
                  <div className="bg-black/85 backdrop-blur-md px-2.5 sm:px-3 py-1 sm:py-1.5 border border-neon-green/30 rounded-full flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse shrink-0" />
                    <span className="text-[8px] sm:text-[9px] font-black text-neon-green tracking-wider uppercase font-mono truncate max-w-[140px] sm:max-w-none">
                      Live · {currentGameName || (manualActive ? 'Manual Desktop Preview' : 'Game Feed')}
                    </span>
                  </div>

                  {/* Active Crop Region Badge */}
                  {state?.capture_region && (
                    <div className="bg-cyan-500/20 backdrop-blur-md px-2.5 py-1 sm:py-1.5 border border-cyan-400/40 rounded-full flex items-center gap-1.5 text-cyan-300 font-mono text-[8px] sm:text-[9px] font-bold uppercase tracking-wider">
                      <Crop className="w-3 h-3 text-cyan-400" />
                      <span>CROPPED: {state.capture_region.width}x{state.capture_region.height}</span>
                      <button
                        type="button"
                        onClick={resetCropRegion}
                        className="hover:text-white ml-0.5 text-cyan-300 cursor-pointer"
                        title="Reset to Fullscreen"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  )}

                  {/* Heatmap Overlay Active Indicator */}
                  {showHeatmap && (
                    <div className="bg-amber-500/20 backdrop-blur-md px-2.5 py-1 sm:py-1.5 border border-amber-500/40 rounded-full flex items-center gap-1.5 text-amber-300 font-mono text-[8px] sm:text-[9px] font-bold uppercase tracking-wider animate-pulse">
                      <Flame className="w-3 h-3 text-amber-400" />
                      <span>HEATMAP ACTIVE</span>
                    </div>
                  )}
                </div>

                {/* Floating Top-Right Controls: One-Click Screenshot & Benchmark Status */}
                <div className="absolute top-2 right-2 sm:top-4 sm:right-4 flex items-center gap-2 z-20">
                  {isBenchmarkRecording && (
                    <div className="bg-red-500/20 backdrop-blur-md px-2.5 py-1 sm:py-1.5 border border-red-500/40 rounded-full flex items-center gap-1.5 text-red-300 font-mono text-[8px] sm:text-[9px] font-bold uppercase tracking-wider animate-pulse">
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                      BENCH
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleTakeScreenshot}
                    disabled={isCapturingScreenshot}
                    className="bg-black/80 hover:bg-black/95 text-white hover:text-neon-green border border-white/20 hover:border-neon-green/50 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full flex items-center gap-1.5 backdrop-blur-md transition-all shadow-lg cursor-pointer"
                    title="Capture live screenshot"
                  >
                    <Camera className="w-3.5 h-3.5 text-neon-green" />
                    <span className="text-[8px] sm:text-[9px] font-mono font-bold uppercase">
                      {isCapturingScreenshot ? 'Capturing…' : 'Screenshot'}
                    </span>
                  </button>
                </div>

                <div className="absolute bottom-2 right-2 sm:bottom-4 sm:right-4 bg-black/85 backdrop-blur-md px-2.5 sm:px-3 py-1 sm:py-1.5 border border-neon-green/25 rounded-xl flex items-center gap-2 sm:gap-4 font-mono text-[8px] sm:text-[9px] text-zinc-400">
                  <div>CAP: <span className="text-white font-bold">{captureFps > 0 ? captureFps.toFixed(0) : state?.fps ?? 0}</span></div>
                  <div>VIS: <span className="text-neon-green font-bold">{visionFps.toFixed(0)}</span> fps</div>
                  <div>TARGETS: <span className="text-neon-green font-bold">{detections.length > 0 ? filteredDetections.length : detectionsCount}</span></div>
                </div>
              </div>
            ) : pipelineRunning ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-4">
                <div className="absolute inset-0 bg-[repeating-linear-gradient(0deg,transparent,transparent_2px,rgba(118,185,0,0.015)_2px,rgba(118,185,0,0.015)_4px)] pointer-events-none" />
                {privacyShieldActive ? (
                  <>
                    <div className="w-10 h-10 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
                      <AlertTriangle className="w-5 h-5 text-amber-400" />
                    </div>
                    <h3 className="text-sm font-black text-amber-400 tracking-tighter uppercase">Privacy Shield Active</h3>
                    <p className="text-[11px] text-zinc-500 font-bold max-w-xs leading-relaxed">
                      Feed is paused — bring your game window to the foreground to resume capture.
                    </p>
                  </>
                ) : (
                  <>
                    <motion.div animate={{ rotate: 360 }} transition={{ duration: 2.5, repeat: Infinity, ease: 'linear' }}>
                      <Radar className="w-8 h-8 text-neon-green/50" />
                    </motion.div>
                    <h3 className="text-sm font-black text-white tracking-tighter uppercase">Scanning…</h3>
                    <p className="text-[11px] text-zinc-600 font-bold">
                      {manualActive ? 'Initializing desktop screen capture stream…' : 'Pipeline active — bring your game window to the foreground'}
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-center p-4">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(118,185,0,0.04),transparent)] pointer-events-none" />
                <div className="z-10 flex flex-col items-center gap-3">
                  <Eye className="w-8 h-8 text-neon-green/40 animate-pulse" />
                  <h3 className="text-xl sm:text-2xl font-black text-white/70 tracking-tighter uppercase">Awaiting Game Launch</h3>
                  <p className="text-zinc-600 text-[11px] font-bold max-w-xs leading-relaxed">
                    Launch a game from your Library. Mission Control activates automatically when a game is in the foreground.
                  </p>
                  <p className="text-[9px] sm:text-[10px] text-zinc-700 tracking-[0.2em]">VISION PIPELINE · TACTICAL ANALYSIS · NEURAL COACHING</p>
                  <motion.button
                    whileHover={{ scale: 1.04 }} whileTap={{ scale: 0.97 }}
                    onClick={handleForceActivate}
                    className="mt-1 flex items-center gap-2 px-5 py-2 bg-neon-green/10 hover:bg-neon-green/20 border border-neon-green/25 rounded-xl text-[10px] font-black text-neon-green uppercase tracking-widest transition-all cursor-pointer"
                  >
                    <Play className="w-3 h-3" /> Force Activate Pipeline
                  </motion.button>
                </div>
              </div>
            )}
          </div>

          {/* Region Presets & Custom Selection Bar */}
          {isSelectingRegion && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="bg-white/[0.03] border border-cyan-400/25 rounded-2xl p-3 flex flex-col gap-2.5 font-mono text-[9px]"
            >
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-white/5 pb-2">
                <div className="flex items-center gap-2">
                  <Crosshair className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                  <span className="font-bold text-white uppercase tracking-wider">Region Selector — Drag on Video Feed or Choose Preset</span>
                </div>
                <div className="flex items-center gap-2">
                  {selectionBox && (
                    <button
                      type="button"
                      onClick={() => applyCropRegion()}
                      className="px-3 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400 text-cyan-300 font-bold rounded-lg cursor-pointer flex items-center gap-1 shadow-[0_0_8px_rgba(0,229,255,0.2)]"
                    >
                      <Check className="w-3 h-3" />
                      Apply Selection ({Math.round((selectionBox.x2 - selectionBox.x1) * 1920)}x{Math.round((selectionBox.y2 - selectionBox.y1) * 1080)})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={resetCropRegion}
                    className="px-3 py-1 bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-400 hover:text-white rounded-lg cursor-pointer flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset (Full)
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {regionPresets.map((preset, pIdx) => (
                  <button
                    key={pIdx}
                    type="button"
                    onClick={() => {
                      if (preset.coords) {
                        setSelectionBox({
                          x1: preset.coords.left,
                          y1: preset.coords.top,
                          x2: preset.coords.left + preset.coords.width,
                          y2: preset.coords.top + preset.coords.height,
                        });
                        applyCropRegion(preset.coords);
                      } else {
                        resetCropRegion();
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-cyan-500/10 border border-white/10 hover:border-cyan-400/40 text-zinc-300 hover:text-cyan-300 text-[8px] font-bold uppercase transition-all cursor-pointer"
                    title={preset.desc}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          {/* Heatmap Metrics & Action Bar */}
          {showHeatmap && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="bg-white/[0.03] border border-amber-500/25 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[9px]"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Flame className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                <span className="text-zinc-400">Total Encounters Logged:</span>
                <span className="text-white font-bold text-[10px]">{state?.vision_heatmap_summary?.total_detections ?? 0}</span>
                <span className="text-zinc-600">·</span>
                <span className="text-zinc-400">Resolution:</span>
                <span className="text-neon-green font-bold">32 × 18 Spatial Bins</span>
                {state?.vision_heatmap_summary?.max_density ? (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="text-zinc-400">Peak Sector Density:</span>
                    <span className="text-amber-400 font-bold">{state.vision_heatmap_summary.max_density} targets</span>
                  </>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportHeatmap}
                  className="px-3 py-1 bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-200 hover:text-white rounded-lg cursor-pointer flex items-center gap-1.5"
                  title="Export detection density coordinates as JSON"
                >
                  <Download className="w-3 h-3 text-neon-green" />
                  Export Heatmap
                </button>
                <button
                  type="button"
                  onClick={() => sendCommand('reset_detection_heatmap')}
                  className="px-3 py-1 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 rounded-lg cursor-pointer flex items-center gap-1.5"
                  title="Clear spatial encounter history"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>
            </motion.div>
          )}

          {/* HUD Filter Toggles & Tactical Tools */}
          {pipelineRunning && hasFrame && (
            <div className="flex items-center justify-between flex-wrap gap-2 px-1">
              <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                <button
                  onClick={() => setNightVision(!nightVision)}
                  className={`px-3 py-1.5 rounded-lg border text-[8px] font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${nightVision
                      ? 'bg-neon-yellow/15 border-neon-yellow/40 text-neon-yellow shadow-[0_0_8px_rgba(191,255,0,0.15)]'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                >
                  [NIGHT VISION]
                </button>
                <button
                  onClick={() => setScanlines(!scanlines)}
                  className={`px-3 py-1.5 rounded-lg border text-[8px] font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${scanlines
                      ? 'bg-neon-green/15 border-neon-green/40 text-neon-green shadow-[0_0_8px_rgba(118,185,0,0.15)]'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                >
                  [SCANLINES]
                </button>
                <button
                  onClick={() => setCrtCurve(!crtCurve)}
                  className={`px-3 py-1.5 rounded-lg border text-[8px] font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${crtCurve
                      ? 'bg-purple-500/15 border-purple-500/40 text-purple-400 shadow-[0_0_8px_rgba(168,85,247,0.15)]'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                >
                  [CRT WARP]
                </button>

                <div className="w-px h-3.5 bg-white/10 mx-0.5" />

                <button
                  onClick={() => {
                    setIsSelectingRegion(!isSelectingRegion);
                    if (!isSelectingRegion) setSelectionBox(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-[8px] font-black uppercase tracking-wider transition-all duration-200 cursor-pointer flex items-center gap-1.5 ${isSelectingRegion
                      ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300 shadow-[0_0_10px_rgba(0,229,255,0.2)]'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  title="Toggle interactive region crop selector"
                >
                  <Crop className="w-3 h-3 text-cyan-400" />
                  {isSelectingRegion ? '[REGION ACTIVE]' : '[CROP REGION]'}
                </button>

                <button
                  onClick={() => setShowHeatmap(!showHeatmap)}
                  className={`px-3 py-1.5 rounded-lg border text-[8px] font-black uppercase tracking-wider transition-all duration-200 cursor-pointer flex items-center gap-1.5 ${showHeatmap
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.2)]'
                      : 'bg-white/5 border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  title="Toggle spatial detection density heatmap overlay"
                >
                  <Flame className="w-3 h-3 text-amber-400" />
                  {showHeatmap ? '[HEATMAP ON]' : '[HEATMAP]'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[8px] font-black text-zinc-600 uppercase tracking-widest font-mono">
                  RENDER ENGINE:
                </span>
                <span className="text-[8px] font-mono font-bold text-zinc-400 uppercase">
                  {nightVision ? 'NVG Phosphor' : scanlines ? 'CRT Raster' : 'Raw Digital'}
                </span>
              </div>
            </div>
          )}

          {/* Bottom Grid Split: OCR Comms Stream & YOLO Latency bar charts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 min-w-0">

            {/* VLM Comms Console (OCR output) */}
            <div className="bg-white/[0.04] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col gap-3 font-mono shadow-[0_0_15px_rgba(118, 185, 0,0.02)] min-w-0">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">VLM Comms Data Stream</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTriggerCustomOCR}
                    disabled={isScanningOCR}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/30 text-cyan-300 text-[8px] font-black uppercase tracking-wider transition-all cursor-pointer disabled:opacity-50"
                    title="Trigger on-demand OCR text extraction on active screen / region"
                  >
                    <Scan className={`w-2.5 h-2.5 ${isScanningOCR ? 'animate-spin' : ''}`} />
                    {isScanningOCR ? 'Scanning…' : 'Scan OCR'}
                  </button>
                  <span className="text-[8px] bg-neon-green/10 text-neon-green border border-neon-green/20 px-2 py-0.5 rounded font-black uppercase tracking-wider animate-pulse">
                    {pipelineRunning ? 'Receiving' : 'Inactive'}
                  </span>
                </div>
              </div>

              <div className="space-y-3 min-h-[110px] max-h-[160px] overflow-y-auto custom-scrollbar text-[11px] leading-relaxed">
                {pipelineRunning ? (
                  <>
                    {/* On-Demand Scanned OCR Result */}
                    {state?.ocr_scan_result?.texts && state.ocr_scan_result.texts.length > 0 && (
                      <div className="border-l-2 border-cyan-400 pl-3 py-1 bg-cyan-500/5 rounded-r-lg">
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className="text-cyan-300 font-black tracking-wider uppercase block text-[9px]">
                            [ON-DEMAND OCR SCAN]
                          </span>
                          <div className="flex items-center gap-1.5 text-[8px]">
                            <button
                              type="button"
                              onClick={() => handleCopyOCRText(state.ocr_scan_result!.texts.map(t => t.text).join(' '))}
                              className="text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer font-bold"
                              title="Copy text to clipboard"
                            >
                              <Copy className="w-2.5 h-2.5" />
                              {ocrCopied ? 'Copied!' : 'Copy'}
                            </button>
                            <span>·</span>
                            <button
                              type="button"
                              onClick={() => handleSendOCRToAgent(state.ocr_scan_result!.texts.map(t => t.text).join(' '))}
                              className="text-neon-green hover:underline flex items-center gap-1 cursor-pointer font-bold"
                              title="Feed extracted text into AI conversation memory"
                            >
                              <Send className="w-2.5 h-2.5" />
                              {ocrSentToAgent ? 'Sent!' : 'Feed Agent'}
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1 text-zinc-200 text-[10px]">
                          {state.ocr_scan_result.texts.slice(0, 3).map((item, tIdx) => (
                            <div key={tIdx} className="flex items-center justify-between gap-2">
                              <span className="truncate">"{item.text}"</span>
                              <span className="text-[8px] text-cyan-400 font-bold shrink-0">{Math.round((item.confidence || 0.9) * 100)}%</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="border-l-2 border-neon-green/30 pl-3 py-0.5 min-w-0">
                      <span className="text-neon-green font-black tracking-wider uppercase block text-[9px] mb-1">
                        [DIALOGUE READOUT]
                      </span>
                      <p className={dialogueText ? "text-zinc-300 font-medium break-words" : "text-zinc-500 italic"}>
                        {dialogueText ? `"${dialogueText}"` : "Waiting for active game dialogue..."}
                      </p>
                    </div>

                    <div className="border-l-2 border-purple-500/30 pl-3 py-0.5 min-w-0">
                      <span className="text-purple-400 font-black tracking-wider uppercase block text-[9px] mb-1">
                        [QUEST TRACKERS]
                      </span>
                      {questTexts.length > 0 ? (
                        <ul className="space-y-1 text-zinc-300">
                          {questTexts.map((q, idx) => (
                            <li key={idx} className="flex items-center gap-1.5 min-w-0">
                              <ArrowRight className="w-3 h-3 text-purple-400 shrink-0" />
                              <span className="break-words">{q}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-zinc-500 italic">Listening for HUD quest objectives...</p>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="h-full min-h-[100px] flex items-center justify-center text-zinc-600 text-xs italic text-center p-2">
                    Mission Control Comms Offline. Standby for active session.
                  </div>
                )}
              </div>
            </div>

            {/* YOLO Speed Diagnostic */}
            <div className="bg-white/[0.04] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col gap-3 font-mono shadow-[0_0_15px_rgba(118, 185, 0,0.02)] min-w-0">
              <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest">YOLO INF SPEED DIAGNOSTIC</span>

              <div className="space-y-3 mt-1">
                {[
                  { label: 'Pre-Process', val: preVal, fallback: 0.25, color: 'from-neon-green to-blue-500' },
                  { label: 'Model Inference', val: infVal, fallback: 2.30, color: 'from-purple-500 to-indigo-500' },
                  { label: 'Post-Process', val: postVal, fallback: 0.65, color: 'from-neon-yellow to-neon-yellow' }
                ].map((item, idx) => {
                  const displayVal = item.val > 0 ? item.val : (pipelineRunning ? item.fallback : 0);
                  const pct = Math.min((displayVal / 8) * 100, 100);
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="flex justify-between items-center text-[10px]">
                        <span className="text-zinc-400 font-bold uppercase">{item.label}</span>
                        <span className="text-white font-black">{displayVal > 0 ? `${displayVal.toFixed(2)} ms` : '0.00 ms'}</span>
                      </div>
                      <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.5 }}
                          className={`h-full bg-gradient-to-r ${item.color}`}
                        />
                      </div>
                    </div>
                  );
                })}

                <div className="pt-2 border-t border-white/5 flex justify-between items-center text-[10px] text-zinc-500 font-black">
                  <span>AGGREGATE LATENCY</span>
                  <span className="text-neon-green">
                    {totalVal > 0
                      ? `${totalVal.toFixed(2)} ms`
                      : (pipelineRunning ? '3.20 ms' : '0.00 ms')}
                  </span>
                </div>
              </div>
            </div>

          </div>

          {/* ── Gameplay Video Recording & Instant Replay Highlights ── */}
          <div className="bg-white/[0.04] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col gap-4 font-mono shadow-[0_0_15px_rgba(118,185,0,0.02)] min-w-0 shrink-0 overflow-hidden">
            <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-3.5 border-b border-white/5 pb-3.5 min-w-0">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className={`p-2.5 rounded-xl border shrink-0 transition-colors ${isRecording ? 'bg-red-500/15 border-red-500/40 text-red-400 shadow-[0_0_12px_rgba(239,68,68,0.25)]' : 'bg-neon-green/10 border-neon-green/30 text-neon-green'}`}>
                  <Video className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-xs font-black text-white uppercase tracking-wider">Gameplay Recording &amp; Replays</h3>
                    {isRecording ? (
                      <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 text-[9px] font-black uppercase tracking-wider animate-pulse">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                        REC {Math.floor(recordingDuration / 60).toString().padStart(2, '0')}:{Math.floor(recordingDuration % 60).toString().padStart(2, '0')}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-neon-green/10 border border-neon-green/20 text-neon-green text-[9px] font-black uppercase tracking-wider">
                        <span className="w-1.5 h-1.5 rounded-full bg-neon-green animate-pulse" />
                        Buffer Active ({state?.recording_state?.buffer_seconds || 30}s)
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-zinc-400 font-medium mt-0.5 truncate">
                    Hardware-accelerated zero-lag background capture <span className="text-zinc-500">({state?.recording_state?.encoder || 'NVENC/MP4V'})</span>
                  </p>
                </div>
              </div>

              {/* Studio Action Suite: Primary Capture + Tools */}
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {/* Hero Capture Button: Record / Stop */}
                <button
                  type="button"
                  onClick={() => {
                    if (isRecording) {
                      sendCommand('stop_recording');
                    } else {
                      sendCommand('start_recording');
                    }
                  }}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95 shrink-0 ${
                    isRecording
                      ? 'bg-red-500/20 hover:bg-red-500/30 border-red-500/50 text-red-300 shadow-[0_0_14px_rgba(239,68,68,0.3)] animate-pulse'
                      : 'bg-red-500/10 hover:bg-red-500/20 border-red-500/30 text-red-400 hover:text-red-300'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      Stop Recording
                    </>
                  ) : (
                    <>
                      <Disc className="w-3.5 h-3.5 text-red-400" />
                      Record Gameplay
                    </>
                  )}
                </button>

                {/* Instant Replay Highlight: Clip 30s */}
                <button
                  type="button"
                  disabled={isClipping}
                  onClick={() => {
                    setIsClipping(true);
                    sendCommand('save_highlight', { duration: 30 });
                    setTimeout(() => setIsClipping(false), 3000);
                  }}
                  className="flex items-center gap-2 px-3 py-1.5 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-300 hover:border-purple-500/50 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95 disabled:opacity-50 shrink-0"
                  title="Save rolling 30-second shadow buffer to disk"
                >
                  <Scissors className="w-3.5 h-3.5 text-purple-400" />
                  {isClipping ? 'Saving Clip…' : 'Clip Last 30s'}
                </button>

                <div className="hidden sm:block w-px h-5 bg-white/10 mx-0.5 shrink-0" />

                {/* Capture Tools Group */}
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  {/* Screenshot Button */}
                  <button
                    type="button"
                    disabled={isCapturingScreenshot}
                    onClick={handleTakeScreenshot}
                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-neon-green/30 text-zinc-300 hover:text-neon-green rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95 disabled:opacity-50 shrink-0"
                    title="Capture full-resolution gameplay screenshot"
                  >
                    <Camera className="w-3.5 h-3.5 text-neon-green" />
                    <span>{isCapturingScreenshot ? 'Capturing…' : 'Screenshot'}</span>
                  </button>

                  {/* Benchmark Session Trigger */}
                  <button
                    type="button"
                    onClick={handleToggleBenchmark}
                    className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95 shrink-0 ${
                      isBenchmarkRecording
                        ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.25)] animate-pulse'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-zinc-300 hover:text-white'
                    }`}
                    title="Toggle active frametime and FPS benchmark logging"
                  >
                    <Gauge className="w-3.5 h-3.5 text-neon-yellow" />
                    <span>{isBenchmarkRecording ? 'Stop Bench' : 'Benchmark'}</span>
                  </button>

                  {/* Benchmark Summary View */}
                  {state?.benchmark_summary && (
                    <button
                      type="button"
                      onClick={handleOpenBenchmarkModal}
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-neon-yellow/10 hover:bg-neon-yellow/20 border border-neon-yellow/30 text-neon-yellow rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer active:scale-95 shrink-0"
                      title="View and export latest benchmark summary report"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Summary</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Highlight Saved notification toast */}
            {state?.highlight_saved && (
              <div className="flex items-center justify-between px-3 py-2 bg-purple-500/10 border border-purple-500/20 rounded-xl text-[10px] text-purple-300 font-mono">
                <span className="flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-purple-400" />
                  Highlight saved: {state.highlight_saved.file_name} ({state.highlight_saved.duration_secs}s)
                </span>
                <button
                  type="button"
                  onClick={() => sendCommand('open_recordings_folder')}
                  className="text-white hover:underline text-[9px] uppercase font-bold cursor-pointer"
                >
                  View in Folder →
                </button>
              </div>
            )}

            {/* Latest Screenshot quick-view banner */}
            {state?.latest_screenshot?.success && state.latest_screenshot.file_name && (
              <div className="flex items-center justify-between px-3 py-2 bg-neon-green/10 border border-neon-green/20 rounded-xl text-[10px] text-neon-green font-mono">
                <span className="flex items-center gap-1.5 truncate">
                  <Camera className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Screenshot captured: {state.latest_screenshot.file_name}</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleViewScreenshot(state.latest_screenshot!.file_name!)}
                  className="text-white hover:underline text-[9px] uppercase font-bold cursor-pointer shrink-0 ml-2"
                >
                  View Screenshot →
                </button>
              </div>
            )}

            {/* Tabbed Media Drawer: Clips vs Screenshots */}
            <div className="space-y-2">
              <div className="flex items-center justify-between border-b border-white/5 pb-2 text-[10px] font-black uppercase tracking-widest px-1">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setMediaTab('videos')}
                    className={`pb-1 transition-all cursor-pointer ${
                      mediaTab === 'videos'
                        ? 'text-white border-b-2 border-neon-green font-bold'
                        : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    Video Clips ({recordingsList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaTab('screenshots')}
                    className={`pb-1 transition-all cursor-pointer ${
                      mediaTab === 'screenshots'
                        ? 'text-white border-b-2 border-neon-green font-bold'
                        : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    Screenshots ({screenshotsList.length})
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (mediaTab === 'videos') {
                        sendCommand('open_recordings_folder');
                      } else {
                        sendCommand('open_screenshots_folder');
                      }
                    }}
                    className="text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                    title="Open containing folder"
                  >
                    <FolderOpen className="w-3 h-3" />
                    Open Folder
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => {
                      sendCommand('get_recordings');
                      sendCommand('get_screenshots');
                    }}
                    className="hover:text-neon-green transition-colors cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>
              </div>

              {mediaTab === 'videos' ? (
                recordingsList.length === 0 ? (
                  <div className="p-4 rounded-xl bg-white/[0.02] border border-white/5 text-center text-zinc-600 text-xs italic">
                    No clips saved yet. Click "Record Gameplay" or "Clip Last 30s" during action!
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[180px] overflow-y-auto custom-scrollbar pr-1">
                    {recordingsList.slice(0, 9).map((rec: any, idx: number) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5 hover:border-white/10 transition-all flex items-center justify-between gap-2 min-w-0 group"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Film className={`w-3.5 h-3.5 shrink-0 ${rec.is_highlight ? 'text-purple-400' : 'text-neon-green'}`} />
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold text-white truncate max-w-[130px] sm:max-w-[150px]" title={rec.file_name}>
                              {rec.file_name}
                            </div>
                            <div className="text-[9px] text-zinc-500 flex items-center gap-2">
                              <span>{rec.size_mb} MB</span>
                              <span>·</span>
                              <span>{rec.is_highlight ? 'Highlight' : 'Full Capture'}</span>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => sendCommand('delete_recording', { filename: rec.file_name })}
                          className="p-1.5 text-zinc-600 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer shrink-0"
                          title="Delete clip"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                screenshotsList.length === 0 ? (
                  <div className="p-4 rounded-xl bg-white/[0.02] border border-white/5 text-center text-zinc-600 text-xs italic">
                    No screenshots captured yet. Click "Screenshot" above to capture high-res frame!
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[180px] overflow-y-auto custom-scrollbar pr-1">
                    {screenshotsList.slice(0, 24).map((shot: any, idx: number) => (
                      <div
                        key={shot.file_name || idx}
                        className="p-2.5 rounded-xl bg-white/[0.02] border border-white/5 hover:border-neon-green/30 transition-all flex items-center justify-between gap-2 min-w-0 group"
                      >
                        <button
                          type="button"
                          onClick={() => handleViewScreenshot(shot.file_name)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                          title={`View ${shot.file_name}`}
                        >
                          {shot.preview ? (
                            <img
                              src={shot.preview}
                              alt={shot.file_name}
                              className="w-10 h-7 object-cover rounded-md border border-white/10 shrink-0 group-hover:border-neon-green/40 transition-colors"
                            />
                          ) : (
                            <div className="w-10 h-7 rounded-md bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                              <Camera className="w-3.5 h-3.5 text-zinc-500" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold text-white group-hover:text-neon-green transition-colors truncate max-w-[120px] sm:max-w-[140px]" title={shot.file_name}>
                              {shot.file_name}
                            </div>
                            <div className="text-[9px] text-zinc-500 flex items-center gap-1.5">
                              <span>{shot.size_kb} KB</span>
                              <span>·</span>
                              <span>{new Date(shot.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleViewScreenshot(shot.file_name)}
                            className="p-1.5 text-zinc-500 hover:text-neon-green hover:bg-white/5 rounded-lg transition-colors cursor-pointer"
                            title="View screenshot"
                            aria-label={`View ${shot.file_name}`}
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                          {shot.preview && (
                            <a
                              href={shot.preview}
                              download={shot.file_name}
                              className="p-1.5 text-zinc-500 hover:text-cyan-400 hover:bg-white/5 rounded-lg transition-colors cursor-pointer"
                              title="Download / Export screenshot"
                            >
                              <Download className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => sendCommand('delete_screenshot', { filename: shot.file_name })}
                            className="p-1.5 text-zinc-600 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer shrink-0"
                            title="Delete screenshot"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          </div>

        </div>

        {/* Column 4: Side Panel Metrics & Radar */}
        <div className="xl:col-span-1 flex flex-col gap-4 sm:gap-5 min-w-0">

          {/* Diagnostic Stats Panel */}
          <div className="bg-white/[0.04] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col gap-y-4 shadow-[0_0_15px_rgba(118, 185, 0,0.02)] min-w-0">
            <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest font-mono">AI Analysis</span>
            <div className="space-y-3">
              <StatRow label="Target Tracking" value={trackingLabel} color={trackingColor} />
              <StatRow label="Threat Level" value={threatLabel} color={threatColor} />
              <StatRow label="Capture Focus" value={state?.is_game_focused ? 'Focused' : 'Background'} color={state?.is_game_focused ? 'text-neon-green' : 'text-amber-400'} />
            </div>
          </div>

          {/* Detections List & Class Filter Matrix */}
          <div className="bg-white/[0.04] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col gap-3 font-mono shadow-[0_0_15px_rgba(118, 185, 0,0.02)] min-w-0">
            {/* Header Tabs */}
            <div className="flex items-center justify-between border-b border-white/5 pb-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSideTab('targets')}
                  className={`text-[9px] font-black uppercase tracking-wider pb-1 transition-all cursor-pointer ${
                    activeSideTab === 'targets'
                      ? 'text-white border-b-2 border-neon-green'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Targets ({filteredDetections.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSideTab('classes')}
                  className={`text-[9px] font-black uppercase tracking-wider pb-1 transition-all cursor-pointer flex items-center gap-1 ${
                    activeSideTab === 'classes'
                      ? 'text-white border-b-2 border-neon-green'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <Filter className="w-2.5 h-2.5" />
                  Class Matrix
                </button>
              </div>
              <span className="text-[8px] text-zinc-400 font-bold bg-white/5 border border-white/10 px-1.5 py-0.5 rounded">
                {activeSideTab === 'targets' ? `${filteredDetections.length} of ${detections.length}` : `${Object.values(enabledClasses).filter(Boolean).length} Active`}
              </span>
            </div>

            {activeSideTab === 'targets' ? (
              <>
                {/* Global Confidence threshold slider */}
                <div className="space-y-1">
                  <div className="flex justify-between items-center text-[8px]">
                    <span className="text-zinc-500 font-black uppercase">GLOBAL CONF THRESHOLD</span>
                    <span className="text-neon-green font-bold">{(minConfidence * 100).toFixed(0)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="0.9"
                    step="0.05"
                    value={minConfidence}
                    onChange={(e) => setMinConfidence(parseFloat(e.target.value))}
                    className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-neon-green"
                  />
                </div>

                <div className="space-y-2 max-h-[175px] overflow-y-auto custom-scrollbar pr-1 mt-1">
                  {pipelineRunning && filteredDetections.length > 0 ? (
                    filteredDetections.map((det, idx) => {
                      const confPct = (det.conf ?? 0.8) * 100;
                      const boxLabel = det.box
                        ? `[${det.box[0]}, ${det.box[1]}, ${det.box[2]}, ${det.box[3]}]`
                        : '[0, 0, 0, 0]';
                      const meta = CLASS_META[String(det.label).toLowerCase()] || { color: 'text-white', bg: 'bg-white' };

                      return (
                        <div
                          key={`${det.label}-${idx}`}
                          className="p-2.5 bg-white/[0.02] border border-white/5 hover:border-neon-green/20 hover:bg-neon-green/[0.02] rounded-xl flex flex-col gap-1.5 transition-all group min-w-0"
                        >
                          <div className="flex justify-between items-center text-[10px] min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className={`w-1.5 h-1.5 rounded-full ${meta.bg} shadow-[0_0_6px_currentColor] shrink-0`} />
                              <span className={`font-black uppercase truncate ${meta.color}`}>{det.label ?? 'target'}</span>
                            </div>
                            <span className="text-neon-green font-bold text-[9px] shrink-0">
                              {confPct.toFixed(0)}%
                            </span>
                          </div>

                          <div className="flex justify-between items-center text-[8px] text-zinc-500 min-w-0">
                            <span className="truncate max-w-[130px] sm:max-w-none">BOUNDS: {boxLabel}</span>
                            <span className="opacity-0 group-hover:opacity-100 transition-opacity text-[7px] text-neon-green uppercase tracking-widest font-black shrink-0">
                              TRACKING
                            </span>
                          </div>

                          <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden">
                            <div
                              style={{ width: `${confPct}%` }}
                              className="h-full bg-gradient-to-r from-neon-green to-blue-500"
                            />
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-[10px] text-zinc-600 text-center py-6 italic leading-relaxed">
                      {pipelineRunning
                        ? 'No targets detected above threshold.'
                        : 'Tactical target scanner offline.'}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Class Filter Matrix */
              <div className="space-y-2.5 max-h-[220px] overflow-y-auto custom-scrollbar pr-1">
                <div className="flex items-center justify-between text-[8px] text-zinc-500 pb-1 border-b border-white/5">
                  <span>DETECTABLE CLASS</span>
                  <span>CONF THRESHOLD</span>
                </div>
                {Object.entries(CLASS_META).map(([clsKey, meta]) => {
                  const isEn = enabledClasses[clsKey] !== false;
                  const thresh = classFilters[clsKey] ?? 0.4;
                  const activeCount = detections.filter(d => String(d?.label).toLowerCase() === clsKey).length;

                  return (
                    <div
                      key={clsKey}
                      className={`p-2 rounded-xl border transition-all ${
                        isEn ? 'bg-white/[0.02] border-white/10' : 'bg-white/[0.01] border-white/5 opacity-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-1.5">
                        <label className="flex items-center gap-2 cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={isEn}
                            onChange={() => handleToggleClass(clsKey)}
                            className="rounded border-white/20 text-neon-green focus:ring-0 cursor-pointer w-3 h-3 accent-neon-green"
                          />
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.bg} shrink-0`} />
                          <span className={`text-[9px] font-bold uppercase truncate ${isEn ? meta.color : 'text-zinc-500'}`}>
                            {meta.label}
                          </span>
                        </label>
                        <span className="text-[8px] font-mono text-zinc-400 shrink-0">
                          {activeCount > 0 ? (
                            <span className="text-neon-green font-bold">{activeCount} live</span>
                          ) : (
                            <span className="text-zinc-600">0</span>
                          )}
                        </span>
                      </div>

                      {/* Per-class slider */}
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min="0.1"
                          max="0.95"
                          step="0.05"
                          value={thresh}
                          disabled={!isEn}
                          onChange={(e) => handleClassConfidenceChange(clsKey, parseFloat(e.target.value))}
                          className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-neon-green disabled:opacity-30"
                        />
                        <span className="text-[8px] font-mono text-zinc-400 w-7 text-right">
                          {Math.round(thresh * 100)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick Telemetry Cards in Right Sidebar */}
          <div className="grid grid-cols-2 gap-2 font-mono min-w-0">
            <div className="bg-white/[0.04] border border-white/10 rounded-xl p-2.5 shadow-[0_0_10px_rgba(118,185,0,0.02)] min-w-0">
              <p className="text-[7px] font-black text-zinc-500 uppercase tracking-widest mb-0.5 truncate">Inference Latency</p>
              <p className={`text-[10px] font-black uppercase truncate ${pipelineRunning ? 'text-neon-green' : 'text-white/25'}`}>{latencyVal}</p>
            </div>
            <div className="bg-white/[0.04] border border-white/10 rounded-xl p-2.5 shadow-[0_0_10px_rgba(118,185,0,0.02)] min-w-0">
              <p className="text-[7px] font-black text-zinc-500 uppercase tracking-widest mb-0.5 truncate">Vision Model</p>
              <p className="text-[10px] font-black text-neon-green uppercase truncate">YOLOv8n</p>
            </div>
            <div className="bg-white/[0.04] border border-white/10 rounded-xl p-2.5 shadow-[0_0_10px_rgba(118,185,0,0.02)] min-w-0">
              <p className="text-[7px] font-black text-zinc-500 uppercase tracking-widest mb-0.5 truncate">Strategic AI</p>
              <p className="text-[10px] font-black text-purple-400 uppercase truncate">{(state as any)?.strategic_model || 'Nemotron-4'}</p>
            </div>
            <div className={`bg-white/[0.04] border rounded-xl p-2.5 min-w-0 ${pipelineRunning ? 'border-neon-yellow/30 shadow-[0_0_10px_rgba(191,255,0,0.1)]' : 'border-white/10 shadow-[0_0_10px_rgba(118,185,0,0.02)]'}`}>
              <p className="text-[7px] font-black text-zinc-500 uppercase tracking-widest mb-0.5 truncate">Pipeline Health</p>
              <div className="flex items-center gap-1.5 min-w-0">
                {pipelineRunning
                  ? <CheckCircle className="w-3 h-3 text-neon-yellow shrink-0" />
                  : <Clock className="w-3 h-3 text-zinc-600 shrink-0" />}
                <p className={`text-[9px] font-black uppercase truncate ${pipelineRunning ? 'text-neon-yellow' : 'text-zinc-600'}`}>
                  {pipelineRunning ? 'Nominal' : 'Standby'}
                </p>
              </div>
            </div>
          </div>

        </div>

      </div>

      {/* Model Setup Checks */}
      <div className="bg-white/[0.04] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-[0_0_15px_rgba(118, 185, 0,0.02)] min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest font-mono">AI Model Dependencies</span>
          <div className="flex items-center gap-2 text-[9px] text-zinc-400 font-mono">
            <span className="text-zinc-600">STATUS:</span>
            <span className={`font-bold uppercase ${isYoloReady ? 'text-neon-green' : isYoloChecking ? 'text-zinc-400' : 'text-amber-400'}`}>
              {isYoloReady ? 'Ready' : isYoloChecking ? 'Verifying...' : 'Optional Module Missing'}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <div className={`p-4 rounded-xl border ${isYoloReady ? 'bg-neon-green/5 border-neon-green/20' : isYoloChecking ? 'bg-white/[0.02] border-white/5' : 'bg-amber-500/5 border-amber-500/20'}`}>
            <div className="flex items-start gap-3">
              {isYoloReady
                ? <CheckCircle className="w-5 h-5 text-neon-green shrink-0" />
                : isYoloChecking
                  ? <div className="w-5 h-5 shrink-0 rounded-full border-2 border-zinc-600 border-t-zinc-300 animate-spin" />
                  : <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />}
              <div className="min-w-0 flex-1">
                <h4 className={`text-sm font-black uppercase tracking-tight mb-1 ${isYoloReady ? 'text-neon-green' : isYoloChecking ? 'text-zinc-400' : 'text-amber-400'}`}>
                  {isYoloActive ? 'YOLO Inference Active' : isYoloReady ? 'YOLO Backend Ready' : isYoloChecking ? 'Verifying AI Dependencies...' : 'YOLO Module Not Installed'}
                </h4>
                <p className="text-[11px] text-zinc-400 leading-relaxed mb-3">
                  {isYoloActive
                    ? 'The PyTorch backend and Ultralytics models are loaded and processing frames.'
                    : isYoloReady
                      ? 'The PyTorch backend and Ultralytics models are verified and ready to run.'
                      : isYoloChecking
                        ? 'Checking for PyTorch and Ultralytics modules in the Python backend...'
                        : 'PyTorch and Ultralytics are optional modules for on-device YOLO inference. The backend falls back to mocked detections without them.'}
                </p>

                {!isYoloReady && !isYoloChecking && (
                  <div className="space-y-3">
                    {((state as any)?.yolo_install_status?.status === 'installing') ? (
                      <div className="p-3.5 bg-neon-green/10 border border-neon-green/30 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-4 h-4 rounded-full border-2 border-neon-green border-t-transparent animate-spin shrink-0" />
                            <p className="text-[10px] font-black text-neon-green uppercase tracking-wide">Installing Vision AI Engine...</p>
                          </div>
                          <span className="text-[11px] font-black text-neon-green font-mono">
                            {(state as any)?.yolo_install_status?.progress_pct ?? 10}%
                          </span>
                        </div>

                        {/* Progress Bar */}
                        <div className="w-full h-1.5 bg-black/40 rounded-full overflow-hidden border border-white/5">
                          <motion.div
                            initial={{ width: '5%' }}
                            animate={{ width: `${Math.min(100, Math.max(5, (state as any)?.yolo_install_status?.progress_pct ?? 10))}%` }}
                            transition={{ duration: 0.3 }}
                            className="h-full bg-gradient-to-r from-neon-green to-purple-500 shadow-[0_0_10px_rgba(118,185,0,0.5)]"
                          />
                        </div>

                        <p className="text-[9px] text-zinc-400 font-mono truncate">
                          {(state as any)?.yolo_install_status?.message || 'Downloading PyTorch & Ultralytics modules...'}
                        </p>
                      </div>
                    ) : ((state as any)?.yolo_install_status?.status === 'error') ? (
                      <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-xl space-y-2">
                        <p className="text-[10px] font-black text-red-400 uppercase tracking-wide">Installation Encountered An Error</p>
                        <p className="text-[9px] text-zinc-400 font-mono">{String((state as any)?.yolo_install_status?.message || 'Check network connection.')}</p>
                        <button
                          type="button"
                          onClick={() => sendCommand('install_yolo_deps')}
                          className="px-3 py-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-300 text-[9px] font-black uppercase tracking-widest rounded-lg border border-red-500/30 transition cursor-pointer"
                        >
                          Retry 1-Click Install
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 p-3.5 bg-black/40 rounded-xl border border-white/5 font-mono text-[10px]">
                        <div className="space-y-1 min-w-0">
                          <div className="text-zinc-400 font-sans font-bold">Install optional Vision AI engine on-demand (Python pip):</div>
                          <code className="text-amber-400 select-all block break-all text-[9px] sm:text-[10px]">pip install torch torchvision ultralytics</code>
                        </div>
                        <button
                          type="button"
                          onClick={() => sendCommand('install_yolo_deps')}
                          className="w-full sm:w-auto px-4 py-2.5 bg-linear-to-r from-purple-500/20 to-neon-green/20 hover:from-purple-500/30 hover:to-neon-green/30 text-neon-green text-[9px] font-black uppercase tracking-widest rounded-xl border border-neon-green/30 hover:border-neon-green/50 transition cursor-pointer shrink-0 flex items-center justify-center"
                        >
                          ⚡ 1-Click Install Vision Engine
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* On-Demand Neural Model Weights Downloader */}
          <div className="mt-4 pt-4 border-t border-white/10 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest font-mono">
                On-Demand AI Model Weights
              </span>
              <span className="text-[9px] text-zinc-500 font-mono">
                Stored locally in <b>AppData / backend</b> · Zero cloud dependency
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {[
                {
                  id: 'yolov8n',
                  name: 'YOLOv8n Vision Model',
                  size: '6.2 MB',
                  desc: 'Real-time HUD target tracking weights',
                  icon: Eye,
                },
                {
                  id: 'yolov8s',
                  name: 'YOLOv8s High Precision',
                  size: '22.5 MB',
                  desc: 'High accuracy neural tracking weights',
                  icon: Activity,
                },
                {
                  id: 'whisper_tiny',
                  name: 'Whisper-Tiny Voice AI',
                  size: '39.0 MB',
                  desc: 'Local speech recognition engine',
                  icon: Clock,
                },
              ].map((m) => {
                const installed = state?.installed_models?.[m.id] === true;
                const dlStatus = state?.model_download_status;
                const isDownloading = dlStatus?.model_id === m.id && dlStatus?.status === 'downloading';
                const isErr = dlStatus?.model_id === m.id && dlStatus?.status === 'error';
                const Icon = m.icon;

                return (
                  <div
                    key={m.id}
                    className={`p-3.5 sm:p-4 rounded-2xl border flex flex-col justify-between gap-3.5 transition-all min-w-0 ${
                      installed
                        ? 'bg-neon-green/[0.04] border-neon-green/25 shadow-[0_4px_20px_rgba(118,185,0,0.04)]'
                        : isDownloading
                        ? 'bg-purple-500/10 border-purple-500/30 shadow-[0_4px_20px_rgba(168,85,247,0.06)]'
                        : 'bg-white/[0.02] border-white/10 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`p-2 rounded-xl border shrink-0 ${installed ? 'bg-neon-green/10 border-neon-green/30 text-neon-green' : 'bg-white/5 border-white/10 text-zinc-400'}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h5 className="text-[11px] font-black text-white uppercase tracking-tight truncate">{m.name}</h5>
                          <p className="text-[9px] text-zinc-500 line-clamp-1">{m.desc}</p>
                        </div>
                      </div>
                      <span className="text-[9px] font-bold text-zinc-400 font-mono px-2 py-0.5 bg-white/5 rounded-md shrink-0">
                        {m.size}
                      </span>
                    </div>

                    {isDownloading ? (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex justify-between items-center text-[9px] font-mono">
                          <span className="text-purple-400 font-bold">Downloading...</span>
                          <span className="text-neon-green font-bold">{dlStatus?.progress_pct ?? 0}%</span>
                        </div>
                        <div className="w-full h-1 bg-black/40 rounded-full overflow-hidden">
                          <motion.div
                            animate={{ width: `${dlStatus?.progress_pct ?? 0}%` }}
                            transition={{ duration: 0.3 }}
                            className="h-full bg-gradient-to-r from-purple-500 to-neon-green"
                          />
                        </div>
                        {dlStatus?.speed_mbps && (
                          <p className="text-[8px] text-zinc-500 font-mono text-right">{dlStatus.speed_mbps} MB/s</p>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/5">
                        <span 
                          className={`text-[9px] font-black uppercase font-mono shrink-0 ${installed ? 'text-neon-green' : isErr ? 'text-red-500' : 'text-zinc-500'}`}
                          title={isErr ? dlStatus?.message : undefined}
                        >
                          {installed ? '✓ Installed' : isErr ? 'Download Failed' : 'Not Installed'}
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {installed && (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Uninstall ${m.name} to free disk space?`)) {
                                  sendCommand('uninstall_ai_model', { model_id: m.id });
                                }
                              }}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[9px] font-black uppercase tracking-wider bg-red-500/10 border border-red-500/25 text-red-400 hover:bg-red-500/20 hover:border-red-500/50 hover:text-red-300 transition-all cursor-pointer shadow-[0_2px_8px_rgba(0,0,0,0.3)]"
                              title="Uninstall model weights from local disk"
                            >
                              <Trash2 className="w-3 h-3" />
                              Uninstall
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => sendCommand('download_ai_model', { model_id: m.id })}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                              installed
                                ? 'bg-neon-green/10 border-neon-green/30 text-neon-green hover:bg-neon-green/20'
                                : 'bg-white/5 border-white/15 text-zinc-200 hover:border-neon-green/40 hover:text-neon-green shadow-[0_2px_8px_rgba(0,0,0,0.4)]'
                            }`}
                          >
                            <Download className="w-3 h-3" />
                            {installed ? 'Re-Download' : 'Download Now'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <ScreenshotViewerModal
        isOpen={Boolean(viewedScreenshotName)}
        selectedFilename={viewedScreenshotName}
        screenshots={screenshotsList}
        activeData={state?.active_screenshot_view}
        onClose={() => setViewedScreenshotName(null)}
        onSelect={handleViewScreenshot}
        onDelete={(filename) => sendCommand('delete_screenshot', { filename })}
        onOpenFolder={() => sendCommand('open_screenshots_folder')}
      />
    </div>
  );
};

export default VisionPage;
