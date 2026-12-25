"""
Mission Control — Adaptive Memory Optimizer
Provides safe, cooldown-gated memory cleanup, launcher awareness (Steam/Epic/EA/Ubisoft
are never treated as games), and game-mode activate/restore lifecycle.
"""
from __future__ import annotations

import gc
import logging
import os
import sys
import threading
import time
from collections import deque
from typing import Any, Dict, List, Optional

import psutil

logger = logging.getLogger("services.memory.optimizer")

LAUNCHER_PROCESS_NAMES = {
    "steam.exe",
    "steamwebhelper.exe",
    "epicgameslauncher.exe",
    "epicwebhelper.exe",
    "eadesktop.exe",
    "ealink.exe",
    "upc.exe",
    "ubisoftconnect.exe",
    "galaxyclient.exe",
    "battle.net.exe",
    "launcher.exe",
    "riotclientservices.exe",
    "riotclientux.exe",
    "heroic.exe",
    "xboxapp.exe",
}


class MemoryOptimizer:
    """Safe, cooldown-aware optimizer reusing backend working-set compaction."""

    def __init__(self, cooldown_seconds: float = 60.0):
        self.cooldown_seconds = float(cooldown_seconds)
        self._lock = threading.RLock()
        self._last_cleanup_ts: float = 0.0
        self._active_game: Optional[str] = None
        self._active_launchers: set[str] = set()
        self._game_mode_active: bool = False
        self._history: deque[Dict[str, Any]] = deque(maxlen=50)

    @staticmethod
    def is_launcher_process(process_name: str) -> bool:
        return os.path.basename(str(process_name or "")).strip().lower() in LAUNCHER_PROCESS_NAMES

    def remaining_cooldown(self, now: Optional[float] = None) -> float:
        t = now if now is not None else time.time()
        elapsed = t - self._last_cleanup_ts
        return round(max(0.0, self.cooldown_seconds - elapsed), 2)

    def run_safe_cleanup(self, reason: str = "adaptive", force: bool = False) -> Dict[str, Any]:
        """
        Perform safe GC + backend working-set trim (and CUDA cache clear if loaded),
        enforcing cooldowns and never killing arbitrary applications or aggressively
        purging Windows standby lists.
        """
        with self._lock:
            now = time.time()
            rem = self.remaining_cooldown(now)
            if not force and rem > 0:
                entry = {
                    "timestamp": now,
                    "reason": reason,
                    "executed": False,
                    "skipped_reason": "cooldown_active",
                    "cooldown_remaining_s": rem,
                    "freed_mb": 0.0,
                }
                self._history.append(entry)
                return entry

            proc = psutil.Process(os.getpid())
            before_rss = proc.memory_info().rss
            before_vm = psutil.virtual_memory()

            gc.collect()
            trimmed = 0
            try:
                from system.optimizer import Optimizer
                trimmed = Optimizer.trim_working_set_memory()
            except Exception as exc:
                logger.debug("Working-set trim note: %s", exc)

            try:
                if "torch" in sys.modules:
                    import torch
                    if torch.cuda.is_available():
                        torch.cuda.empty_cache()
            except Exception:
                pass

            after_rss = proc.memory_info().rss
            after_vm = psutil.virtual_memory()
            self._last_cleanup_ts = now

            process_freed_mb = round(max(0.0, (before_rss - after_rss) / (1024 * 1024)), 2)
            system_freed_mb = round(max(0.0, (before_vm.used - after_vm.used) / (1024 * 1024)), 2)
            entry = {
                "timestamp": now,
                "reason": reason,
                "executed": True,
                "working_set_trimmed": bool(trimmed),
                "process_rss_before_mb": round(before_rss / (1024 * 1024), 2),
                "process_rss_after_mb": round(after_rss / (1024 * 1024), 2),
                "process_freed_mb": process_freed_mb,
                "freed_mb": max(process_freed_mb, system_freed_mb),
                "usage_pct": round(float(after_vm.percent), 1),
                "used_gb": round(after_vm.used / (1024 ** 3), 2),
                "total_gb": round(after_vm.total / (1024 ** 3), 2),
            }
            self._history.append(entry)
            return entry

    def on_process_started(self, process_name: str, is_known_game: bool = False) -> Dict[str, Any]:
        """
        Handle launcher vs actual game startup cleanly:
        - Launchers: record active launcher, avoid aggressive cleanup or game mode.
        - Games: activate game-aware mode cleanly.
        """
        clean_name = os.path.basename(str(process_name or "")).strip()
        if self.is_launcher_process(clean_name) and not is_known_game:
            with self._lock:
                self._active_launchers.add(clean_name.lower())
            return {
                "classification": "LAUNCHER",
                "process": clean_name,
                "game_mode_active": self._game_mode_active,
                "cleanup_skipped": True,
                "reason": "Launcher startup does not trigger game-mode or aggressive cleanup",
            }

        with self._lock:
            self._active_game = clean_name or "Game"
            self._game_mode_active = True
        cleanup_res = self.run_safe_cleanup(reason=f"game_start:{self._active_game}", force=False)
        return {
            "classification": "GAME",
            "process": clean_name,
            "game_mode_active": True,
            "cleanup": cleanup_res,
        }

    def on_process_exited(self, process_name: str) -> Dict[str, Any]:
        clean_name = os.path.basename(str(process_name or "")).strip()
        if self.is_launcher_process(clean_name):
            with self._lock:
                self._active_launchers.discard(clean_name.lower())
            return {
                "classification": "LAUNCHER",
                "process": clean_name,
                "game_mode_active": self._game_mode_active,
                "restored": False,
            }

        with self._lock:
            was_active = self._game_mode_active
            self._active_game = None
            self._game_mode_active = False
        return {
            "classification": "GAME",
            "process": clean_name,
            "game_mode_active": False,
            "restored": was_active,
        }

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "cooldown_seconds": self.cooldown_seconds,
                "cooldown_remaining_s": self.remaining_cooldown(),
                "game_mode_active": self._game_mode_active,
                "active_game": self._active_game,
                "active_launchers": sorted(self._active_launchers),
                "history_count": len(self._history),
            }

    def get_history(self, limit: int = 20) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self._history)
        return items[-max(1, int(limit)):]
