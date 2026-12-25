"""
Mission Control — Session Lifecycle Service
Tracks verified active sessions, expiration, guest sessions, and logout revocation.
Never stores plaintext passwords or logs raw session tokens.
"""
from __future__ import annotations

import logging
import secrets
import threading
import time
from typing import Dict, Optional

from services.security.authorization import (
    AuthorizationError,
    SecurityContext,
    VerifiedSession,
)

logger = logging.getLogger("services.auth.session")


class SessionService:
    """Manages active backend sessions with expiration and revocation."""

    DEFAULT_TTL_SECONDS = 86400  # 24 hours

    def __init__(self, security_ctx: Optional[SecurityContext] = None, memory_db=None):
        self.security = security_ctx or SecurityContext()
        self.memory_db = memory_db
        self._lock = threading.RLock()
        self._sessions: Dict[str, VerifiedSession] = {}
        self._active_session_id: Optional[str] = None
        self._ensure_session_table()

    def _ensure_session_table(self) -> None:
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return
        try:
            with conn:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS auth_sessions (
                        session_id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        email TEXT DEFAULT '',
                        provider TEXT DEFAULT 'google',
                        token_hash TEXT DEFAULT '',
                        is_guest INTEGER DEFAULT 0,
                        expires_at REAL DEFAULT 0,
                        revoked INTEGER DEFAULT 0,
                        created_at REAL DEFAULT 0,
                        updated_at REAL DEFAULT 0
                    );
                    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
                    """
                )
        except Exception as exc:
            logger.debug("auth_sessions table init note: %s", exc)

    def create_session(
        self,
        user_id: str,
        email: str = "",
        provider: str = "google",
        session_id: Optional[str] = None,
        token: str = "",
        ttl_seconds: int = DEFAULT_TTL_SECONDS,
        is_guest: bool = False,
        auth_method: str = "clerk_bridge",
    ) -> tuple[VerifiedSession, str]:
        """Create and activate a verified session for user_id."""
        uid = str(user_id or "").strip()
        if not uid:
            raise AuthorizationError("Cannot create session without a valid user_id")

        sid = str(session_id or f"sess_{secrets.token_urlsafe(16)}").strip()
        now = time.time()
        exp = now + max(60, int(ttl_seconds))
        issued_token = token or self.security.sign_local_session_token(
            user_id=uid,
            session_id=sid,
            provider=provider,
            email=email,
            ttl_seconds=ttl_seconds,
        )
        session = VerifiedSession(
            user_id=uid,
            email=str(email or "").strip().lower(),
            provider=str(provider or "google"),
            session_id=sid,
            is_guest=bool(is_guest),
            verified=True,
            expires_at=exp,
            auth_method=auth_method,
        )
        with self._lock:
            self._sessions[sid] = session
            self._active_session_id = sid
            self._persist_session(session, issued_token, now)
        return session, issued_token

    def create_guest_session(self) -> tuple[VerifiedSession, str]:
        """Create an isolated local guest session."""
        return self.create_session(
            user_id="guest-node",
            email="",
            provider="guest",
            is_guest=True,
            ttl_seconds=43200,
            auth_method="guest",
        )

    def _persist_session(self, session: VerifiedSession, raw_token: str, now: float) -> None:
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return
        try:
            token_hash = self.security.hash_token(raw_token)
            with conn:
                conn.execute(
                    """
                    INSERT INTO auth_sessions (
                        session_id, user_id, email, provider, token_hash,
                        is_guest, expires_at, revoked, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
                    ON CONFLICT(session_id) DO UPDATE SET
                        user_id = excluded.user_id,
                        email = excluded.email,
                        provider = excluded.provider,
                        token_hash = excluded.token_hash,
                        is_guest = excluded.is_guest,
                        expires_at = excluded.expires_at,
                        revoked = 0,
                        updated_at = excluded.updated_at
                    """,
                    (
                        session.session_id,
                        session.user_id,
                        session.email,
                        session.provider,
                        token_hash,
                        1 if session.is_guest else 0,
                        session.expires_at,
                        now,
                        now,
                    ),
                )
        except Exception as exc:
            logger.debug("Session persist note: %s", exc)

    def get_active_session(self) -> Optional[VerifiedSession]:
        """Return the currently active non-expired session, or None."""
        with self._lock:
            if not self._active_session_id:
                return None
            sess = self._sessions.get(self._active_session_id)
            if not sess:
                return None
            if sess.is_expired():
                self.revoke_session(sess.session_id)
                return None
            return sess

    def validate_session(
        self,
        session_id: Optional[str] = None,
        token: Optional[str] = None,
        now: Optional[float] = None,
    ) -> VerifiedSession:
        """
        Validate a session by token or session_id.
        Raises AuthorizationError when missing, revoked, or expired.
        """
        check_time = now if now is not None else time.time()

        # 1. Verify Clerk JWT or local HMAC token if provided
        if token:
            clerk_sess = self.security.verify_clerk_jwt(token)
            if clerk_sess:
                if clerk_sess.is_expired(check_time):
                    raise AuthorizationError("Session has expired")
                return clerk_sess
            hmac_sess = self.security.verify_local_session_token(token)
            if hmac_sess:
                if hmac_sess.is_expired(check_time):
                    raise AuthorizationError("Session has expired")
                with self._lock:
                    existing = self._sessions.get(hmac_sess.session_id)
                    if existing is None:
                        # Check SQLite for revocation
                        if self._is_revoked_in_db(hmac_sess.session_id):
                            raise AuthorizationError("Session has been logged out")
                    elif existing.is_expired(check_time):
                        self.revoke_session(existing.session_id)
                        raise AuthorizationError("Session has expired")
                return hmac_sess

        # 2. Validate by active session_id
        with self._lock:
            target_sid = session_id or self._active_session_id
            if not target_sid:
                raise AuthorizationError("No active authenticated session")
            sess = self._sessions.get(target_sid)
            if not sess:
                sess = self._load_session_from_db(target_sid)
            if not sess or not sess.verified:
                raise AuthorizationError("Invalid or revoked session")
            if sess.is_expired(check_time):
                self.revoke_session(target_sid)
                raise AuthorizationError("Session has expired")
            return sess

    def _is_revoked_in_db(self, session_id: str) -> bool:
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return False
        try:
            row = conn.execute(
                "SELECT revoked FROM auth_sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            return bool(row and row[0])
        except Exception:
            return False

    def _load_session_from_db(self, session_id: str) -> Optional[VerifiedSession]:
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return None
        try:
            row = conn.execute(
                """
                SELECT session_id, user_id, email, provider, is_guest, expires_at, revoked
                FROM auth_sessions WHERE session_id = ?
                """,
                (session_id,),
            ).fetchone()
            if not row or row[6]:
                return None
            return VerifiedSession(
                user_id=row[1],
                email=row[2] or "",
                provider=row[3] or "google",
                session_id=row[0],
                is_guest=bool(row[4]),
                verified=True,
                expires_at=float(row[5] or 0),
                auth_method="sqlite_session",
            )
        except Exception:
            return None

    def revoke_session(self, session_id: Optional[str] = None) -> None:
        """Revoke a specific session or the active session (logout)."""
        with self._lock:
            sid = session_id or self._active_session_id
            if not sid:
                return
            self._sessions.pop(sid, None)
            if self._active_session_id == sid:
                self._active_session_id = None
            conn = getattr(self.memory_db, "_conn", None)
            if conn:
                try:
                    with conn:
                        conn.execute(
                            "UPDATE auth_sessions SET revoked = 1, updated_at = ? WHERE session_id = ?",
                            (time.time(), sid),
                        )
                except Exception:
                    pass

    def logout_user(self, user_id: str) -> None:
        """Revoke all sessions belonging to user_id."""
        uid = str(user_id or "").strip()
        if not uid:
            return
        with self._lock:
            to_remove = [sid for sid, s in self._sessions.items() if s.user_id == uid]
            for sid in to_remove:
                self._sessions.pop(sid, None)
                if self._active_session_id == sid:
                    self._active_session_id = None
            conn = getattr(self.memory_db, "_conn", None)
            if conn:
                try:
                    with conn:
                        conn.execute(
                            "UPDATE auth_sessions SET revoked = 1, updated_at = ? WHERE user_id = ?",
                            (time.time(), uid),
                        )
                except Exception:
                    pass
