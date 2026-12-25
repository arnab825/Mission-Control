"""
Mission Control — Authorized Linked Identity Service
Manages identities explicitly linked to ONE authenticated owner_user_id.
Never exposes unrelated registered users.
"""
from __future__ import annotations

import logging
from typing import Any, Dict, List

from services.security.authorization import AuthorizationError, VerifiedSession

logger = logging.getLogger("services.auth.identity")


class IdentityService:
    """Validates and filters linked identities strictly for the current authenticated user."""

    def __init__(self, account_repo):
        self.repo = account_repo

    @staticmethod
    def normalize_provider(provider: str) -> str:
        p = str(provider or "").strip().lower()
        if "discord" in p:
            return "discord"
        if "google" in p:
            return "google"
        if "guest" in p:
            return "guest"
        return p or "google"

    @staticmethod
    def make_account_key(provider: str, email: str = "", provider_user_id: str = "") -> str:
        prov = IdentityService.normalize_provider(provider)
        ident = (email or "").strip().lower() or str(provider_user_id or "").strip()
        return f"{prov}:{ident}" if ident else ""

    def get_authorized_identities(self, session: VerifiedSession) -> List[Dict[str, Any]]:
        """Return ONLY accounts/identities owned by session.user_id."""
        if not session or not session.verified or not session.user_id:
            raise AuthorizationError("Authentication required")
        if session.is_guest:
            return [
                {
                    "id": session.user_id,
                    "ownerUserId": session.user_id,
                    "email": "",
                    "username": "Guest",
                    "fullName": "Guest Mode",
                    "provider": "guest",
                    "isActive": True,
                    "isGuest": True,
                }
            ]
        return self.repo.get_user_accounts_for_owner(session.user_id)

    def authorize_target_identity(
        self,
        session: VerifiedSession,
        target_account: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Verify that target_account belongs to the authenticated user's authorized
        linked identities before permitting an account/provider switch.
        """
        if not session or not session.verified or session.is_expired():
            raise AuthorizationError("Valid authenticated session required")
        if not target_account or not isinstance(target_account, dict):
            raise AuthorizationError("Invalid target identity payload")

        target_owner = str(
            target_account.get("ownerUserId")
            or target_account.get("owner_user_id")
            or target_account.get("id")
            or target_account.get("userId")
            or ""
        ).strip()

        if target_owner and target_owner != session.user_id:
            raise AuthorizationError(
                "Forbidden: cannot switch into another user's account or session"
            )

        authorized = self.get_authorized_identities(session)
        target_prov = self.normalize_provider(target_account.get("provider") or "")
        target_email = str(target_account.get("email") or "").strip().lower()
        target_key = self.make_account_key(target_prov, target_email, target_owner or session.user_id)

        for acc in authorized:
            acc_prov = self.normalize_provider(acc.get("provider") or "")
            acc_email = str(acc.get("email") or "").strip().lower()
            acc_owner = str(acc.get("ownerUserId") or acc.get("id") or "").strip()
            acc_key = self.make_account_key(acc_prov, acc_email, acc_owner)
            if acc_owner == session.user_id and (
                (target_key and acc_key == target_key)
                or (target_email and acc_email == target_email and acc_prov == target_prov)
                or (target_prov == acc_prov and acc_owner == session.user_id)
            ):
                return acc

        raise AuthorizationError("Target identity is not linked to the authenticated account")
