import { useEffect, useRef, useState } from 'react';

interface UseGamepadNavigationOptions {
  itemCount: number;
  columns?: number;
  enabled?: boolean;
  onSelect: (index: number) => void;
  onBack?: () => void;
}

/**
 * Lightweight Gamepad D-pad + A/B navigation hook for handhelds (ROG Ally, Legion Go, Steam Deck)
 * and couch-TV setups. Only runs its polling loop while a gamepad is connected.
 */
export function useGamepadNavigation({
  itemCount,
  columns = 3,
  enabled = true,
  onSelect,
  onBack,
}: UseGamepadNavigationOptions) {
  const [connected, setConnected] = useState<boolean>(() => {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return false;
    return Array.from(navigator.getGamepads()).some(Boolean);
  });
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const lastMoveRef = useRef<number>(0);
  const prevButtonsRef = useRef<{ a: boolean; b: boolean }>({ a: false, b: false });

  useEffect(() => {
    const onConnect = () => setConnected(true);
    const onDisconnect = () => {
      const stillConnected = Array.from(navigator.getGamepads?.() || []).some(Boolean);
      setConnected(stillConnected);
      if (!stillConnected) setFocusedIndex(-1);
    };
    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('gamepaddisconnected', onDisconnect);
    return () => {
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('gamepaddisconnected', onDisconnect);
    };
  }, []);

  useEffect(() => {
    if (!connected || !enabled || itemCount <= 0) return;
    let rafId = 0;

    const tick = () => {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
      const pad = pads.find(Boolean);
      if (pad) {
        const now = performance.now();
        const axisX = pad.axes[0] ?? 0;
        const axisY = pad.axes[1] ?? 0;
        const left = Boolean(pad.buttons[14]?.pressed) || axisX < -0.55;
        const right = Boolean(pad.buttons[15]?.pressed) || axisX > 0.55;
        const up = Boolean(pad.buttons[12]?.pressed) || axisY < -0.55;
        const down = Boolean(pad.buttons[13]?.pressed) || axisY > 0.55;

        if ((left || right || up || down) && now - lastMoveRef.current > 180) {
          lastMoveRef.current = now;
          setFocusedIndex((prev) => {
            const cur = prev < 0 ? 0 : prev;
            if (right) return Math.min(itemCount - 1, cur + 1);
            if (left) return Math.max(0, cur - 1);
            if (down) return Math.min(itemCount - 1, cur + columns);
            if (up) return Math.max(0, cur - columns);
            return cur;
          });
        }

        const aPressed = Boolean(pad.buttons[0]?.pressed);
        const bPressed = Boolean(pad.buttons[1]?.pressed);
        if (aPressed && !prevButtonsRef.current.a && focusedIndex >= 0 && focusedIndex < itemCount) {
          onSelect(focusedIndex);
        }
        if (bPressed && !prevButtonsRef.current.b) {
          if (onBack) onBack();
          else setFocusedIndex(-1);
        }
        prevButtonsRef.current = { a: aPressed, b: bPressed };
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [connected, enabled, itemCount, columns, focusedIndex, onSelect, onBack]);

  return { connected, focusedIndex, setFocusedIndex };
}
