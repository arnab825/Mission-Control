"""
Mission Control — Profile Service
Strict input schema validation and owner-scoped profile management.
"""
from __future__ import annotations

from typing import Any, Dict

from services.security.authorization import AuthorizationError, VerifiedSession
from services.security.ownership import assert_owner
from services.security.permissions import Permission, require_permission
from .account_repository import AccountRepository

ALLOWED_PROFILE_FIELDS = {"displayName", "avatarUrl"}


class ProfileService:
    """Handles reading and updating the authenticated user's profile."""

    def __init__(self, repo: AccountRepository):
        self.repo = repo

    def get_current_profile(self, session: VerifiedSession) -> Dict[str, Any]:
        require_permission(session, Permission.READ_PROFILE)
        profile = self.repo.get_profile(session.user_id)
        if not profile:
            return {
                "id": session.user_id,
                "displayName": session.email.split("@")[0] if session.email else "Guest",
                "email": session.email,
                "avatarUrl": "",
            }
        assert_owner(session, profile["id"], "profile")
        return profile

    def update_profile(self, session: VerifiedSession, updates: Dict[str, Any]) -> Dict[str, Any]:
        require_permission(session, Permission.WRITE_PROFILE)
        if not isinstance(updates, dict):
            raise ValueError("Profile update payload must be an object")
        unexpected = set(updates.keys()) - ALLOWED_PROFILE_FIELDS
        if unexpected:
            raise AuthorizationError(f"Forbidden or unexpected profile fields: {sorted(unexpected)}")

        display_name = updates.get("displayName", "")
        avatar_url = updates.get("avatarUrl", "")
        if not isinstance(display_name, str) or len(display_name) > 120:
            raise ValueError("displayName must be a string <= 120 characters")
        if not isinstance(avatar_url, str) or len(avatar_url) > 1024:
            raise ValueError("avatarUrl must be a string <= 1024 characters")

        return self.repo.upsert_profile(
            user_id=session.user_id,
            display_name=display_name.strip(),
            email=session.email,
            avatar_url=avatar_url.strip(),
        )
