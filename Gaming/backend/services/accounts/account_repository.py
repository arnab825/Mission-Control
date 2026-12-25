"""
Mission Control — User-Scoped Account Repository
Persists profiles, linked identities, preferences, and user library entries strictly
scoped by `owner_user_id`. Never returns or mutates another user's records.
"""
from __future__ import annotations

import json
import logging
import time
from typing import Any, Dict, List, Optional

logger = logging.getLogger("services.accounts.repository")


class AccountRepository:
    """Repository backed by local SQLite (`GameMemory`) and Supabase (`SupabaseDB`)."""

    def __init__(self, memory_db=None, supabase_db=None):
        self.memory_db = memory_db
        self.supabase_db = supabase_db
        self._ensure_local_tables()

    def _ensure_local_tables(self) -> None:
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return
        try:
            with conn:
                # Ensure user_accounts has owner_user_id and verification_status columns
                cols = {
                    row[1]
                    for row in conn.execute("PRAGMA table_info(user_accounts)").fetchall()
                }
                if "owner_user_id" not in cols:
                    conn.execute("ALTER TABLE user_accounts ADD COLUMN owner_user_id TEXT DEFAULT ''")
                if "verification_status" not in cols:
                    conn.execute(
                        "ALTER TABLE user_accounts ADD COLUMN verification_status TEXT DEFAULT 'verified'"
                    )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_sqlite_user_accounts_owner ON user_accounts(owner_user_id)"
                )

                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS profiles (
                        id TEXT PRIMARY KEY,
                        display_name TEXT DEFAULT '',
                        email TEXT DEFAULT '',
                        avatar_url TEXT DEFAULT '',
                        created_at REAL DEFAULT 0,
                        updated_at REAL DEFAULT 0
                    );
                    CREATE TABLE IF NOT EXISTS user_preferences (
                        user_id TEXT PRIMARY KEY,
                        preferences_json TEXT DEFAULT '{}',
                        theme TEXT DEFAULT 'dark',
                        updated_at REAL DEFAULT 0
                    );
                    CREATE TABLE IF NOT EXISTS user_memory_preferences (
                        user_id TEXT PRIMARY KEY,
                        settings_json TEXT DEFAULT '{}',
                        updated_at REAL DEFAULT 0
                    );
                    """
                )
        except Exception as exc:
            logger.debug("Local account tables init note: %s", exc)

    @staticmethod
    def _normalize_provider(provider: str) -> str:
        p = str(provider or "").lower()
        if "discord" in p:
            return "discord"
        if "guest" in p:
            return "guest"
        return "google"

    @staticmethod
    def _make_scoped_key(owner_user_id: str, provider: str, email: str = "") -> str:
        prov = AccountRepository._normalize_provider(provider)
        ident = (email or "").strip().lower() or owner_user_id
        return f"{owner_user_id}:{prov}:{ident}"

    def upsert_profile(
        self,
        user_id: str,
        display_name: str = "",
        email: str = "",
        avatar_url: str = "",
    ) -> Dict[str, Any]:
        uid = str(user_id or "").strip()
        if not uid:
            raise ValueError("user_id is required")
        now = time.time()
        conn = getattr(self.memory_db, "_conn", None)
        if conn:
            with conn:
                conn.execute(
                    """
                    INSERT INTO profiles (id, display_name, email, avatar_url, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        display_name = CASE WHEN excluded.display_name != '' THEN excluded.display_name ELSE profiles.display_name END,
                        email = CASE WHEN excluded.email != '' THEN excluded.email ELSE profiles.email END,
                        avatar_url = CASE WHEN excluded.avatar_url != '' THEN excluded.avatar_url ELSE profiles.avatar_url END,
                        updated_at = excluded.updated_at
                    """,
                    (uid, display_name, email.strip().lower(), avatar_url, now, now),
                )
        if self.supabase_db and getattr(self.supabase_db, "available", False):
            try:
                if self.supabase_db._reconnect_if_needed():
                    with self.supabase_db._conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO profiles (id, display_name, email, avatar_url, created_at, updated_at)
                            VALUES (%s, %s, %s, %s, NOW(), NOW())
                            ON CONFLICT (id) DO UPDATE SET
                                display_name = COALESCE(NULLIF(EXCLUDED.display_name, ''), profiles.display_name),
                                email = COALESCE(NULLIF(EXCLUDED.email, ''), profiles.email),
                                avatar_url = COALESCE(NULLIF(EXCLUDED.avatar_url, ''), profiles.avatar_url),
                                updated_at = NOW()
                            """,
                            (uid, display_name, email.strip().lower(), avatar_url),
                        )
                    self.supabase_db._conn.commit()
            except Exception as exc:
                try:
                    self.supabase_db._conn.rollback()
                except Exception:
                    pass
                logger.debug("Supabase profile upsert note: %s", exc)
        return self.get_profile(uid) or {
            "id": uid,
            "displayName": display_name,
            "email": email.strip().lower(),
            "avatarUrl": avatar_url,
        }

    def get_profile(self, user_id: str) -> Optional[Dict[str, Any]]:
        uid = str(user_id or "").strip()
        if not uid:
            return None
        conn = getattr(self.memory_db, "_conn", None)
        if conn:
            row = conn.execute(
                "SELECT id, display_name, email, avatar_url, created_at, updated_at FROM profiles WHERE id = ?",
                (uid,),
            ).fetchone()
            if row:
                return {
                    "id": row[0],
                    "displayName": row[1] or "",
                    "email": row[2] or "",
                    "avatarUrl": row[3] or "",
                    "createdAt": row[4],
                    "updatedAt": row[5],
                }
        return None

    def save_user_account_for_owner(
        self,
        owner_user_id: str,
        account: Dict[str, Any],
        is_active: bool = False,
    ) -> None:
        uid = str(owner_user_id or "").strip()
        if not uid or not account:
            return
        prov_clean = self._normalize_provider(account.get("provider") or "")
        email = str(account.get("email") or "").strip().lower()
        key = self._make_scoped_key(uid, prov_clean, email)
        ext_json = json.dumps(account.get("externalAccounts") or [])
        now = time.time()

        conn = getattr(self.memory_db, "_conn", None)
        if conn:
            with conn:
                if is_active:
                    # Scope active flag reset strictly to THIS owner_user_id!
                    conn.execute(
                        "UPDATE user_accounts SET is_active = 0 WHERE owner_user_id = ?",
                        (uid,),
                    )
                conn.execute(
                    """
                    INSERT INTO user_accounts (
                        account_key, owner_user_id, user_id, email, username, first_name,
                        last_name, full_name, image_url, provider, is_active,
                        session_id, token, external_accounts_json, verification_status, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 'verified', ?)
                    ON CONFLICT(account_key) DO UPDATE SET
                        owner_user_id = excluded.owner_user_id,
                        user_id = excluded.user_id,
                        email = CASE WHEN excluded.email != '' THEN excluded.email ELSE user_accounts.email END,
                        username = CASE WHEN excluded.username != '' THEN excluded.username ELSE user_accounts.username END,
                        first_name = CASE WHEN excluded.first_name != '' THEN excluded.first_name ELSE user_accounts.first_name END,
                        last_name = CASE WHEN excluded.last_name != '' THEN excluded.last_name ELSE user_accounts.last_name END,
                        full_name = CASE WHEN excluded.full_name != '' THEN excluded.full_name ELSE user_accounts.full_name END,
                        image_url = CASE WHEN excluded.image_url != '' THEN excluded.image_url ELSE user_accounts.image_url END,
                        provider = excluded.provider,
                        is_active = CASE WHEN ? = 1 THEN 1 ELSE user_accounts.is_active END,
                        session_id = CASE WHEN excluded.session_id != '' THEN excluded.session_id ELSE user_accounts.session_id END,
                        external_accounts_json = CASE WHEN excluded.external_accounts_json != '[]' THEN excluded.external_accounts_json ELSE user_accounts.external_accounts_json END,
                        verification_status = 'verified',
                        updated_at = excluded.updated_at
                    """,
                    (
                        key,
                        uid,
                        uid,
                        email,
                        account.get("username") or "",
                        account.get("firstName") or "",
                        account.get("lastName") or "",
                        account.get("fullName") or "",
                        account.get("imageUrl") or "",
                        account.get("provider") or prov_clean,
                        1 if is_active else 0,
                        account.get("sessionId") or "",
                        ext_json,
                        now,
                        1 if is_active else 0,
                    ),
                )

    def get_user_accounts_for_owner(self, owner_user_id: str) -> List[Dict[str, Any]]:
        """Fetch ONLY verified linked identities owned by owner_user_id (never global)."""
        uid = str(owner_user_id or "").strip()
        if not uid:
            return []
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return []
        rows = conn.execute(
            """
            SELECT account_key, owner_user_id, user_id, email, username, first_name,
                   last_name, full_name, image_url, provider, is_active, session_id,
                   external_accounts_json, updated_at
            FROM user_accounts
            WHERE owner_user_id = ? AND COALESCE(verification_status, 'verified') = 'verified'
            ORDER BY updated_at DESC
            """,
            (uid,),
        ).fetchall()
        accounts: List[Dict[str, Any]] = []
        for r in rows:
            ext_list = []
            try:
                if r[12]:
                    ext_list = json.loads(r[12])
            except Exception:
                pass
            accounts.append(
                {
                    "accountKey": r[0],
                    "ownerUserId": r[1],
                    "id": r[2],
                    "email": r[3] or "",
                    "username": r[4] or "",
                    "firstName": r[5] or "",
                    "lastName": r[6] or "",
                    "fullName": r[7] or "",
                    "imageUrl": r[8] or "",
                    "provider": r[9] or "",
                    "isActive": bool(r[10]),
                    "sessionId": r[11] or "",
                    "externalAccounts": ext_list,
                    "updatedAt": r[13],
                }
            )
        return accounts

    def remove_user_account_for_owner(self, owner_user_id: str, account_key_or_id: str) -> int:
        """Delete only if owned by owner_user_id."""
        uid = str(owner_user_id or "").strip()
        target = str(account_key_or_id or "").strip()
        if not uid or not target:
            return 0
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return 0
        with conn:
            cur = conn.execute(
                """
                DELETE FROM user_accounts
                WHERE owner_user_id = ?
                  AND (account_key = ? OR email = ? OR provider = ?)
                """,
                (uid, target, target.lower(), target),
            )
            return cur.rowcount

    def get_preferences(self, owner_user_id: str) -> Dict[str, Any]:
        uid = str(owner_user_id or "").strip()
        if not uid:
            return {}
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return {}
        row = conn.execute(
            "SELECT preferences_json, theme, updated_at FROM user_preferences WHERE user_id = ?",
            (uid,),
        ).fetchone()
        if not row:
            return {"userId": uid, "preferences": {}, "theme": "dark"}
        try:
            prefs = json.loads(row[0] or "{}")
        except Exception:
            prefs = {}
        return {"userId": uid, "preferences": prefs, "theme": row[1] or "dark", "updatedAt": row[2]}

    def update_preferences(
        self,
        owner_user_id: str,
        preferences: Dict[str, Any],
        theme: Optional[str] = None,
    ) -> Dict[str, Any]:
        uid = str(owner_user_id or "").strip()
        if not uid:
            raise ValueError("owner_user_id is required")
        now = time.time()
        existing = self.get_preferences(uid)
        merged = dict(existing.get("preferences") or {})
        merged.update(preferences or {})
        chosen_theme = str(theme or existing.get("theme") or "dark")
        conn = getattr(self.memory_db, "_conn", None)
        if conn:
            with conn:
                conn.execute(
                    """
                    INSERT INTO user_preferences (user_id, preferences_json, theme, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        preferences_json = excluded.preferences_json,
                        theme = excluded.theme,
                        updated_at = excluded.updated_at
                    """,
                    (uid, json.dumps(merged), chosen_theme, now),
                )
        return {"userId": uid, "preferences": merged, "theme": chosen_theme, "updatedAt": now}

    def get_memory_preferences(self, owner_user_id: str) -> Dict[str, Any]:
        uid = str(owner_user_id or "").strip()
        if not uid:
            return {}
        conn = getattr(self.memory_db, "_conn", None)
        if not conn:
            return {}
        row = conn.execute(
            "SELECT settings_json, updated_at FROM user_memory_preferences WHERE user_id = ?",
            (uid,),
        ).fetchone()
        if not row:
            return {"userId": uid, "settings": {}}
        try:
            settings = json.loads(row[0] or "{}")
        except Exception:
            settings = {}
        return {"userId": uid, "settings": settings, "updatedAt": row[1]}

    def update_memory_preferences(self, owner_user_id: str, settings: Dict[str, Any]) -> Dict[str, Any]:
        uid = str(owner_user_id or "").strip()
        if not uid:
            raise ValueError("owner_user_id is required")
        now = time.time()
        conn = getattr(self.memory_db, "_conn", None)
        if conn:
            with conn:
                conn.execute(
                    """
                    INSERT INTO user_memory_preferences (user_id, settings_json, updated_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        settings_json = excluded.settings_json,
                        updated_at = excluded.updated_at
                    """,
                    (uid, json.dumps(settings or {}), now),
                )
        return {"userId": uid, "settings": dict(settings or {}), "updatedAt": now}
