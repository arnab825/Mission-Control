import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Gamepad2,
  Zap,
  Sliders,
  Volume2,
  Check,
  RefreshCw,
  AlertCircle,
  ChevronDown,
  Bluetooth,
  Usb,
  Wifi,
  Vibrate,
  Waves,
  Gauge,
  Compass,
  Hand,
  Home,
  Monitor,
  Layers,
  Tv,
  Battery,
  BatteryCharging,
  BatteryLow,
  BatteryMedium,
  BatteryFull,
  VolumeX,
  Keyboard,
} from 'lucide-react';
import type { TelemetryState } from '../types/telemetry';
import {
  CONTEXT_MODE_TABS,
  detectConnectionType,
  detectConsoleFromGamepadId,
  getConsoleCapabilities,
  getContextBindings,
  getEffectiveConfirmButton,
  getEffectiveConsole,
  GLYPH_SETS,
  loadControllerPreferences,
  saveControllerPreferences,
  type ConfirmButtonMode,
  type ConsoleType,
  type ControllerContextMode,
  type ControllerPreferences,
  type GlyphPreference,
} from '../utils/controllerProfiles';

interface ControllerMappingProps {
  state: TelemetryState | null;
  sendCommand: (type: string, payload?: any) => void;
}

export interface GamepadDevice {
  id: string;
  index: number;
  mapping: string;
  buttons: number;
  axes: number;
  consoleType: ConsoleType;
}

const ACTION_DEFINITIONS = [
  { id: 'boost', label: 'One-Click System Boost', desc: 'Triggers instant GPU/CPU performance optimization', defaultBtn: 'LB+RB' },
  { id: 'voice_ai', label: 'Voice AI Push-To-Talk', desc: 'Activates AI Voice Recognition & STT stream', defaultBtn: 'DPAD_UP' },
  { id: 'vision_recon', label: 'Tactical HUD Recon', desc: 'Triggers Vision analysis & target detection scan', defaultBtn: 'Y' },
  { id: 'story_skip', label: 'Story Skip Assist', desc: 'Automation macro to skip non-interactive cutscenes', defaultBtn: 'X' },
  { id: 'toggle_overlay', label: 'Toggle HUD Overlay', desc: 'Shows/Hides Mission Control in-game overlay', defaultBtn: 'L3+R3' },
];

const BUTTON_NAMES: Record<number, string> = {
  0: 'A / Cross',
  1: 'B / Circle',
  2: 'X / Square',
  3: 'Y / Triangle',
  4: 'LB / L1',
  5: 'RB / R1',
  6: 'LT / L2',
  7: 'RT / R2',
  8: 'Select / View',
  9: 'Start / Menu',
  10: 'L3 (Left Stick)',
  11: 'R3 (Right Stick)',
  12: 'D-Pad Up',
  13: 'D-Pad Down',
  14: 'D-Pad Left',
  15: 'D-Pad Right',
  16: 'Guide / Home',
};

const ConsoleBrandIcon: React.FC<{ consoleType: ConsoleType; className?: string }> = ({ consoleType, className = 'w-4 h-4' }) => {
  switch (consoleType) {
    case 'xbox':
      return (
        <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none">
          <circle cx="12" cy="12" r="10" fill="#107C10" fillOpacity="0.2" stroke="#22c55e" strokeWidth="1.5" />
          <path d="M7.5 6.8c2 .6 3.5 1.8 4.5 3.1 1-1.3 2.5-2.5 4.5-3.1M6.6 16.4c1.2-2.7 3.1-5.1 5.4-6.5 2.3 1.4 4.2 3.8 5.4 6.5" stroke="#22c55e" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'playstation':
      return (
        <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none">
          <rect x="2" y="2" width="20" height="20" rx="5" fill="#003791" fillOpacity="0.25" stroke="#60a5fa" strokeWidth="1.5" />
          <path d="M7.2 8.2l3.4 3.4m0-3.4l-3.4 3.4" stroke="#60a5fa" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="15.5" cy="9.9" r="1.7" stroke="#f87171" strokeWidth="1.5" />
          <rect x="7.4" y="14.2" width="3.2" height="3.2" rx="0.5" stroke="#e879f9" strokeWidth="1.4" />
          <path d="M15.5 13.8l1.9 3.4h-3.8l1.9-3.4z" stroke="#34d399" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
    case 'nintendo':
      return (
        <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none">
          <path d="M4 7a3 3 0 013-3h3.5v16H7a3 3 0 01-3-3V7z" fill="#ef4444" fillOpacity="0.25" stroke="#ef4444" strokeWidth="1.5" />
          <circle cx="7.2" cy="9" r="1.2" fill="#ef4444" />
          <path d="M13.5 4H17a3 3 0 013 3v10a3 3 0 01-3 3h-3.5V4z" fill="#38bdf8" fillOpacity="0.25" stroke="#38bdf8" strokeWidth="1.5" />
          <circle cx="16.8" cy="14" r="1.2" fill="#38bdf8" />
        </svg>
      );
    case 'steamdeck':
      return (
        <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none">
          <rect x="2" y="6" width="20" height="12" rx="4" fill="#38bdf8" fillOpacity="0.18" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="7" y="8.5" width="10" height="7" rx="1.2" fill="#0d0d12" stroke="#94a3b8" strokeWidth="1.1" />
          <circle cx="4.8" cy="12" r="1" fill="#38bdf8" />
          <circle cx="19.2" cy="12" r="1" fill="#38bdf8" />
        </svg>
      );
    case 'keyboard':
    default:
      return <Keyboard className={`${className} text-zinc-300 shrink-0`} />;
  }
};

const GLYPH_OPTIONS: Array<{ value: GlyphPreference; label: string; preview?: string }> = [
  { value: 'auto', label: 'Automatic' },
  { value: 'xbox', label: 'Xbox', preview: GLYPH_SETS.xbox.preview },
  { value: 'playstation', label: 'PlayStation', preview: GLYPH_SETS.playstation.preview },
  { value: 'nintendo', label: 'Nintendo', preview: GLYPH_SETS.nintendo.preview },
  { value: 'steamdeck', label: 'Steam Deck', preview: GLYPH_SETS.steamdeck.preview },
  { value: 'keyboard', label: 'Keyboard', preview: GLYPH_SETS.keyboard.preview },
];

const CONFIRM_OPTIONS: Array<{ value: ConfirmButtonMode; label: string }> = [
  { value: 'auto', label: 'Automatic (East on Nintendo, South on Xbox/PS)' },
  { value: 'south', label: 'South (Xbox A, PlayStation ✕)' },
  { value: 'east', label: 'East (Nintendo A)' },
];

export const ControllerMapping: React.FC<ControllerMappingProps> = ({ state, sendCommand }) => {
  const [gamepads, setGamepads] = useState<GamepadDevice[]>([]);
  const [activeGamepadIndex, setActiveGamepadIndex] = useState<number | null>(null);
  const [pressedButtons, setPressedButtons] = useState<Set<number>>(new Set());
  const [leftStick, setLeftStick] = useState({ x: 0, y: 0 });
  const [rightStick, setRightStick] = useState({ x: 0, y: 0 });
  const [calibrationStatus, setCalibrationStatus] = useState<string | null>(null);
  const stickOffsetRef = useRef({ lx: 0, ly: 0, rx: 0, ry: 0 });

  const [prefs, setPrefs] = useState<ControllerPreferences>(() => loadControllerPreferences());
  const [contextMode, setContextMode] = useState<ControllerContextMode>('outside_games');
  const [openMenu, setOpenMenu] = useState<'glyph' | 'confirm' | null>(null);
  const [openGameMenuId, setOpenGameMenuId] = useState<string | null>(null);
  const [showAllGames, setShowAllGames] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const gameMenuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu && !openGameMenuId) return;
    const onDown = (e: MouseEvent) => {
      if (openMenu && menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
      if (openGameMenuId && gameMenuContainerRef.current && !gameMenuContainerRef.current.contains(e.target as Node)) {
        setOpenGameMenuId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setOpenGameMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu, openGameMenuId]);

  const initialBindings = (state as any)?.controller_bindings || {
    boost: 'LB+RB',
    voice_ai: 'DPAD_UP',
    vision_recon: 'Y',
    story_skip: 'X',
    toggle_overlay: 'L3+R3',
  };

  const [bindings, setBindings] = useState<Record<string, string>>(initialBindings);
  const [deadzone, setDeadzone] = useState<number>((state as any)?.controller_deadzone ?? 0.15);
  const [triggerDeadzone, setTriggerDeadzone] = useState<number>((state as any)?.controller_trigger_deadzone ?? 0.05);
  const [triggerCurve, setTriggerCurve] = useState<'linear' | 'hair_trigger' | 'smooth'>(
    (state as any)?.controller_trigger_curve || 'linear'
  );
  const [triggersRaw, setTriggersRaw] = useState<{ lt: number; rt: number }>({ lt: 0, rt: 0 });
  const [perGameProfiles, setPerGameProfiles] = useState<Record<string, GlyphPreference>>(
    (state as any)?.controller_per_game_profiles || {}
  );
  const [recordingAction, setRecordingAction] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isRumblerActive, setIsRumblerActive] = useState(false);

  const updatePrefs = (patch: Partial<ControllerPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveControllerPreferences(next);
      return next;
    });
  };

  useEffect(() => {
    if ((state as any)?.controller_bindings) {
      setBindings((state as any).controller_bindings);
    }
    if ((state as any)?.controller_deadzone !== undefined) {
      setDeadzone((state as any).controller_deadzone);
    }
    if ((state as any)?.controller_trigger_deadzone !== undefined) {
      setTriggerDeadzone((state as any).controller_trigger_deadzone);
    }
    if ((state as any)?.controller_trigger_curve) {
      setTriggerCurve((state as any).controller_trigger_curve);
    }
    if ((state as any)?.controller_per_game_profiles) {
      setPerGameProfiles((state as any).controller_per_game_profiles);
    }
  }, [state]);

  useEffect(() => {
    sendCommand('get_controller_config');
  }, [sendCommand]);

  const updateGamepads = useCallback(() => {
    const rawPads = navigator.getGamepads ? navigator.getGamepads() : [];
    const activePads: GamepadDevice[] = [];

    for (let i = 0; i < rawPads.length; i++) {
      const pad = rawPads[i];
      if (pad && pad.connected) {
        activePads.push({
          id: pad.id,
          index: pad.index,
          mapping: pad.mapping,
          buttons: pad.buttons.length,
          axes: pad.axes.length,
          consoleType: detectConsoleFromGamepadId(pad.id),
        });
      }
    }

    setGamepads(activePads);

    if (activePads.length > 0) {
      if (activeGamepadIndex === null || !activePads.some((p) => p.index === activeGamepadIndex)) {
        setActiveGamepadIndex(activePads[0].index);
      }
    } else {
      setActiveGamepadIndex(null);
    }
  }, [activeGamepadIndex]);

  useEffect(() => {
    const handleConnected = () => updateGamepads();
    const handleDisconnected = () => updateGamepads();

    window.addEventListener('gamepadconnected', handleConnected);
    window.addEventListener('gamepaddisconnected', handleDisconnected);
    updateGamepads();

    return () => {
      window.removeEventListener('gamepadconnected', handleConnected);
      window.removeEventListener('gamepaddisconnected', handleDisconnected);
    };
  }, [updateGamepads]);

  useEffect(() => {
    let animFrame: number;
    let animTimeout: ReturnType<typeof setTimeout> | null = null;

    const pollInputs = () => {
      if (activeGamepadIndex !== null) {
        const rawPads = navigator.getGamepads ? navigator.getGamepads() : [];
        const pad = rawPads[activeGamepadIndex];

        if (pad && pad.connected) {
          const currentlyPressed = new Set<number>();
          pad.buttons.forEach((btn, idx) => {
            if (btn.pressed || btn.value > 0.4) {
              currentlyPressed.add(idx);
            }
          });
          setPressedButtons(currentlyPressed);

          const applyDeadzone = (val: number) => (Math.abs(val) > deadzone ? val : 0);
          const off = stickOffsetRef.current;
          setLeftStick({ x: applyDeadzone((pad.axes[0] || 0) - off.lx), y: applyDeadzone((pad.axes[1] || 0) - off.ly) });
          setRightStick({ x: applyDeadzone((pad.axes[2] || 0) - off.rx), y: applyDeadzone((pad.axes[3] || 0) - off.ry) });
          setTriggersRaw({
            lt: pad.buttons[6]?.value ?? 0,
            rt: pad.buttons[7]?.value ?? 0,
          });

          if (recordingAction && currentlyPressed.size > 0) {
            const firstPressed = Array.from(currentlyPressed)[0];
            const btnName = BUTTON_NAMES[firstPressed] || `Button ${firstPressed}`;
            setBindings((prev) => ({ ...prev, [recordingAction]: btnName }));
            setRecordingAction(null);
          }
        }
      }
      if (document.visibilityState !== 'hidden') {
        animFrame = requestAnimationFrame(pollInputs);
      } else {
        animTimeout = setTimeout(() => {
          animFrame = requestAnimationFrame(pollInputs);
        }, 1500);
      }
    };

    animFrame = requestAnimationFrame(pollInputs);
    return () => {
      cancelAnimationFrame(animFrame);
      if (animTimeout) clearTimeout(animTimeout);
    };
  }, [activeGamepadIndex, deadzone, recordingAction]);

  const activePad = gamepads.find((p) => p.index === activeGamepadIndex) || null;
  const backendControllers = Array.isArray((state as any)?.connected_controllers)
    ? ((state as any).connected_controllers as Array<{
        name?: string;
        type?: string;
        index?: number;
        battery_level?: string;
        battery_type?: string;
      }>)
    : [];
  const backendPad = backendControllers.length > 0 ? backendControllers[0] : null;
  const batteryLevel = backendPad?.battery_level || 'unknown';
  const hidapiAvailable = Boolean((state as any)?.controller_hidapi_available);
  const libraryGames = Array.isArray((state as any)?.game_library)
    ? ((state as any).game_library as Array<{ id?: string; name?: string; title?: string }>)
    : [];

  const applyTriggerCurve = (raw: number) => {
    if (raw <= triggerDeadzone) return 0;
    const norm = Math.min(1, (raw - triggerDeadzone) / Math.max(0.01, 1 - triggerDeadzone));
    if (triggerCurve === 'hair_trigger') return Math.min(1, Math.pow(norm, 0.45));
    if (triggerCurve === 'smooth') return norm * norm;
    return norm;
  };
  const ltOutput = applyTriggerCurve(triggersRaw.lt);
  const rtOutput = applyTriggerCurve(triggersRaw.rt);

  const isControllerDetected = Boolean(activePad || backendPad);
  const detectedPadLabel = activePad?.id || backendPad?.name || '';
  const detectedConsole: ConsoleType = activePad
    ? activePad.consoleType
    : backendPad
    ? detectConsoleFromGamepadId(`${backendPad.name || ''} ${backendPad.type || ''}`)
    : 'xbox';
  const effectiveConsole = getEffectiveConsole(prefs.glyphPreference, detectedConsole);
  const glyphs = GLYPH_SETS[effectiveConsole];
  const confirmIsEast = getEffectiveConfirmButton(prefs.confirmButton, effectiveConsole) === 'east';

  const contextRows = useMemo(() => getContextBindings(contextMode), [contextMode]);
  const activeTabMeta = CONTEXT_MODE_TABS.find((t) => t.id === contextMode) || CONTEXT_MODE_TABS[0];
  const connectionType = isControllerDetected ? detectConnectionType(detectedPadLabel) : null;
  const consoleCapabilities = useMemo(() => getConsoleCapabilities(effectiveConsole), [effectiveConsole]);

  const handleTestRumble = () => {
    setIsRumblerActive(true);
    sendCommand('trigger_controller_rumble', { left_motor: 0.8, right_motor: 0.8, duration: 0.4 });
    if (activeGamepadIndex !== null) {
      const rawPads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = rawPads[activeGamepadIndex] as any;
      if (pad?.vibrationActuator?.playEffect) {
        try {
          pad.vibrationActuator.playEffect('dual-rumble', {
            startDelay: 0,
            duration: 400,
            weakMagnitude: 0.8,
            strongMagnitude: 0.8,
          });
        } catch {
          // ignore unsupported vibration
        }
      }
    }
    setTimeout(() => setIsRumblerActive(false), 500);
  };

  const handleSave = () => {
    saveControllerPreferences(prefs);
    sendCommand('save_controller_mappings', {
      bindings,
      deadzone,
      trigger_deadzone: triggerDeadzone,
      trigger_curve: triggerCurve,
      per_game_profiles: perGameProfiles,
    });
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2000);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 sm:p-5 bg-white/[0.03] border border-white/10 rounded-2xl sm:rounded-3xl">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 sm:p-3 rounded-2xl bg-neon-green/10 border border-neon-green/30 text-neon-green shrink-0">
            <Gamepad2 className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-black text-white uppercase tracking-wider truncate">
              Controller &amp; Console Detection
            </h3>
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest mt-0.5 truncate">
              {isControllerDetected
                ? `Detected: ${GLYPH_SETS[detectedConsole].label} · ${detectedPadLabel}`
                : 'No controller found — connect by cable or Bluetooth'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isControllerDetected && batteryLevel !== 'unknown' && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 font-mono text-[10px] font-black uppercase text-zinc-200">
              {batteryLevel === 'wired' ? (
                <BatteryCharging className="w-3.5 h-3.5 text-neon-green" />
              ) : batteryLevel === 'full' ? (
                <BatteryFull className="w-3.5 h-3.5 text-neon-green" />
              ) : batteryLevel === 'medium' ? (
                <BatteryMedium className="w-3.5 h-3.5 text-amber-400" />
              ) : batteryLevel === 'low' || batteryLevel === 'empty' ? (
                <BatteryLow className="w-3.5 h-3.5 text-red-400" />
              ) : (
                <Battery className="w-3.5 h-3.5 text-zinc-400" />
              )}
              <span>{batteryLevel}</span>
            </div>
          )}
          {isControllerDetected ? (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-neon-green/10 border border-neon-green/30 text-neon-green font-mono text-[10px] font-black uppercase">
              <span className="w-2 h-2 rounded-full bg-neon-green animate-pulse" />
              <span>{GLYPH_SETS[detectedConsole].label} Connected</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-zinc-400 font-mono text-[10px] font-black uppercase whitespace-nowrap">
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>No Controller Found</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleSave}
            className="flex items-center gap-2 px-4 py-2 bg-neon-green hover:bg-[#8aff00] text-black font-black uppercase text-[10px] tracking-widest rounded-xl transition-all cursor-pointer whitespace-nowrap active:scale-95"
          >
            {savedSuccess ? <Check className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
            <span>{savedSuccess ? 'Saved!' : 'Save'}</span>
          </button>
        </div>
      </div>

      {/* Console Glyph, Confirm Button & Desktop Mode Settings (Custom Popover Dropdowns) */}
      <div ref={menuContainerRef} className="bg-white/[0.03] border border-white/10 rounded-2xl sm:rounded-3xl divide-y divide-white/5 relative z-20">
        {/* Buttons drawn as */}
        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative">
          <div className="min-w-0">
            <h4 className="text-xs font-black text-white uppercase tracking-wide">Buttons drawn as</h4>
            <p className="text-[10px] text-zinc-500 mt-0.5">
              Automatic follows the controller in use ({GLYPH_SETS[detectedConsole].label}: {GLYPH_SETS[detectedConsole].preview}).
            </p>
          </div>
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'glyph' ? null : 'glyph')}
              className={`min-w-[200px] px-3.5 py-2 rounded-xl border text-xs font-bold text-white flex items-center justify-between gap-3 transition-all cursor-pointer ${
                openMenu === 'glyph'
                  ? 'bg-white/10 border-neon-green/50 ring-1 ring-neon-green/25'
                  : 'bg-black/45 border-white/15 hover:border-white/25'
              }`}
            >
              <span className="flex items-center gap-2 whitespace-nowrap">
                <ConsoleBrandIcon consoleType={effectiveConsole} className="w-4 h-4" />
                <span>
                  {prefs.glyphPreference === 'auto'
                    ? `Automatic (${GLYPH_SETS[detectedConsole].label})`
                    : GLYPH_SETS[prefs.glyphPreference].label}
                </span>
              </span>
              <ChevronDown className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform ${openMenu === 'glyph' ? 'rotate-180 text-neon-green' : ''}`} />
            </button>

            {openMenu === 'glyph' && (
              <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-[#101016] border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.8)] p-1.5 z-50">
                <div className="px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-zinc-400">
                  Buttons drawn as
                </div>
                {GLYPH_OPTIONS.map((opt) => {
                  const selected = prefs.glyphPreference === opt.value;
                  const preview = opt.value === 'auto' ? GLYPH_SETS[detectedConsole].preview : opt.preview;
                  const label = opt.value === 'auto' ? `Automatic (${GLYPH_SETS[detectedConsole].label})` : opt.label;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        updatePrefs({ glyphPreference: opt.value });
                        setOpenMenu(null);
                      }}
                      className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left text-xs transition-all cursor-pointer ${
                        selected
                          ? 'bg-neon-green/12 text-white font-bold'
                          : 'text-zinc-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <ConsoleBrandIcon consoleType={opt.value === 'auto' ? detectedConsole : opt.value} className="w-4 h-4" />
                        <span className="truncate">{label}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] font-mono text-zinc-400">{preview}</span>
                        {selected && <Check className="w-3.5 h-3.5 text-neon-green" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Confirm button */}
        <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative">
          <div className="min-w-0">
            <h4 className="text-xs font-black text-white uppercase tracking-wide">Confirm button</h4>
            <p className="text-[10px] text-zinc-500 mt-0.5">
              The other button goes back. Library and overlay follow this setting immediately.
            </p>
          </div>
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'confirm' ? null : 'confirm')}
              className={`min-w-[200px] px-3.5 py-2 rounded-xl border text-xs font-bold text-white flex items-center justify-between gap-3 transition-all cursor-pointer ${
                openMenu === 'confirm'
                  ? 'bg-white/10 border-neon-green/50 ring-1 ring-neon-green/25'
                  : 'bg-black/45 border-white/15 hover:border-white/25'
              }`}
            >
              <span className="flex items-center gap-2 whitespace-nowrap">
                <span
                  style={{
                    backgroundColor: `${(confirmIsEast ? glyphs.east : glyphs.south).color}22`,
                    borderColor: `${(confirmIsEast ? glyphs.east : glyphs.south).color}66`,
                    color: (confirmIsEast ? glyphs.east : glyphs.south).color,
                  }}
                  className="w-5 h-5 rounded-full border text-[10px] font-mono font-black flex items-center justify-center shrink-0"
                >
                  {(confirmIsEast ? glyphs.east : glyphs.south).label}
                </span>
                <span>
                  {prefs.confirmButton === 'auto'
                    ? `Automatic (${confirmIsEast ? 'east' : 'south'})`
                    : prefs.confirmButton === 'south'
                    ? 'South'
                    : 'East'}
                </span>
              </span>
              <ChevronDown className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform ${openMenu === 'confirm' ? 'rotate-180 text-neon-green' : ''}`} />
            </button>

            {openMenu === 'confirm' && (
              <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-3rem)] rounded-2xl bg-[#101016] border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.8)] p-1.5 z-50">
                <div className="px-2.5 pt-1.5 pb-1">
                  <div className="text-[10px] font-black uppercase tracking-wider text-zinc-300">Confirm button</div>
                  <div className="text-[10px] text-zinc-500">The other one goes back.</div>
                </div>
                {CONFIRM_OPTIONS.map((opt) => {
                  const selected = prefs.confirmButton === opt.value;
                  const pill = opt.value === 'east' ? glyphs.east : glyphs.south;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        updatePrefs({ confirmButton: opt.value });
                        setOpenMenu(null);
                      }}
                      className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left text-xs transition-all cursor-pointer ${
                        selected
                          ? 'bg-neon-green/12 text-white font-bold'
                          : 'text-zinc-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          style={{
                            backgroundColor: `${pill.color}22`,
                            borderColor: `${pill.color}66`,
                            color: pill.color,
                          }}
                          className="w-5 h-5 rounded-full border text-[10px] font-mono font-black flex items-center justify-center shrink-0"
                        >
                          {pill.label}
                        </span>
                        <span className="leading-snug">{opt.label}</span>
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-neon-green shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-xs font-black text-white uppercase tracking-wide">Use the controller on the desktop</h4>
            <p className="text-[10px] text-zinc-500 mt-0.5">
              Outside console mode, allow D-pad navigation, right-stick pointer, and {glyphs.l3}+{glyphs.r3} overlay shortcut.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.desktopModeEnabled}
            onClick={() => updatePrefs({ desktopModeEnabled: !prefs.desktopModeEnabled })}
            className={`relative w-11 h-6 rounded-full border transition-all shrink-0 cursor-pointer ${
              prefs.desktopModeEnabled
                ? 'bg-neon-green border-neon-green'
                : 'bg-white/10 border-white/15'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                prefs.desktopModeEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Console Hardware Capabilities & Connection (USB / Bluetooth / Vibration / Haptics / Audio) */}
      <div className="bg-white/[0.03] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-zinc-300 font-mono">
              {glyphs.label} Hardware Features
            </span>
            <span className="text-[9px] font-mono text-zinc-500">
              {activePad ? '(Active Device)' : '(Profile Preview)'}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/10 text-[9px] font-mono font-bold uppercase text-zinc-300">
            {connectionType === 'Bluetooth' ? (
              <Bluetooth className="w-3 h-3 text-sky-400" />
            ) : connectionType === 'USB' ? (
              <Usb className="w-3 h-3 text-neon-green" />
            ) : (
              <Wifi className="w-3 h-3 text-zinc-400" />
            )}
            <span>
              {activePad
                ? `Connected via ${connectionType === 'Unknown' ? 'USB / Bluetooth' : connectionType}`
                : 'Supports USB · Bluetooth · Wireless'}
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {consoleCapabilities.map((cap) => {
            const CapIcon =
              cap.id === 'vibration'
                ? Vibrate
                : cap.id === 'haptics'
                ? Waves
                : cap.id === 'triggers'
                ? Gauge
                : cap.id === 'audio'
                ? Volume2
                : cap.id === 'gyro'
                ? Compass
                : Hand;
            return (
              <div
                key={cap.id}
                className={`px-3.5 py-3 rounded-xl border flex items-center gap-3 min-w-0 ${
                  cap.supported
                    ? 'bg-neon-green/[0.06] border-neon-green/20'
                    : 'bg-white/[0.015] border-white/5 opacity-55'
                }`}
                title={cap.note}
              >
                <div
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                    cap.supported
                      ? 'bg-neon-green/12 border-neon-green/25 text-neon-green'
                      : 'bg-white/[0.03] border-white/10 text-zinc-500'
                  }`}
                >
                  <CapIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[10px] font-black uppercase tracking-wide truncate ${cap.supported ? 'text-white' : 'text-zinc-400'}`}>
                      {cap.label}
                    </span>
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cap.supported ? 'bg-neon-green' : 'bg-zinc-600'}`} />
                  </div>
                  <span className="text-[9px] text-zinc-400 block truncate mt-0.5">{cap.note}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5 Context Mode Tabs */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-black/35 border border-white/10 w-full sm:w-fit">
          {CONTEXT_MODE_TABS.map((tab) => {
            const active = contextMode === tab.id;
            const TabIcon =
              tab.id === 'in_game'
                ? Gamepad2
                : tab.id === 'outside_games'
                ? Home
                : tab.id === 'desktop'
                ? Monitor
                : tab.id === 'overlay'
                ? Layers
                : Tv;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setContextMode(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                  active
                    ? 'bg-neon-green/15 text-neon-green border border-neon-green/30'
                    : 'text-zinc-400 hover:text-white border border-transparent hover:bg-white/[0.04]'
                }`}
              >
                <TabIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-zinc-400 px-1">{activeTabMeta.subtitle}</p>
      </div>

      {/* Main Grid: Live SVG Controller Diagram + Context Mapping Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Dynamic Console-Aware SVG Controller */}
        <div className="lg:col-span-6 bg-black/40 border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col justify-between items-center relative overflow-hidden">
          <div className="w-full flex items-center justify-between mb-2">
            <span className="text-[10px] font-black text-zinc-500 uppercase tracking-widest font-mono">
              Live Input Tester · {glyphs.label}
            </span>
            <span className="text-[9px] font-mono text-neon-green font-bold">
              Confirm: {confirmIsEast ? glyphs.east.label : glyphs.south.label}
            </span>
          </div>

          <div className="relative w-full max-w-[340px] aspect-[4/3] flex items-center justify-center my-3">
            <svg viewBox="0 0 400 300" className="w-full h-full drop-shadow-[0_0_20px_rgba(0,0,0,0.8)]">
              <path
                d="M 100 80 Q 200 65 300 80 C 350 90 380 140 370 210 C 360 270 310 280 280 230 L 250 180 Q 200 190 150 180 L 120 230 C 90 280 40 270 30 210 C 20 140 50 90 100 80 Z"
                fill="#121218"
                stroke="rgba(255,255,255,0.15)"
                strokeWidth="3"
              />

              {/* Left / Right Bumpers */}
              <rect
                x="80" y="55" width="75" height="18" rx="6"
                className={`transition-all ${pressedButtons.has(4) ? 'fill-neon-green stroke-neon-green' : 'fill-zinc-800 stroke-zinc-700'}`}
                strokeWidth="2"
              />
              <text x="117" y="68" textAnchor="middle" className="fill-zinc-300 font-mono text-[10px] font-black pointer-events-none">{glyphs.lb}</text>

              <rect
                x="245" y="55" width="75" height="18" rx="6"
                className={`transition-all ${pressedButtons.has(5) ? 'fill-neon-green stroke-neon-green' : 'fill-zinc-800 stroke-zinc-700'}`}
                strokeWidth="2"
              />
              <text x="282" y="68" textAnchor="middle" className="fill-zinc-300 font-mono text-[10px] font-black pointer-events-none">{glyphs.rb}</text>

              {/* PlayStation DualSense Center Touchpad */}
              {effectiveConsole === 'playstation' && (
                <rect
                  x="156" y="82" width="88" height="40" rx="8"
                  fill="#181822"
                  stroke="rgba(96,165,250,0.35)"
                  strokeWidth="1.5"
                />
              )}

              {/* D-PAD */}
              <g transform={`translate(${effectiveConsole === 'playstation' ? 110 : 110}, ${effectiveConsole === 'playstation' ? 128 : 160})`}>
                <rect x="-10" y="-32" width="20" height="22" rx="3" className={`transition-all ${pressedButtons.has(12) ? 'fill-neon-green' : 'fill-zinc-800'}`} />
                <rect x="-10" y="10" width="20" height="22" rx="3" className={`transition-all ${pressedButtons.has(13) ? 'fill-neon-green' : 'fill-zinc-800'}`} />
                <rect x="-32" y="-10" width="22" height="20" rx="3" className={`transition-all ${pressedButtons.has(14) ? 'fill-neon-green' : 'fill-zinc-800'}`} />
                <rect x="10" y="-10" width="22" height="20" rx="3" className={`transition-all ${pressedButtons.has(15) ? 'fill-neon-green' : 'fill-zinc-800'}`} />
                <circle cx="0" cy="0" r="10" fill="#181820" />
              </g>

              {/* Face Buttons (dynamic per console family) */}
              <g transform="translate(290, 125)">
                <circle
                  cx="0" cy="-25" r="12"
                  fill={pressedButtons.has(3) ? glyphs.north.color : '#27272a'}
                  stroke={pressedButtons.has(3) ? glyphs.north.color : '#3f3f46'}
                  strokeWidth="2"
                />
                <text x="0" y="-21" textAnchor="middle" className="fill-white font-mono text-[10px] font-black pointer-events-none">{glyphs.north.label}</text>

                <circle
                  cx="25" cy="0" r="12"
                  fill={pressedButtons.has(1) ? glyphs.east.color : '#27272a'}
                  stroke={pressedButtons.has(1) ? glyphs.east.color : '#3f3f46'}
                  strokeWidth="2"
                />
                <text x="25" y="4" textAnchor="middle" className="fill-white font-mono text-[10px] font-black pointer-events-none">{glyphs.east.label}</text>

                <circle
                  cx="0" cy="25" r="12"
                  fill={pressedButtons.has(0) ? glyphs.south.color : '#27272a'}
                  stroke={pressedButtons.has(0) ? glyphs.south.color : '#3f3f46'}
                  strokeWidth="2"
                />
                <text x="0" y="29" textAnchor="middle" className="fill-white font-mono text-[10px] font-black pointer-events-none">{glyphs.south.label}</text>

                <circle
                  cx="-25" cy="0" r="12"
                  fill={pressedButtons.has(2) ? glyphs.west.color : '#27272a'}
                  stroke={pressedButtons.has(2) ? glyphs.west.color : '#3f3f46'}
                  strokeWidth="2"
                />
                <text x="-25" y="4" textAnchor="middle" className="fill-white font-mono text-[10px] font-black pointer-events-none">{glyphs.west.label}</text>
              </g>

              {/* Left / Right Sticks (symmetrical bottom layout for PlayStation) */}
              <g transform={`translate(${(effectiveConsole === 'playstation' ? 154 : 140) + leftStick.x * 12}, ${(effectiveConsole === 'playstation' ? 175 : 115) + leftStick.y * 12})`}>
                <circle cx="0" cy="0" r="24" fill="#0d0d12" stroke="rgba(255,255,255,0.2)" strokeWidth="2" />
                <circle cx="0" cy="0" r="18" className={`transition-all ${pressedButtons.has(10) ? 'fill-neon-green' : 'fill-zinc-700'}`} />
              </g>
              <g transform={`translate(${(effectiveConsole === 'playstation' ? 246 : 250) + rightStick.x * 12}, ${175 + rightStick.y * 12})`}>
                <circle cx="0" cy="0" r="24" fill="#0d0d12" stroke="rgba(255,255,255,0.2)" strokeWidth="2" />
                <circle cx="0" cy="0" r="18" className={`transition-all ${pressedButtons.has(11) ? 'fill-neon-green' : 'fill-zinc-700'}`} />
              </g>

              {/* Select & Start */}
              <rect x={effectiveConsole === 'playstation' ? 142 : 175} y={effectiveConsole === 'playstation' ? 88 : 115} width="14" height="8" rx="3" className={`transition-all ${pressedButtons.has(8) ? 'fill-neon-green' : 'fill-zinc-700'}`} />
              <rect x={effectiveConsole === 'playstation' ? 246 : 210} y={effectiveConsole === 'playstation' ? 88 : 115} width="14" height="8" rx="3" className={`transition-all ${pressedButtons.has(9) ? 'fill-neon-green' : 'fill-zinc-700'}`} />
            </svg>
          </div>

          <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-white/5">
            <button
              type="button"
              onClick={handleTestRumble}
              className={`py-2 px-3 rounded-xl border flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                isRumblerActive
                  ? 'bg-neon-green text-black border-neon-green'
                  : 'bg-white/5 border-white/10 text-zinc-300 hover:border-white/20'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0" />
              <span>Test Rumble</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const rawPads = navigator.getGamepads ? navigator.getGamepads() : [];
                const pad = activeGamepadIndex !== null ? rawPads[activeGamepadIndex] : rawPads.find(Boolean);
                if (pad) {
                  stickOffsetRef.current = {
                    lx: pad.axes[0] || 0,
                    ly: pad.axes[1] || 0,
                    rx: pad.axes[2] || 0,
                    ry: pad.axes[3] || 0,
                  };
                  setCalibrationStatus('Calibrated ✓');
                } else {
                  setCalibrationStatus('Connect Pad');
                }
                setTimeout(() => setCalibrationStatus(null), 2000);
              }}
              className="py-2 px-3 rounded-xl border bg-white/5 border-white/10 text-zinc-300 hover:border-neon-green/40 hover:text-neon-green flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
              title="Zero resting stick & gyro offset"
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span>{calibrationStatus || 'Calibrate'}</span>
            </button>

            <div className="flex items-center justify-between px-3 py-1.5 bg-white/5 border border-white/10 rounded-xl font-mono text-[10px]">
              <span className="text-zinc-500 font-bold uppercase flex items-center gap-1.5">
                <Sliders className="w-3 h-3 text-neon-green" /> Deadzone
              </span>
              <span className="text-neon-green font-black">{(deadzone * 100).toFixed(0)}%</span>
            </div>
          </div>
        </div>

        {/* Right: Context Action / Controller / Keyboard Mapping Table */}
        <div className="lg:col-span-6 bg-white/[0.03] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="grid grid-cols-12 gap-2 px-2 text-[9px] font-mono font-black uppercase tracking-widest text-zinc-500">
              <span className="col-span-5">Action</span>
              <span className="col-span-4">Controller</span>
              <span className="col-span-3 text-right">Keyboard</span>
            </div>
            <div className="divide-y divide-white/5">
              {contextRows.map((row) => (
                <div key={row.id} className="grid grid-cols-12 gap-2 items-center px-2 py-2.5 text-[11px]">
                  <span className="col-span-5 font-semibold text-zinc-200">{row.action}</span>
                  <div className="col-span-4 flex flex-wrap items-center gap-1.5">
                    {row.buttons(glyphs, confirmIsEast).map((btn, idx) => (
                      <span
                        key={idx}
                        style={btn.color ? { backgroundColor: `${btn.color}22`, borderColor: `${btn.color}66`, color: btn.color } : undefined}
                        className={`px-2 py-0.5 rounded-md border text-[9.5px] font-mono font-black whitespace-nowrap ${
                          btn.color ? '' : 'bg-white/5 border-white/15 text-zinc-200'
                        }`}
                      >
                        {btn.label}
                      </span>
                    ))}
                  </div>
                  <span className="col-span-3 text-right font-mono text-[10px] text-zinc-400">
                    {row.keyboard}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-white/5 space-y-2 font-mono">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-zinc-400 font-black uppercase">Analog Stick Deadzone</span>
              <span className="text-neon-green font-bold">{(deadzone * 100).toFixed(0)}%</span>
            </div>
            <input
              type="range"
              min="0.05"
              max="0.35"
              step="0.01"
              value={deadzone}
              onChange={(e) => setDeadzone(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-neon-green"
            />
          </div>
        </div>
      </div>

      {/* Real-Time Trigger Curves, DualSense HID Status & Per-Game Controller Profiles */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Trigger Deadzone & Hair-Trigger Curves */}
        <div className="bg-white/[0.03] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black text-zinc-300 uppercase tracking-widest font-mono">
                Trigger Deadzone &amp; Curve ({glyphs.lt} / {glyphs.rt})
              </span>
              <span className="text-[9px] font-mono text-neon-green uppercase font-bold">
                {triggerCurve.replace('_', ' ')}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'linear', label: 'Linear' },
                { id: 'hair_trigger', label: 'Hair Trigger' },
                { id: 'smooth', label: 'Smooth' },
              ] as const).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setTriggerCurve(mode.id)}
                  className={`py-2 px-2 rounded-xl border text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                    triggerCurve === mode.id
                      ? 'bg-neon-green/15 border-neon-green/40 text-neon-green'
                      : 'bg-black/30 border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5 font-mono">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-zinc-400 uppercase">Trigger Deadzone</span>
                <span className="text-neon-green font-bold">{Math.round(triggerDeadzone * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="0.4"
                step="0.01"
                value={triggerDeadzone}
                onChange={(e) => setTriggerDeadzone(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-neon-green"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1 font-mono text-[9.5px]">
              <div className="space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>{glyphs.lt} Live</span>
                  <span className="text-white font-bold">{Math.round(ltOutput * 100)}%</span>
                </div>
                <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                  <div className="h-full bg-neon-green transition-all duration-75" style={{ width: `${Math.round(ltOutput * 100)}%` }} />
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-zinc-400">
                  <span>{glyphs.rt} Live</span>
                  <span className="text-white font-bold">{Math.round(rtOutput * 100)}%</span>
                </div>
                <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                  <div className="h-full bg-cyan-400 transition-all duration-75" style={{ width: `${Math.round(rtOutput * 100)}%` }} />
                </div>
              </div>
            </div>

            {/* Live Response Curve Visualizer (DS4Windows / Steam Input style) */}
            <div className="p-3 rounded-2xl bg-black/35 border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-zinc-400">
                <span>Response Curve</span>
                <span className="flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-neon-green" /> {glyphs.lt}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" /> {glyphs.rt}
                  </span>
                </span>
              </div>

              {(() => {
                const W = 280;
                const H = 112;
                const pad = 10;
                const plotW = W - pad * 2;
                const plotH = H - pad * 2;
                const toX = (v: number) => pad + v * plotW;
                const toY = (v: number) => pad + (1 - v) * plotH;
                const points: string[] = [];
                for (let i = 0; i <= 40; i++) {
                  const x = i / 40;
                  const y = applyTriggerCurve(x);
                  points.push(`${toX(x).toFixed(1)},${toY(y).toFixed(1)}`);
                }
                const pathD = `M ${points.join(' L ')}`;
                const fillD = `${pathD} L ${toX(1).toFixed(1)},${toY(0).toFixed(1)} L ${toX(0).toFixed(1)},${toY(0).toFixed(1)} Z`;
                const dzX = toX(triggerDeadzone);
                return (
                  <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-32 block">
                    {/* Gridlines */}
                    {[0.25, 0.5, 0.75].map((t) => (
                      <g key={t}>
                        <line x1={pad} y1={toY(t)} x2={W - pad} y2={toY(t)} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                        <line x1={toX(t)} y1={pad} x2={toX(t)} y2={H - pad} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                      </g>
                    ))}
                    {/* Frame */}
                    <rect x={pad} y={pad} width={plotW} height={plotH} rx="4" fill="none" stroke="rgba(255,255,255,0.08)" />
                    {/* Shaded Deadzone */}
                    {triggerDeadzone > 0 && (
                      <rect
                        x={pad}
                        y={pad}
                        width={Math.max(0, dzX - pad)}
                        height={plotH}
                        fill="rgba(251,191,36,0.09)"
                      />
                    )}
                    {/* Linear reference */}
                    <line
                      x1={toX(0)}
                      y1={toY(0)}
                      x2={toX(1)}
                      y2={toY(1)}
                      stroke="rgba(255,255,255,0.16)"
                      strokeWidth="1"
                      strokeDasharray="4 4"
                    />
                    {/* Active curve fill + stroke */}
                    <path d={fillD} fill="rgba(163,230,53,0.09)" />
                    <path d={pathD} fill="none" stroke="#a3e635" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    {/* Live LT / RT markers */}
                    <circle
                      cx={toX(triggersRaw.lt)}
                      cy={toY(ltOutput)}
                      r="4.5"
                      fill="#a3e635"
                      stroke="#0a0a0f"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx={toX(triggersRaw.rt)}
                      cy={toY(rtOutput)}
                      r="4.5"
                      fill="#22d3ee"
                      stroke="#0a0a0f"
                      strokeWidth="1.5"
                    />
                  </svg>
                );
              })()}

              <div className="flex justify-between text-[8.5px] font-mono text-zinc-500">
                <span>Deadzone ({Math.round(triggerDeadzone * 100)}%)</span>
                <span>Physical Pull → Output</span>
                <span>100%</span>
              </div>
            </div>
          </div>

          {/* 1-Click Quick Curve Presets */}
          <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[9px] font-mono uppercase tracking-widest text-zinc-500">Quick Presets</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { label: 'Default', curve: 'linear', dz: 0.05 },
                { label: 'FPS Hair', curve: 'hair_trigger', dz: 0.05 },
                { label: 'Racing', curve: 'smooth', dz: 0.02 },
              ] as const).map((preset) => {
                const isActive =
                  triggerCurve === preset.curve && Math.abs(triggerDeadzone - preset.dz) < 0.005;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setTriggerCurve(preset.curve);
                      setTriggerDeadzone(preset.dz);
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-[9px] font-mono font-bold uppercase transition-all cursor-pointer ${
                      isActive
                        ? 'bg-neon-green/15 border-neon-green/40 text-neon-green'
                        : 'bg-black/30 border-white/10 text-zinc-400 hover:text-white hover:border-white/20'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* DualSense USB HID Status + Per-Game Profiles */}
        <div className="bg-white/[0.03] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="p-3 rounded-xl bg-black/35 border border-white/10 flex items-start gap-3">
            {hidapiAvailable ? (
              <Volume2 className="w-4 h-4 text-neon-green shrink-0 mt-0.5" />
            ) : (
              <VolumeX className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-black uppercase tracking-wider text-white">
                  DualSense USB Speaker &amp; Adaptive Triggers
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full border text-[8.5px] font-mono font-black uppercase shrink-0 ${
                    hidapiAvailable
                      ? 'bg-neon-green/12 border-neon-green/30 text-neon-green'
                      : 'bg-amber-400/10 border-amber-400/25 text-amber-400'
                  }`}
                >
                  {hidapiAvailable ? 'Ready' : 'Unavailable'}
                </span>
              </div>
              <p className="text-[9.5px] text-zinc-400 mt-1 leading-relaxed">
                {hidapiAvailable
                  ? 'USB HID audio and adaptive trigger support is active for connected DualSense controllers.'
                  : 'Direct DualSense USB audio and adaptive trigger support is currently unavailable on this system.'}
              </p>
            </div>
          </div>

          <div className="space-y-2" ref={gameMenuContainerRef}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black text-zinc-300 uppercase tracking-widest font-mono block">
                Per-Game Controller Profiles
              </span>
              {libraryGames.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllGames((prev) => !prev)}
                  className="text-[9px] font-mono text-zinc-400 hover:text-neon-green transition-colors cursor-pointer"
                >
                  {showAllGames ? 'Show less' : `Show all (${libraryGames.length})`}
                </button>
              )}
            </div>
            {libraryGames.length === 0 ? (
              <p className="text-[10px] text-zinc-500">
                Scan your games in Library to assign custom Xbox / PlayStation / Nintendo layouts per title.
              </p>
            ) : (
              <div className="space-y-1.5">
                {(showAllGames ? libraryGames : libraryGames.slice(0, 5)).map((g, i, arr) => {
                  const gid = String(g.id || g.name || g.title || i);
                  const gtitle = g.name || g.title || gid;
                  const currentProfile: GlyphPreference = perGameProfiles[gid] || 'auto';
                  const isOpen = openGameMenuId === gid;
                  const openUp = i >= Math.max(2, arr.length - 2);
                  const currentConsole: ConsoleType =
                    currentProfile === 'auto' ? detectedConsole : currentProfile;
                  const currentLabel =
                    currentProfile === 'auto' ? 'Auto' : GLYPH_SETS[currentProfile].label;
                  const profileOptions = GLYPH_OPTIONS.filter((o) => o.value !== 'keyboard');
                  return (
                    <div
                      key={gid}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/35 border border-white/5 hover:border-white/10 transition-colors relative"
                    >
                      <span className="text-[10.5px] font-bold text-zinc-200 truncate">{gtitle}</span>
                      <div className="relative shrink-0">
                        <button
                          type="button"
                          aria-label={`Controller profile for ${gtitle}`}
                          aria-expanded={isOpen}
                          onClick={() => setOpenGameMenuId(isOpen ? null : gid)}
                          className={`min-w-[126px] px-2.5 py-1.5 rounded-xl border text-[10px] font-bold text-white flex items-center justify-between gap-2 transition-all cursor-pointer ${
                            isOpen
                              ? 'bg-white/10 border-neon-green/50 ring-1 ring-neon-green/25'
                              : 'bg-zinc-900/90 border-white/10 hover:border-white/25'
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <ConsoleBrandIcon consoleType={currentConsole} className="w-3.5 h-3.5" />
                            <span className="truncate">{currentLabel}</span>
                          </span>
                          <ChevronDown
                            className={`w-3 h-3 text-zinc-400 shrink-0 transition-transform ${
                              isOpen ? 'rotate-180 text-neon-green' : ''
                            }`}
                          />
                        </button>

                        {isOpen && (
                          <div
                            className={`absolute right-0 ${
                              openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                            } w-48 rounded-2xl bg-[#101016] border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.85)] p-1.5 z-50`}
                          >
                            {profileOptions.map((opt) => {
                              const selected = currentProfile === opt.value;
                              const optConsole: ConsoleType =
                                opt.value === 'auto' ? detectedConsole : opt.value;
                              const optLabel = opt.value === 'auto' ? 'Auto' : opt.label;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => {
                                    setPerGameProfiles((prev) => ({
                                      ...prev,
                                      [gid]: opt.value,
                                    }));
                                    setOpenGameMenuId(null);
                                  }}
                                  className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left text-[10.5px] transition-all cursor-pointer ${
                                    selected
                                      ? 'bg-neon-green/12 text-white font-bold'
                                      : 'text-zinc-300 hover:bg-white/[0.06]'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <ConsoleBrandIcon consoleType={optConsole} className="w-3.5 h-3.5" />
                                    <span className="truncate">{optLabel}</span>
                                  </span>
                                  {selected && <Check className="w-3 h-3 text-neon-green shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mission Control Custom Feature Bindings */}
      <div className="bg-white/[0.03] border border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-black text-zinc-400 uppercase tracking-widest font-mono">
            Custom Feature Shortcuts
          </span>
          <button
            type="button"
            onClick={() => setBindings({ boost: 'LB+RB', voice_ai: 'DPAD_UP', vision_recon: 'Y', story_skip: 'X', toggle_overlay: 'L3+R3' })}
            className="text-[9px] font-mono text-zinc-500 hover:text-zinc-300 flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Reset Defaults
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {ACTION_DEFINITIONS.map((act) => {
            const isRecording = recordingAction === act.id;
            const currentBind = bindings[act.id] || act.defaultBtn;
            return (
              <div
                key={act.id}
                className="p-3.5 bg-black/40 border border-white/5 hover:border-white/15 rounded-2xl flex items-center justify-between gap-3 transition-all"
              >
                <div className="min-w-0">
                  <h5 className="text-[11px] font-black text-white uppercase tracking-tight truncate">{act.label}</h5>
                  <p className="text-[9px] text-zinc-500 truncate">{act.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setRecordingAction(isRecording ? null : act.id)}
                  className={`px-3 py-1.5 rounded-xl border text-[10px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer shrink-0 ${
                    isRecording
                      ? 'bg-neon-green/20 border-neon-green text-neon-green animate-pulse'
                      : 'bg-white/5 border-white/15 text-zinc-200 hover:border-neon-green/40 hover:text-neon-green'
                  }`}
                >
                  {isRecording ? 'Press...' : currentBind}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
