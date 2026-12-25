"""
Mission Control — Memory Monitor
Samples system RAM, available/committed/standby memory, working sets, CPU,
optional GPU VRAM, and Mission Control backend RSS with pressure detection.
"""
from __future__ import annotations

import logging
import os
import sys
import threading
import time
from collections import deque
from typing import Any, Dict, List, Optional

import psutil

logger = logging.getLogger("services.memory.monitor")


class MemoryMonitor:
    """Periodic system & process resource monitor with bounded history."""

    def __init__(
        self,
        history_size: int = 60,
        elevated_threshold_pct: float = 75.0,
        critical_threshold_pct: float = 88.0,
    ):
        self.elevated_threshold_pct = float(elevated_threshold_pct)
        self.critical_threshold_pct = float(critical_threshold_pct)
        self._history: deque[Dict[str, Any]] = deque(maxlen=max(10, history_size))
        self._lock = threading.RLock()
        self._proc = psutil.Process(os.getpid())

    def sample(self) -> Dict[str, Any]:
        """Collect a fresh resource snapshot and append to history."""
        vm = psutil.virtual_memory()
        swap = psutil.swap_memory()
        cpu_pct = psutil.cpu_percent(interval=None)
        backend_mem = self._proc.memory_info()
        backend_rss_mb = round(backend_mem.rss / (1024 * 1024), 2)

        committed_mb = round((vm.used + swap.used) / (1024 * 1024), 1)
        available_mb = round(vm.available / (1024 * 1024), 1)
        total_mb = round(vm.total / (1024 * 1024), 1)
        used_mb = round(vm.used / (1024 * 1024), 1)
        standby_mb = round(max(0.0, getattr(vm, "cached", 0) or (vm.total - vm.used - vm.free)) / (1024 * 1024), 1)

        pressure = "normal"
        if vm.percent >= self.critical_threshold_pct:
            pressure = "critical"
        elif vm.percent >= self.elevated_threshold_pct:
            pressure = "elevated"

        vram_info = self._sample_vram()
        snapshot = {
            "timestamp": time.time(),
            "ram_total_mb": total_mb,
            "ram_used_mb": used_mb,
            "ram_available_mb": available_mb,
            "ram_percent": round(float(vm.percent), 1),
            "committed_mb": committed_mb,
            "standby_mb": standby_mb,
            "cpu_percent": round(float(cpu_pct), 1),
            "backend_rss_mb": backend_rss_mb,
            "pressure": pressure,
            "vram": vram_info,
        }
        with self._lock:
            self._history.append(snapshot)
        return snapshot

    @staticmethod
    def _sample_vram() -> Dict[str, Any]:
        try:
            if "torch" in sys.modules:
                import torch
                if torch.cuda.is_available():
                    free_b, total_b = torch.cuda.mem_get_info()
                    return {
                        "supported": True,
                        "total_mb": round(total_b / (1024 * 1024), 1),
                        "free_mb": round(free_b / (1024 * 1024), 1),
                        "used_mb": round((total_b - free_b) / (1024 * 1024), 1),
                    }
        except Exception:
            pass
        return {"supported": False, "total_mb": 0.0, "free_mb": 0.0, "used_mb": 0.0}

    def get_top_working_sets(self, limit: int = 5) -> List[Dict[str, Any]]:
        """Return top non-system working-set consumers without terminating any process."""
        ignored = {
            "system idle process", "system", "registry", "smss.exe", "csrss.exe",
            "wininit.exe", "services.exe", "lsass.exe", "svchost.exe", "dwm.exe",
            "memory compression",
        }
        consumers: List[Dict[str, Any]] = []
        try:
            for proc in psutil.process_iter(["pid", "name", "memory_info"]):
                try:
                    name = (proc.info.get("name") or "").strip()
                    mem_info = proc.info.get("memory_info")
                    if not name or not mem_info or name.lower() in ignored:
                        continue
                    rss_mb = round(mem_info.rss / (1024 * 1024), 1)
                    if rss_mb >= 25.0:
                        consumers.append({"pid": proc.info["pid"], "name": name, "working_set_mb": rss_mb})
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    continue
        except Exception:
            pass
        consumers.sort(key=lambda item: item["working_set_mb"], reverse=True)
        return consumers[:max(1, int(limit))]

    def detect_backend_leak_trend(self, min_samples: int = 5, growth_mb_threshold: float = 100.0) -> Dict[str, Any]:
        """Check whether backend RSS has grown monotonically over recent samples."""
        with self._lock:
            samples = list(self._history)
        if len(samples) < min_samples:
            return {"suspected": False, "samples": len(samples), "delta_mb": 0.0}
        recent = samples[-min_samples:]
        delta = round(recent[-1]["backend_rss_mb"] - recent[0]["backend_rss_mb"], 2)
        monotonic = all(recent[i]["backend_rss_mb"] <= recent[i + 1]["backend_rss_mb"] for i in range(len(recent) - 1))
        return {
            "suspected": bool(monotonic and delta >= growth_mb_threshold),
            "samples": len(recent),
            "delta_mb": delta,
        }

    def get_history(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self._history)
        return items[-max(1, int(limit)):]
