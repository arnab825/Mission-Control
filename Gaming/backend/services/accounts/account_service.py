"""
Mission Control — Account Service
High-level user-isolated operations for linked accounts, preferences, and library scoping.
"""
from __future__ import annotations

from typing import Any, Dict, List

from services.security.authorization import AuthorizationError, VerifiedSession
from services.security.ownership import assert_owner
from services.security.permissions import Permission, require_permission
from .account_repository import AccountRepository

ALLOWED_PREFERENCE_TOP_KEYS = {"preferences", "theme"}
ALLOWED_MEMORY_PREF_KEYS = {"autoOptimize", "cooldownSeconds", "pressureThresholdPct", "gameModeEnabled"}


class AccountService:
    """User-scoped account operations with strict ownership validation."""

    def __init__(self, repo: AccountRepository, auth_service=None):
        self.repo = repo
        self.auth = auth_service

    def get_authorized_accounts(self, session: VerifiedSession) -> List[Dict[str, Any]]:
        require_permission(session, Permission.READ_PROFILE)
        if self.auth:
            return self.auth.identities.get_authorized_identities(session)
        return self.repo.get_user_accounts_for_owner(session.user_id)

    def remove_authorized_identity(
        self,
        session: VerifiedSession,
        target_key_or_id: str,
        target_owner_user_id: str = "",
    ) -> List[Dict[str, Any]]:
        require_permission(session, Permission.WRITE_PROFILE)
        if target_owner_user_id:
            assert_owner(session, target_owner_user_id, "linked account")
        self.repo.remove_user_account_for_owner(session.user_id, target_key_or_id)
        return self.get_authorized_accounts(session)

    def get_preferences(self, session: VerifiedSession, requested_user_id: str = "") -> Dict[str, Any]:
        require_permission(session, Permission.READ_PREFERENCES)
        if requested_user_id:
            assert_owner(session, requested_user_id, "preferences")
        return self.repo.get_preferences(session.user_id)

    def update_preferences(
        self,
        session: VerifiedSession,
        payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        require_permission(session, Permission.WRITE_PREFERENCES)
        if not isinstance(payload, dict):
            raise ValueError("Preferences payload must be a JSON object")
        target_uid = payload.get("userId") or payload.get("user_id")
        if target_uid:
            assert_owner(session, str(target_uid), "preferences")
        clean_keys = set(payload.keys()) - {"userId", "user_id", "sessionId", "token"}
        unexpected = clean_keys - ALLOWED_PREFERENCE_TOP_KEYS
        if unexpected:
            raise ValueError(f"Unexpected preference fields: {sorted(unexpected)}")
        prefs = payload.get("preferences") or {}
        if not isinstance(prefs, dict):
            raise ValueError("preferences must be an object")
        theme = payload.get("theme")
        if theme is not None and (not isinstance(theme, str) or len(theme) > 32):
            raise ValueError("theme must be a short string")
        return self.repo.update_preferences(session.user_id, prefs, theme=theme)

    def get_memory_preferences(self, session: VerifiedSession) -> Dict[str, Any]:
        require_permission(session, Permission.READ_PREFERENCES)
        return self.repo.get_memory_preferences(session.user_id)

    def update_memory_preferences(self, session: VerifiedSession, settings: Dict[str, Any]) -> Dict[str, Any]:
        require_permission(session, Permission.WRITE_PREFERENCES)
        if not isinstance(settings, dict):
            raise ValueError("Memory preferences must be an object")
        unexpected = set(settings.keys()) - ALLOWED_MEMORY_PREF_KEYS
        if unexpected:
            raise AuthorizationError(f"Unexpected memory preference keys: {sorted(unexpected)}")
        return self.repo.update_memory_preferences(session.user_id, settings)
