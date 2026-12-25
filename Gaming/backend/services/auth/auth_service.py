"""
Mission Control — Auth Service Facade
Coordinates session authentication, guest mode, logout, and safe linked-identity switching.
"""
from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from services.security.authorization import AuthorizationError, SecurityContext, VerifiedSession
from .identity_service import IdentityService
from .session_service import SessionService

logger = logging.getLogger("services.auth.service")


class AuthService:
    """Central backend authentication coordinator."""

    def __init__(
        self,
        session_service: SessionService,
        identity_service: IdentityService,
        account_repo,
        security_ctx: Optional[SecurityContext] = None,
    ):
        self.sessions = session_service
        self.identities = identity_service
        self.repo = account_repo
        self.security = security_ctx or session_service.security

    def authenticate_bridge_payload(self, payload: Optional[Dict[str, Any]]) -> VerifiedSession:
        """
        Derive or verify the active session from an incoming bridge command payload.
        Rejects forged userId overrides if an active verified session already exists
        for a different user unless a valid new token for that user is presented.
        """
        payload = payload or {}
        token = str(payload.get("token") or payload.get("authToken") or "").strip()
        session_id = str(payload.get("sessionId") or "").strip()

        if token:
            try:
                verified = self.sessions.validate_session(session_id=session_id or None, token=token)
                self.security.assert_payload_matches_session(verified, payload, allow_omitted=True)
                return verified
            except AuthorizationError:
                raise

        active = self.sessions.get_active_session()
        if active:
            self.security.assert_payload_matches_session(active, payload, allow_omitted=True)
            return active

        if session_id:
            verified = self.sessions.validate_session(session_id=session_id)
            self.security.assert_payload_matches_session(verified, payload, allow_omitted=True)
            return verified

        raise AuthorizationError("Authentication required: no verified session found")

    def sign_in_or_sync(
        self,
        user_id: str,
        email: str = "",
        provider: str = "google",
        username: str = "",
        first_name: str = "",
        last_name: str = "",
        full_name: str = "",
        image_url: str = "",
        external_accounts: Optional[list] = None,
        session_id: Optional[str] = None,
        token: str = "",
        is_guest: bool = False,
    ) -> Dict[str, Any]:
        """Register/sync an authenticated session and upsert the user's own profile & identity."""
        uid = str(user_id or "").strip()
        if not uid:
            raise AuthorizationError("Missing user identifier")

        # Validate incoming token if it looks like a local/Clerk JWT
        if token and (token.startswith("mc1.") or token.count(".") == 2):
            jwt_sess = self.security.verify_clerk_jwt(token)
            if jwt_sess and jwt_sess.user_id != uid:
                raise AuthorizationError("Token subject does not match user_id")
            hmac_sess = self.security.verify_local_session_token(token)
            if hmac_sess and hmac_sess.user_id != uid:
                raise AuthorizationError("Session token subject does not match user_id")

        if is_guest or uid == "guest-node":
            session, issued_token = self.sessions.create_guest_session()
            return {
                "session": session,
                "token": issued_token,
                "accounts": self.identities.get_authorized_identities(session),
            }

        session, issued_token = self.sessions.create_session(
            user_id=uid,
            email=email,
            provider=provider,
            session_id=session_id,
            token=token,
            is_guest=False,
        )

        # Upsert profile & linked identity scoped strictly to owner_user_id = uid
        account_record = {
            "id": uid,
            "ownerUserId": uid,
            "email": str(email or "").strip().lower(),
            "username": username or (email.split("@")[0] if email else "Operative"),
            "firstName": first_name,
            "lastName": last_name,
            "fullName": full_name or f"{first_name} {last_name}".strip(),
            "imageUrl": image_url,
            "provider": provider or "google",
            "sessionId": session.session_id,
            "externalAccounts": external_accounts or [],
        }
        self.repo.upsert_profile(
            user_id=uid,
            display_name=account_record["fullName"] or account_record["username"],
            email=account_record["email"],
            avatar_url=image_url,
        )
        self.repo.save_user_account_for_owner(uid, account_record, is_active=True)

        return {
            "session": session,
            "token": issued_token,
            "accounts": self.identities.get_authorized_identities(session),
        }

    def enter_guest_mode(self) -> Dict[str, Any]:
        session, issued_token = self.sessions.create_guest_session()
        return {
            "session": session,
            "token": issued_token,
            "accounts": self.identities.get_authorized_identities(session),
        }

    def switch_linked_identity(
        self,
        current_session: VerifiedSession,
        target_account: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Switch only between identities explicitly authorized for current_session.user_id.
        Preserves current_session untouched if validation or activation fails.
        """
        authorized_target = self.identities.authorize_target_identity(current_session, target_account)
        new_session, issued_token = self.sessions.create_session(
            user_id=current_session.user_id,
            email=authorized_target.get("email") or current_session.email,
            provider=authorized_target.get("provider") or current_session.provider,
            session_id=authorized_target.get("sessionId") or None,
            is_guest=current_session.is_guest,
            auth_method="linked_identity_switch",
        )
        self.repo.save_user_account_for_owner(current_session.user_id, authorized_target, is_active=True)
        return {
            "session": new_session,
            "token": issued_token,
            "active_account": authorized_target,
            "accounts": self.identities.get_authorized_identities(new_session),
        }

    def logout(self, session: Optional[VerifiedSession]) -> None:
        if session:
            self.sessions.logout_user(session.user_id)
        else:
            self.sessions.revoke_session()
