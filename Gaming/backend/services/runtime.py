"""
Mission Control — Backend Services Runtime Container
Lazily instantiates and shares security, auth, account, and memory engine services.
"""
from __future__ import annotations

import threading
from typing import Any, Dict, Optional

from services.accounts.account_repository import AccountRepository
from services.accounts.account_service import AccountService
from services.accounts.profile_service import ProfileService
from services.auth.auth_service import AuthService
from services.auth.identity_service import IdentityService
from services.auth.session_service import SessionService
from services.security.authorization import SecurityContext


class ServiceContainer:
    """Thread-safe container holding initialized backend services."""

    def __init__(self, config: Optional[Dict[str, Any]] = None):
        self.config = config or {}
        from ai_brain.memory import GameMemory
        self.memory_db = GameMemory(config=self.config)
        try:
            from system.db_manager import get_db
            self.supabase_db = get_db()
        except Exception:
            self.supabase_db = None

        self.security = SecurityContext()
        self.account_repo = AccountRepository(memory_db=self.memory_db, supabase_db=self.supabase_db)
        self.session_service = SessionService(security_ctx=self.security, memory_db=self.memory_db)
        self.identity_service = IdentityService(account_repo=self.account_repo)
        self.auth_service = AuthService(
            session_service=self.session_service,
            identity_service=self.identity_service,
            account_repo=self.account_repo,
            security_ctx=self.security,
        )
        self.profile_service = ProfileService(repo=self.account_repo)
        self.account_service = AccountService(repo=self.account_repo, auth_service=self.auth_service)
        self._memory_engine = None

    @property
    def memory_engine(self):
        if self._memory_engine is None:
            from services.memory.memory_engine import MemoryEngine
            self._memory_engine = MemoryEngine(account_repo=self.account_repo)
        return self._memory_engine


_container_lock = threading.Lock()
_container_instance: Optional[ServiceContainer] = None


def get_services(config: Optional[Dict[str, Any]] = None) -> ServiceContainer:
    """Return the shared ServiceContainer singleton."""
    global _container_instance
    with _container_lock:
        if _container_instance is None:
            _container_instance = ServiceContainer(config=config)
        return _container_instance


def reset_services_for_tests() -> None:
    """Reset the singleton container (for isolated unit tests)."""
    global _container_instance
    with _container_lock:
        _container_instance = None
