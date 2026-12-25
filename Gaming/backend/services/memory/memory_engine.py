"""
Mission Control — Independent Memory Engine Service
Coordinates periodic system resource monitoring, pressure detection, launcher/game-aware
optimization, and safe backend API diagnostics.
"""
from __future__ import annotations

import threading
from typing import Any, Dict, List, Optional

from .memory_monitor import MemoryMonitor
from .memory_optimizer import MemoryOptimizer


class MemoryEngine:
    """Independent system resource-management engine (not AI conversation memory)."""

    def __init__(
        self,
        account_repo=None,
        cooldown_seconds: float = 60.0,
        poll_interval_seconds: float = 5.0,
    ):
        self.account_repo = account_repo
        self.poll_interval_seconds = max(2.0, float(poll_interval_seconds))
        self.monitor = MemoryMonitor()
        self.optimizer = MemoryOptimizer(cooldown_seconds=cooldown_seconds)
        self._stop_event = threading.Event()
        self._worker_thread: Optional[threading.Thread] = None

    def start_background_monitor(self) -> None:
        if self._worker_thread and self._worker_thread.is_alive():
            return
        self._stop_event.clear()

        def _loop():
            while not self._stop_event.is_set():
                snap = self.monitor.sample()
                if snap["pressure"] == "critical":
                    self.optimizer.run_safe_cleanup(reason="pressure_critical", force=False)
                self._stop_event.wait(self.poll_interval_seconds)

        self._worker_thread = threading.Thread(
            target=_loop,
            name="MemoryEngineMonitor",
            daemon=True,
        )
        self._worker_thread.start()

    def stop_background_monitor(self) -> None:
        self._stop_event.set()

    def get_memory_status(self) -> Dict[str, Any]:
        return self.monitor.sample()

    def get_resource_diagnostics(self, top_n: int = 5) -> Dict[str, Any]:
        snapshot = self.monitor.sample()
        return {
            "snapshot": snapshot,
            "top_working_sets": self.monitor.get_top_working_sets(limit=top_n),
            "leak_check": self.monitor.detect_backend_leak_trend(),
            "history": self.monitor.get_history(limit=20),
        }

    def get_optimization_status(self) -> Dict[str, Any]:
        return self.optimizer.get_status()

    def request_safe_optimization(self, reason: str = "manual", force: bool = False) -> Dict[str, Any]:
        return self.optimizer.run_safe_cleanup(reason=reason, force=force)

    def get_optimization_history(self, limit: int = 20) -> List[Dict[str, Any]]:
        return self.optimizer.get_history(limit=limit)

    def notify_process_event(self, process_name: str, event: str = "start", is_known_game: bool = False) -> Dict[str, Any]:
        if event == "exit":
            return self.optimizer.on_process_exited(process_name)
        return self.optimizer.on_process_started(process_name, is_known_game=is_known_game)
