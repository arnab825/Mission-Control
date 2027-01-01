import { useEffect, useRef, useState } from 'react';
import {
  CONTROLLER_PREFS_EVENT,
  detectConsoleFromGamepadId,
  getEffectiveConfirmButton,
  getEffectiveConsole,
  GLYPH_SETS,
  loadControllerPreferences,
  type ConsoleType,
  type ControllerPreferences,
} from '../utils/controllerProfiles';

interface UseGamepadNavigationOptions {
  itemCount: number;
  columns?: number;
  enabled?: boolean;
  onSelect: (index: number) => void;
  onBack?: () => void;
  onSearch?: () => void;
  onPrevTab?: () => void;
  onNextTab?: () => void;
  onToggleOverlay?: () => void;
}

/**
 * Console-aware Gamepad navigation hook for Xbox, PlayStation, Nintendo Switch,
 * Steam Deck, and handheld PCs (ROG Ally, Legion Go). Only polls while connected.
 */
export function useGamepadNavigation({
  itemCount,
  columns = 3,
  enabled = true,
  onSelect,
  onBack,
  onSearch,
  onPrevTab,
  onNextTab,
  onToggleOverlay,
}: UseGamepadNavigationOptions) {
  const [prefs, setPrefs] = useState<ControllerPreferences>(() => loadControllerPreferences());
  const [connected, setConnected] = useState<boolean>(() => {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return false;
    return Array.from(navigator.getGamepads()).some(Boolean);
  });
  const [gamepadName, setGamepadName] = useState<string>('');
  const [detectedConsole, setDetectedConsole] = useState<ConsoleType>('xbox');
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const lastMoveRef = useRef<number>(0);
  const prevButtonsRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    const syncPrefs = (e: Event) => {
      const detail = (e as CustomEvent<ControllerPreferences>).detail;
      setPrefs(detail || loadControllerPreferences());
    };
    window.addEventListener(CONTROLLER_PREFS_EVENT, syncPrefs);
    return () => window.removeEventListener(CONTROLLER_PREFS_EVENT, syncPrefs);
  }, []);

  useEffect(() => {
    const syncPad = () => {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) as Gamepad[] : [];
      const primary = pads[0];
      setConnected(Boolean(primary));
      if (primary) {
        setGamepadName(primary.id || 'Controller');
        setDetectedConsole(detectConsoleFromGamepadId(primary.id));
      } else {
        setGamepadName('');
        setDetectedConsole('xbox');
        setFocusedIndex(-1);
      }
    };
    syncPad();
    window.addEventListener('gamepadconnected', syncPad);
    window.addEventListener('gamepaddisconnected', syncPad);
    return () => {
      window.removeEventListener('gamepadconnected', syncPad);
      window.removeEventListener('gamepaddisconnected', syncPad);
    };
  }, []);

  const effectiveConsole = getEffectiveConsole(prefs.glyphPreference, detectedConsole);
  const glyphs = GLYPH_SETS[effectiveConsole];
  const confirmIsEast = getEffectiveConfirmButton(prefs.confirmButton, effectiveConsole) === 'east';

  useEffect(() => {
    if (!connected || !enabled) return;
    let rafId = 0;

    const tick = () => {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
      const pad = pads.find(Boolean);
      if (pad) {
        const now = performance.now();
        const prev = prevButtonsRef.current;

        // L3 + R3 combo: toggle HUD overlay
        const l3r3 = Boolean(pad.buttons[10]?.pressed) && Boolean(pad.buttons[11]?.pressed);
        if (l3r3 && !prev.l3r3) {
          if (onToggleOverlay) onToggleOverlay();
          else (window as any).electronAPI?.toggleHUD?.();
        }
        prev.l3r3 = l3r3;

        if (itemCount > 0) {
          const axisX = pad.axes[0] ?? 0;
          const axisY = pad.axes[1] ?? 0;
          const left = Boolean(pad.buttons[14]?.pressed) || axisX < -0.55;
          const right = Boolean(pad.buttons[15]?.pressed) || axisX > 0.55;
          const up = Boolean(pad.buttons[12]?.pressed) || axisY < -0.55;
          const down = Boolean(pad.buttons[13]?.pressed) || axisY > 0.55;

          if ((left || right || up || down) && now - lastMoveRef.current > 180) {
            lastMoveRef.current = now;
            setFocusedIndex((curPrev) => {
              const cur = curPrev < 0 ? 0 : curPrev;
              if (right) return Math.min(itemCount - 1, cur + 1);
              if (left) return Math.max(0, cur - 1);
              if (down) return Math.min(itemCount - 1, cur + columns);
              if (up) return Math.max(0, cur - columns);
              return cur;
            });
          }

          const south = Boolean(pad.buttons[0]?.pressed);
          const east = Boolean(pad.buttons[1]?.pressed);
          const confirmPressed = confirmIsEast ? east : south;
          const backPressed = confirmIsEast ? south : east;

          if (confirmPressed && !prev.confirm && focusedIndex >= 0 && focusedIndex < itemCount) {
            onSelect(focusedIndex);
          }
          if (backPressed && !prev.back) {
            if (onBack) onBack();
            else setFocusedIndex(-1);
          }
          prev.confirm = confirmPressed;
          prev.back = backPressed;
        }

        const north = Boolean(pad.buttons[3]?.pressed);
        const lb = Boolean(pad.buttons[4]?.pressed);
        const rb = Boolean(pad.buttons[5]?.pressed);

        if (north && !prev.north && onSearch) onSearch();
        if (lb && !prev.lb && onPrevTab) onPrevTab();
        if (rb && !prev.rb && onNextTab) onNextTab();

        prev.north = north;
        prev.lb = lb;
        prev.rb = rb;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [connected, enabled, itemCount, columns, focusedIndex, confirmIsEast, onSelect, onBack, onSearch, onPrevTab, onNextTab, onToggleOverlay]);

  return {
    connected,
    gamepadName,
    detectedConsole,
    effectiveConsole,
    glyphs,
    confirmIsEast,
    focusedIndex,
    setFocusedIndex,
  };
}
