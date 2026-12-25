"""
Mission Control — Safe Backward-Compatible Account Migration Service
Preserves existing local SQLite and Supabase records without silently merging
unrelated accounts or auto-authenticating unverified legacy records.
"""
from __future__ import annotations

import logging
from typing import Any, Dict

logger = logging.getLogger("services.accounts.migration")


class AccountMigrationService:
    """Safely migrates legacy `user_accounts` rows to owner-scoped records."""

    def __init__(self, memory_db=None, supabase_db=None):
        self.memory_db = memory_db
        self.supabase_db = supabase_db

    def run_migration(self) -> Dict[str, Any]:
        report: Dict[str, Any] = {
            "sqlite_inspected": 0,
            "sqlite_verified_migrated": 0,
            "sqlite_marked_unverified": 0,
            "sqlite_profiles_created": 0,
            "duplicates_preserved": 0,
            "supabase_migrated": False,
            "errors": [],
        }
        conn = getattr(self.memory_db, "_conn", None)
        if conn:
            try:
                cols = {
                    r[1] for r in conn.execute("PRAGMA table_info(user_accounts)").fetchall()
                }
                if "owner_user_id" not in cols:
                    conn.execute("ALTER TABLE user_accounts ADD COLUMN owner_user_id TEXT DEFAULT ''")
                if "verification_status" not in cols:
                    conn.execute(
                        "ALTER TABLE user_accounts ADD COLUMN verification_status TEXT DEFAULT 'unverified'"
                    )

                rows = conn.execute(
                    """
                    SELECT account_key, user_id, email, full_name, username, image_url,
                           owner_user_id, verification_status
                    FROM user_accounts
                    """
                ).fetchall()
                report["sqlite_inspected"] = len(rows)

                seen_owners = set()
                with conn:
                    for row in rows:
                        acc_key, uid, email, full_name, username, image_url, owner_uid, ver_status = row
                        clean_uid = str(owner_uid or uid or "").strip()

                        # Never auto-authenticate legacy rows that lack a verified user_id
                        if not clean_uid or clean_uid == "guest-node":
                            conn.execute(
                                """
                                UPDATE user_accounts
                                SET owner_user_id = ?, verification_status = 'unverified', is_active = 0, token = ''
                                WHERE account_key = ?
                                """,
                                (clean_uid, acc_key),
                            )
                            report["sqlite_marked_unverified"] += 1
                            continue

                        # Preserve duplicate provider entries for the same user without merging unrelated users
                        if clean_uid in seen_owners:
                            report["duplicates_preserved"] += 1
                        seen_owners.add(clean_uid)

                        status = ver_status if ver_status in ("verified", "unverified") else "verified"
                        conn.execute(
                            """
                            UPDATE user_accounts
                            SET owner_user_id = ?, verification_status = ?, token = ''
                            WHERE account_key = ?
                            """,
                            (clean_uid, status, acc_key),
                        )
                        report["sqlite_verified_migrated"] += 1

                        display = (full_name or username or (email.split("@")[0] if email else "Operative")).strip()
                        conn.execute(
                            """
                            INSERT OR IGNORE INTO profiles (id, display_name, email, avatar_url, created_at, updated_at)
                            VALUES (?, ?, ?, ?, strftime('%s','now'), strftime('%s','now'))
                            """,
                            (clean_uid, display, (email or "").strip().lower(), image_url or ""),
                        )
                        report["sqlite_profiles_created"] += 1
            except Exception as exc:
                logger.error("SQLite account migration error: %s", exc)
                report["errors"].append(f"sqlite: {exc}")

        if self.supabase_db and getattr(self.supabase_db, "available", False):
            try:
                if self.supabase_db._reconnect_if_needed():
                    with self.supabase_db._conn.cursor() as cur:
                        cur.execute(
                            """
                            ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS owner_user_id VARCHAR(255) DEFAULT '';
                            ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS verification_status VARCHAR(32) DEFAULT 'unverified';
                            UPDATE user_accounts
                            SET owner_user_id = user_id,
                                verification_status = CASE
                                    WHEN COALESCE(user_id, '') != '' AND user_id != 'guest-node' THEN 'verified'
                                    ELSE 'unverified'
                                END,
                                token = ''
                            WHERE COALESCE(owner_user_id, '') = '';
                            """
                        )
                    self.supabase_db._conn.commit()
                    report["supabase_migrated"] = True
            except Exception as exc:
                try:
                    self.supabase_db._conn.rollback()
                except Exception:
                    pass
                report["errors"].append(f"supabase: {exc}")

        return report
