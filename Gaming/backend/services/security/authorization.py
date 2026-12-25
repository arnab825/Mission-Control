"""
Mission Control — Authorization & Token Verification
Derives authenticated identity from verified session/JWT state rather than trusting
client-supplied user_id parameters.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import time
from dataclasses import dataclass, field
from typing import Any, Dict, Optional

logger = logging.getLogger("services.security.authorization")


class AuthorizationError(PermissionError):
    """Raised when authentication, session validity, or ownership checks fail."""


@dataclass(frozen=True)
class VerifiedSession:
    """Immutable verified identity derived on the backend."""
    user_id: str
    email: str = ""
    provider: str = "guest"
    session_id: str = ""
    is_guest: bool = False
    verified: bool = False
    expires_at: float = 0.0
    auth_method: str = "none"
    linked_identities: tuple = field(default_factory=tuple)

    def is_expired(self, now: Optional[float] = None) -> bool:
        if self.expires_at <= 0:
            return False
        return (now if now is not None else time.time()) >= self.expires_at


class SecurityContext:
    """
    Verifies session tokens and enforces backend-side identity binding.
    Never logs raw tokens or secrets.
    """

    def __init__(self, signing_secret: Optional[str] = None):
        secret = signing_secret or os.environ.get("MC_SESSION_SECRET") or os.environ.get("CLERK_SECRET_KEY") or ""
        if not secret:
            # Deterministic local fallback secret derived from machine-specific env
            seed = f"{os.environ.get('COMPUTERNAME', 'mc-host')}:{os.environ.get('USERNAME', 'user')}:mission-control"
            secret = hashlib.sha256(seed.encode("utf-8")).hexdigest()
        self._signing_secret = secret.encode("utf-8")

    def sign_local_session_token(
        self,
        user_id: str,
        session_id: str,
        provider: str = "google",
        email: str = "",
        ttl_seconds: int = 86400,
    ) -> str:
        """Create an HMAC-SHA256 signed local session token with expiration."""
        if not user_id or not session_id:
            raise ValueError("user_id and session_id are required to issue a session token")
        exp = int(time.time()) + max(60, int(ttl_seconds))
        payload = {
            "sub": str(user_id),
            "sid": str(session_id),
            "prov": str(provider or "google"),
            "email": str(email or "").strip().lower(),
            "exp": exp,
        }
        body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        import base64
        b64_body = base64.urlsafe_b64encode(body).decode("ascii").rstrip("=")
        sig = hmac.new(self._signing_secret, b64_body.encode("ascii"), hashlib.sha256).hexdigest()
        return f"mc1.{b64_body}.{sig}"

    def verify_local_session_token(self, token: str) -> Optional[VerifiedSession]:
        """Verify an HMAC-SHA256 local session token (`mc1.<payload>.<sig>`)."""
        if not token or not isinstance(token, str) or not token.startswith("mc1."):
            return None
        parts = token.split(".")
        if len(parts) != 3:
            return None
        _, b64_body, provided_sig = parts
        expected_sig = hmac.new(self._signing_secret, b64_body.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(provided_sig, expected_sig):
            return None
        try:
            import base64
            padded = b64_body + "=" * (-len(b64_body) % 4)
            data = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        except Exception:
            return None

        sub = str(data.get("sub") or "").strip()
        sid = str(data.get("sid") or "").strip()
        exp = float(data.get("exp") or 0)
        if not sub or not sid:
            return None
        if exp > 0 and time.time() >= exp:
            raise AuthorizationError("Session token has expired")
        return VerifiedSession(
            user_id=sub,
            email=str(data.get("email") or "").strip().lower(),
            provider=str(data.get("prov") or "google"),
            session_id=sid,
            is_guest=(sub == "guest-node" or str(data.get("prov")) == "guest"),
            verified=True,
            expires_at=exp,
            auth_method="hmac_local",
        )

    def verify_clerk_jwt(self, token: str) -> Optional[VerifiedSession]:
        """
        Verify a Clerk JWT if CLERK_PEM_PUBLIC_KEY / CLERK_JWT_KEY is configured.
        Returns None if not a JWT or verification key is not configured.
        """
        if not token or not isinstance(token, str) or token.count(".") != 2 or token.startswith("mc1."):
            return None
        pem_key = os.environ.get("CLERK_PEM_PUBLIC_KEY") or os.environ.get("CLERK_JWT_KEY") or ""
        if not pem_key:
            return None
        try:
            import jwt  # PyJWT
            decoded = jwt.decode(
                token,
                pem_key,
                algorithms=["RS256"],
                options={"verify_aud": False},
            )
            sub = str(decoded.get("sub") or "").strip()
            if not sub:
                return None
            exp = float(decoded.get("exp") or 0)
            if exp > 0 and time.time() >= exp:
                raise AuthorizationError("Clerk session token has expired")
            return VerifiedSession(
                user_id=sub,
                email=str(decoded.get("email") or "").strip().lower(),
                provider="clerk_jwt",
                session_id=str(decoded.get("sid") or ""),
                is_guest=False,
                verified=True,
                expires_at=exp,
                auth_method="clerk_jwt",
            )
        except AuthorizationError:
            raise
        except Exception as exc:
            logger.warning("Clerk JWT verification failed: %s", type(exc).__name__)
            raise AuthorizationError("Invalid authentication token")

    @staticmethod
    def hash_token(token: str) -> str:
        """One-way hash for storing/comparing session tokens without keeping raw secrets."""
        if not token:
            return ""
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    @staticmethod
    def assert_payload_matches_session(
        session: VerifiedSession,
        payload: Optional[Dict[str, Any]],
        allow_omitted: bool = True,
    ) -> str:
        """
        Ensure any userId/owner_user_id in a request payload matches the verified session.
        Never trusts a client-supplied userId to override the authenticated user.
        """
        if not session or not session.verified or not session.user_id:
            raise AuthorizationError("Authentication required")
        if session.is_expired():
            raise AuthorizationError("Session has expired")

        if payload:
            for key in ("userId", "user_id", "owner_user_id"):
                supplied = payload.get(key)
                if supplied is not None and str(supplied).strip() != "":
                    if str(supplied).strip() != session.user_id:
                        raise AuthorizationError(
                            "Forbidden: request user identifier does not match authenticated session"
                        )
        if not allow_omitted and not (payload and (payload.get("userId") or payload.get("user_id"))):
            raise AuthorizationError("Missing authenticated user identifier")
        return session.user_id
