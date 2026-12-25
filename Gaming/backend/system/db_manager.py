"""
Supabase / PostgreSQL Database Manager
Persists and retrieves scanned game library entries, scoped per Clerk user_id.
Connection is configured via DATABASE_URL in the backend .env file.
"""
import json
import logging
import os
from pathlib import Path
from typing import List, Dict, Any, Optional

logger = logging.getLogger(__name__)

# Attempt to import psycopg2 (installed as psycopg2-binary)
try:
    import psycopg2
    import psycopg2.extras
    _PSYCOPG2_AVAILABLE = True
except ImportError:
    _PSYCOPG2_AVAILABLE = False
    logger.warning(
        "psycopg2 not available. Install psycopg2-binary to enable Supabase/PostgreSQL support. "
        "Game library will fall back to local JSON cache."
    )


import re
import urllib.parse

def _sanitize_db_url(raw_url: str) -> str:
    """Sanitize and normalize a PostgreSQL connection URL for psycopg2.
    
    Handles percent-encoded characters in username/password (e.g. %40 = @),
    ensures sslmode=require is set, and converts postgres:// -> postgresql://.
    """
    if not raw_url:
        return ""
    url = raw_url.strip().strip('"').strip("'").strip()
    url = re.sub(r'[\r\n\t"\']', '', url)
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    try:
        parsed = urllib.parse.urlparse(url)

        # Decode percent-encoded username and password so psycopg2 receives
        # the literal characters (e.g. missioncontrol%404526 -> missioncontrol@4526)
        username = urllib.parse.unquote(parsed.username or "")
        password = urllib.parse.unquote(parsed.password or "")

        # Re-encode only the special chars that urlunparse needs in netloc
        # but keep @ and : safe inside credentials by quoting them properly
        netloc = f"{urllib.parse.quote(username, safe='')}:{urllib.parse.quote(password, safe='')}@{parsed.hostname}"
        if parsed.port:
            netloc += f":{parsed.port}"

        # Handle query params — ensure sslmode is set
        params = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
        clean_params = {}
        for k, vals in params.items():
            clean_k = k.strip().strip('"').strip("'")
            clean_params[clean_k] = [v.strip().strip('"').strip("'") for v in vals]
        valid_sslmodes = {"require", "verify-full", "verify-ca", "prefer", "allow", "disable"}
        if "sslmode" not in clean_params or not clean_params["sslmode"] or clean_params["sslmode"][0] not in valid_sslmodes:
            clean_params["sslmode"] = ["require"]
        new_query = urllib.parse.urlencode(clean_params, doseq=True)

        return urllib.parse.urlunparse(parsed._replace(netloc=netloc, query=new_query))
    except Exception:
        if "sslmode" not in url:
            sep = "&" if "?" in url else "?"
            url = f"{url}{sep}sslmode=require"
        return url


class SupabaseDB:
    """
    Supabase (PostgreSQL) manager for the primary backend.
    """

    def __init__(self, database_url: Optional[str] = None):
        self._conn = None
        self.available = False

        if not _PSYCOPG2_AVAILABLE:
            return

        raw_url = database_url or os.getenv("DATABASE_URL", "")
        if not raw_url:
            logger.warning(
                "DATABASE_URL not set. Supabase integration is disabled. "
                "Add DATABASE_URL to backend/.env to enable cloud persistence."
            )
            return

        url = _sanitize_db_url(raw_url)

        import threading
        def _connect():
            try:
                self._conn = psycopg2.connect(url, connect_timeout=3)
                self._conn.autocommit = False
                self._ensure_schema()
                self.available = True
                logger.info("Supabase / PostgreSQL connection established in background.")
            except Exception as exc:
                logger.error("Failed to connect to Supabase PostgreSQL in background: %s", exc)
                self._conn = None
        
        threading.Thread(target=_connect, name="SupabaseConnectionThread", daemon=True).start()

    # ──────────────────────────────────────────────────────────────────────────
    # Internal helpers
    # ──────────────────────────────────────────────────────────────────────────

    def _load_query(self, query_name: str) -> str:
        """Load SQL query text from backend/queries/<query_name>.sql."""
        try:
            queries_dir = Path(__file__).parent.parent / "queries"
            file_path = queries_dir / f"{query_name}.sql"
            with open(file_path, "r", encoding="utf-8") as f:
                return f.read().strip()
        except Exception as exc:
            logger.error("Failed to load SQL query %s: %s", query_name, exc)
            raise

    def _ensure_schema(self):
        """Create the games and user_accounts tables in Supabase if they do not already exist."""
        try:
            query = self._load_query("create_games_table")
            with self._conn.cursor() as cur:
                cur.execute(query)
                cur.execute("""
                    CREATE TABLE IF NOT EXISTS user_accounts (
                        account_key VARCHAR(255) PRIMARY KEY,
                        owner_user_id VARCHAR(255) DEFAULT '',
                        user_id VARCHAR(255),
                        email VARCHAR(255),
                        username VARCHAR(255),
                        first_name VARCHAR(255),
                        last_name VARCHAR(255),
                        full_name VARCHAR(255),
                        image_url TEXT,
                        provider VARCHAR(100),
                        is_active BOOLEAN DEFAULT FALSE,
                        session_id VARCHAR(255),
                        token TEXT,
                        external_accounts_json TEXT,
                        verification_status VARCHAR(32) DEFAULT 'verified',
                        updated_at TIMESTAMPTZ DEFAULT NOW()
                    );
                    CREATE INDEX IF NOT EXISTS idx_supabase_user_accounts_email ON user_accounts(email);
                    CREATE INDEX IF NOT EXISTS idx_supabase_user_accounts_owner ON user_accounts(owner_user_id);
                    CREATE INDEX IF NOT EXISTS idx_supabase_user_accounts_active ON user_accounts(is_active);
                """)
                try:
                    rls_sql = self._load_query("supabase_rls_migration")
                    cur.execute(rls_sql)
                except Exception as rls_exc:
                    logger.debug("Supabase RLS migration note: %s", rls_exc)
            self._conn.commit()
        except Exception as exc:
            self._conn.rollback()
            logger.error("Failed to create schema: %s", exc)
            raise

    def _reconnect_if_needed(self) -> bool:
        """Attempt to reconnect if the connection was dropped."""
        if self._conn is None:
            return False
        
        # 1. Liveness Probe
        is_alive = False
        try:
            if not self._conn.closed:
                with self._conn.cursor() as cur:
                    cur.execute("SELECT 1")
                is_alive = True
        except (psycopg2.OperationalError, psycopg2.InterfaceError):
            pass # Socket is dead
        except Exception:
            pass
            
        if is_alive:
            return True

        # 2. Reconnect
        try:
            url = os.getenv("DATABASE_URL", "")
            if not url:
                return False
            self._conn = psycopg2.connect(url, connect_timeout=10)
            self._conn.autocommit = False
            self._ensure_schema()
            logger.info("Reconnected to Supabase PostgreSQL.")
            return True
        except Exception as exc:
            logger.error("Reconnect to Supabase failed: %s", exc)
            return False

    @staticmethod
    def _serialize(value: Any) -> Optional[str]:
        """JSON-encode a list/dict value for storage; pass through strings."""
        if value is None:
            return None
        if isinstance(value, (list, dict)):
            return json.dumps(value)
        return str(value)

    @staticmethod
    def _deserialize_list(value: Optional[str]) -> List:
        """Decode a JSON string back to a Python list."""
        if not value:
            return []
        try:
            result = json.loads(value)
            return result if isinstance(result, list) else []
        except Exception:
            return []

    # ──────────────────────────────────────────────────────────────────────────
    # Public API
    # ──────────────────────────────────────────────────────────────────────────

    def save_games(self, games: List[Dict[str, Any]], user_id: str) -> bool:
        """
        Upsert a list of game dicts for the given user_id.
        Updates existing games and deletes games no longer in the list.
        Returns True on success, False on failure.
        """
        if not self.available or not self._reconnect_if_needed():
            return False

        try:
            upsert_query = self._load_query("save_games_upsert")

            with self._conn.cursor() as cur:
                if games:
                    records = []
                    valid_ids = []
                    for g in games:
                        game_id = g.get("id", "")
                        valid_ids.append(game_id)
                        
                        # Resolve fallback source
                        source = g.get("source")
                        if not source or str(source).strip() == "" or str(source).lower() == "none":
                            source = g.get("platform", "Local").lower()
                            
                        # Resolve fallback banner
                        banner = g.get("local_banner") or g.get("banner_url") or g.get("banner") or g.get("icon")
                        if not banner or str(banner).strip() == "" or str(banner).lower() == "none":
                            # Use high-definition CDN cover or fallback
                            banner = g.get("icon") or f"https://cdn.akamai.steamstatic.com/steam/apps/{game_id}/header.jpg" if str(game_id).isdigit() else "https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1200&q=80"

                        # Resolve fallback features (never leave empty [] for launchers or games)
                        features = g.get("features") or []
                        item_type = str(g.get("type", "GAME")).upper()
                        if not features:
                            if item_type == "LAUNCHER" or "launcher" in str(g.get("name", "")).lower():
                                features = ["CLOUD_SYNC", "STORE", "OVERLAY", "AUTO_UPDATE"]
                            else:
                                features = ["DIRECTX", "CONTROLLER", "64_BIT"]

                        records.append((
                            game_id,
                            user_id,
                            g.get("name", ""),
                            g.get("platform", "PC"),
                            g.get("install_path", ""),
                            g.get("exe_path", ""),
                            g.get("icon") or banner,
                            self._serialize(features),
                            item_type,
                            g.get("genre", "Action"),
                            self._serialize(g.get("tags", ["PC", "Gaming"])),
                            source,
                            banner,
                        ))

                    psycopg2.extras.execute_values(
                        cur,
                        upsert_query,
                        records,
                    )
                    
                    cur.execute(
                        "DELETE FROM games WHERE user_id = %s AND id != ALL(%s::varchar[])",
                        (user_id, valid_ids)
                    )
                else:
                    delete_query = self._load_query("save_games_delete")
                    cur.execute(delete_query, (user_id,))

            self._conn.commit()
            logger.info(
                "Saved %d games to Supabase for user %s", len(games), user_id
            )
            return True

        except Exception as exc:
            try:
                self._conn.rollback()
            except Exception:
                pass
            logger.error("Failed to save games to Supabase: %s", exc)
            return False

    def load_games(self, user_id: str) -> List[Dict[str, Any]]:
        """
        Return all game dicts stored for the given user_id.
        Returns an empty list on error or if no games are stored.
        """
        if not self.available or not self._reconnect_if_needed():
            return []

        try:
            load_query = self._load_query("load_games")
            with self._conn.cursor(cursor_factory=psycopg2.extras.DictCursor) as cur:
                cur.execute(
                    load_query,
                    (user_id,),
                )
                rows = cur.fetchall()

            games = []
            for row in rows:
                games.append({
                    "id":           row["id"],
                    "name":         row["name"],
                    "platform":     row["platform"],
                    "install_path": row["install_path"],
                    "exe_path":     row["exe_path"],
                    "icon":         row["icon"],
                    "features":     self._deserialize_list(row["features"]),
                    "type":         row["type"],
                    "genre":        row["genre"],
                    "tags":         self._deserialize_list(row["tags"]),
                    "source":       row["source"],
                    "local_banner": row["local_banner"],
                })

            logger.info(
                "Loaded %d games from Supabase for user %s", len(games), user_id
            )
            return games

        except Exception as exc:
            logger.error("Failed to load games from Supabase: %s", exc)
            return []

    def delete_games(self, user_id: str) -> bool:
        """Delete all stored games for a given user."""
        if not self.available or not self._reconnect_if_needed():
            return False

        try:
            delete_query = self._load_query("delete_games")
            with self._conn.cursor() as cur:
                cur.execute(delete_query, (user_id,))
            self._conn.commit()
            return True
        except Exception as exc:
            try:
                self._conn.rollback()
            except Exception:
                pass
            logger.error("Failed to delete games from Supabase: %s", exc)
            return False

    def save_user_account(self, account: dict, is_active: bool = False) -> bool:
        """Upsert a user-owned linked account into Supabase cloud PostgreSQL."""
        if not self.available or not self._reconnect_if_needed():
            return False
        try:
            prov = (account.get("provider") or "").lower()
            prov_clean = "discord" if "discord" in prov else ("guest" if "guest" in prov else "google")
            email = (account.get("email") or "").strip().lower()
            uid = str(account.get("ownerUserId") or account.get("id") or account.get("userId") or "").strip()
            if not uid:
                return False
            key = f"{uid}:{prov_clean}:{email or uid}"

            ext_json = json.dumps(account.get("externalAccounts") or [])
            with self._conn.cursor() as cur:
                if is_active:
                    cur.execute("UPDATE user_accounts SET is_active = FALSE WHERE owner_user_id = %s", (uid,))
                cur.execute(
                    """
                    INSERT INTO user_accounts (
                        account_key, owner_user_id, user_id, email, username, first_name,
                        last_name, full_name, image_url, provider, is_active,
                        session_id, token, external_accounts_json, verification_status, updated_at
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, '', %s, 'verified', NOW())
                    ON CONFLICT (account_key) DO UPDATE SET
                        owner_user_id = EXCLUDED.owner_user_id,
                        user_id = EXCLUDED.user_id,
                        email = EXCLUDED.email,
                        username = EXCLUDED.username,
                        first_name = EXCLUDED.first_name,
                        last_name = EXCLUDED.last_name,
                        full_name = EXCLUDED.full_name,
                        image_url = EXCLUDED.image_url,
                        provider = EXCLUDED.provider,
                        is_active = CASE WHEN %s THEN TRUE ELSE user_accounts.is_active END,
                        session_id = EXCLUDED.session_id,
                        token = '',
                        external_accounts_json = EXCLUDED.external_accounts_json,
                        verification_status = 'verified',
                        updated_at = NOW()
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
                        bool(is_active),
                        account.get("sessionId") or "",
                        ext_json,
                        bool(is_active),
                    )
                )
            self._conn.commit()
            logger.info("Saved user account to Supabase for owner %s (active: %s)", uid, is_active)
            return True
        except Exception as exc:
            try:
                self._conn.rollback()
            except Exception:
                pass
            logger.error("Failed to save user account to Supabase: %s", exc)
            return False

    def load_user_accounts(self, owner_user_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """Load ONLY accounts owned by owner_user_id. Never returns global accounts."""
        uid = str(owner_user_id or "").strip()
        if not uid or not self.available or not self._reconnect_if_needed():
            return []
        try:
            with self._conn.cursor(cursor_factory=psycopg2.extras.DictCursor) as cur:
                cur.execute(
                    """
                    SELECT account_key, owner_user_id, user_id, email, username, first_name,
                           last_name, full_name, image_url, provider, is_active, session_id,
                           external_accounts_json
                    FROM user_accounts
                    WHERE owner_user_id = %s AND COALESCE(verification_status, 'verified') = 'verified'
                    ORDER BY updated_at DESC
                    """,
                    (uid,),
                )
                rows = cur.fetchall()
            accounts = []
            for r in rows:
                ext_list = []
                try:
                    if r["external_accounts_json"]:
                        ext_list = json.loads(r["external_accounts_json"])
                except Exception:
                    pass
                accounts.append({
                    "accountKey": r["account_key"],
                    "ownerUserId": r["owner_user_id"],
                    "id": r["user_id"],
                    "email": r["email"],
                    "username": r["username"],
                    "firstName": r["first_name"],
                    "lastName": r["last_name"],
                    "fullName": r["full_name"],
                    "imageUrl": r["image_url"],
                    "provider": r["provider"],
                    "isActive": bool(r["is_active"]),
                    "sessionId": r["session_id"],
                    "externalAccounts": ext_list,
                })
            return accounts
        except Exception as exc:
            logger.error("Failed to load user accounts from Supabase: %s", exc)
            return []

    def remove_user_account(self, account_key: str, owner_user_id: Optional[str] = None) -> bool:
        """Remove a user-owned linked account from Supabase cloud PostgreSQL."""
        uid = str(owner_user_id or "").strip()
        if not uid or not self.available or not self._reconnect_if_needed():
            return False
        try:
            with self._conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM user_accounts WHERE owner_user_id = %s AND (account_key = %s OR email = %s)",
                    (uid, account_key, account_key),
                )
            self._conn.commit()
            logger.info("Removed user account from Supabase for owner %s", uid)
            return True
        except Exception as exc:
            try:
                self._conn.rollback()
            except Exception:
                pass
            logger.error("Failed to remove user account from Supabase: %s", exc)
            return False

    def close(self):
        """Cleanly close the database connection."""
        if self._conn and not self._conn.closed:
            try:
                self._conn.close()
            except Exception:
                pass


class DatabaseManager(SupabaseDB):
    """Alias/subclass for Supabase PostgreSQL database manager."""
    pass


# Module-level singleton — shared across the backend process lifetime
_db_instance: Optional[DatabaseManager] = None


def get_db() -> DatabaseManager:
    """Return the shared DatabaseManager singleton, creating it on first call."""
    global _db_instance
    if _db_instance is None:
        _db_instance = DatabaseManager()
    return _db_instance
