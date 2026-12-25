"""
Regression Tests: Account Security, User Isolation, Supabase RLS, Migration, and Memory Engine.
Covers two independent users (User A and User B) plus Memory Engine lifecycle & measurements.
"""
from __future__ import annotations

import os
import sqlite3
import sys
import tempfile
import time
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.accounts.account_repository import AccountRepository
from services.accounts.account_service import AccountService
from services.accounts.migration import AccountMigrationService
from services.accounts.profile_service import ProfileService
from services.auth.auth_service import AuthService
from services.auth.identity_service import IdentityService
from services.auth.session_service import SessionService
from services.memory.memory_engine import MemoryEngine
from services.security.authorization import AuthorizationError, SecurityContext
from services.security.ownership import assert_owner


class _FakeMemoryDB:
    """Isolated SQLite connection mirroring GameMemory._conn schema."""

    def __init__(self, db_path: str):
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._conn:
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS user_accounts (
                    account_key TEXT PRIMARY KEY,
                    user_id TEXT,
                    email TEXT,
                    username TEXT,
                    first_name TEXT,
                    last_name TEXT,
                    full_name TEXT,
                    image_url TEXT,
                    provider TEXT,
                    is_active INTEGER DEFAULT 0,
                    session_id TEXT,
                    token TEXT,
                    external_accounts_json TEXT,
                    updated_at REAL
                )
                """
            )

    def close(self):
        self._conn.close()


class _FakeBridge:
    def __init__(self):
        self.states = []
        self.latest = {}

    def update_state(self, data: dict):
        self.latest.update(data)
        self.states.append(dict(data))


class TestAccountSecurityAndMemoryEngine(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmpdir.name, "test_accounts.db")
        self.mem_db = _FakeMemoryDB(self.db_path)
        self.security = SecurityContext(signing_secret="test-secret-key-for-unit-tests")
        self.repo = AccountRepository(memory_db=self.mem_db, supabase_db=None)
        self.sessions = SessionService(security_ctx=self.security, memory_db=self.mem_db)
        self.identities = IdentityService(account_repo=self.repo)
        self.auth = AuthService(
            session_service=self.sessions,
            identity_service=self.identities,
            account_repo=self.repo,
            security_ctx=self.security,
        )
        self.profiles = ProfileService(repo=self.repo)
        self.accounts = AccountService(repo=self.repo, auth_service=self.auth)

    def tearDown(self):
        self.mem_db.close()
        self.tmpdir.cleanup()

    # 1 & 2: New user registration + existing user login
    def test_01_02_user_registration_and_login_isolation(self):
        res_a = self.auth.sign_in_or_sync(
            user_id="user_A",
            email="alice@example.com",
            provider="oauth_google",
            username="alice",
        )
        self.assertTrue(res_a["session"].verified)
        self.assertEqual(len(res_a["accounts"]), 1)
        self.assertEqual(res_a["accounts"][0]["ownerUserId"], "user_A")

        # Register User B on the same machine
        res_b = self.auth.sign_in_or_sync(
            user_id="user_B",
            email="bob@example.com",
            provider="oauth_google",
            username="bob",
        )
        self.assertEqual(len(res_b["accounts"]), 1)
        self.assertEqual(res_b["accounts"][0]["ownerUserId"], "user_B")
        self.assertNotIn("alice@example.com", [a["email"] for a in res_b["accounts"]])

    # 3: Guest mode
    def test_03_guest_mode_isolated(self):
        self.auth.sign_in_or_sync(user_id="user_A", email="alice@example.com", provider="oauth_google")
        guest = self.auth.enter_guest_mode()
        self.assertTrue(guest["session"].is_guest)
        self.assertEqual(guest["session"].user_id, "guest-node")
        self.assertEqual(len(guest["accounts"]), 1)
        self.assertEqual(guest["accounts"][0]["provider"], "guest")

    # 4: Authorized linked-identity switching (same user only)
    def test_04_linked_identity_switching_for_same_user(self):
        res = self.auth.sign_in_or_sync(
            user_id="user_A",
            email="alice@gmail.com",
            provider="oauth_google",
            username="alice_g",
        )
        # Link Discord to the SAME user_A
        self.repo.save_user_account_for_owner(
            "user_A",
            {
                "id": "user_A",
                "ownerUserId": "user_A",
                "email": "alice@discord.local",
                "provider": "oauth_discord",
                "username": "alice_disc",
            },
            is_active=False,
        )
        switched = self.auth.switch_linked_identity(
            res["session"],
            {"id": "user_A", "ownerUserId": "user_A", "email": "alice@discord.local", "provider": "oauth_discord"},
        )
        self.assertEqual(switched["session"].user_id, "user_A")
        self.assertEqual(switched["active_account"]["provider"], "oauth_discord")

    # 5 & 6: Logout + Expired sessions
    def test_05_06_logout_and_expired_sessions(self):
        res = self.auth.sign_in_or_sync(user_id="user_A", email="alice@example.com", provider="oauth_google")
        sid = res["session"].session_id
        self.auth.logout(res["session"])
        with self.assertRaises(AuthorizationError):
            self.sessions.validate_session(session_id=sid)

        # Expired session token
        exp_sess, exp_token = self.sessions.create_session(
            user_id="user_A",
            email="alice@example.com",
            ttl_seconds=60,
        )
        with self.assertRaises(AuthorizationError):
            self.sessions.validate_session(token=exp_token, now=time.time() + 120)

    # 7, 8, 9, 10: Cross-user unauthorized access, library, preferences, direct API forgery
    def test_07_to_10_cross_user_isolation_and_direct_api_rejection(self):
        res_a = self.auth.sign_in_or_sync(user_id="user_A", email="alice@example.com", provider="oauth_google")
        self.accounts.update_preferences(res_a["session"], {"preferences": {"hudOpacity": 0.9}, "theme": "neon"})

        # User B signs in
        res_b = self.auth.sign_in_or_sync(user_id="user_B", email="bob@example.com", provider="oauth_google")
        sess_b = res_b["session"]

        # Attempt to view User A's accounts
        b_accounts = self.accounts.get_authorized_accounts(sess_b)
        self.assertEqual([a["ownerUserId"] for a in b_accounts], ["user_B"])

        # Attempt to switch into User A's account
        with self.assertRaises(AuthorizationError):
            self.auth.switch_linked_identity(
                sess_b,
                {"id": "user_A", "ownerUserId": "user_A", "email": "alice@example.com", "provider": "oauth_google"},
            )

        # Attempt to read or modify User A's preferences
        with self.assertRaises(AuthorizationError):
            self.accounts.get_preferences(sess_b, requested_user_id="user_A")
        with self.assertRaises(AuthorizationError):
            self.accounts.update_preferences(sess_b, {"userId": "user_A", "preferences": {"hudOpacity": 0.1}})

        # Attempt direct ownership assertion for User A's library record
        with self.assertRaises(AuthorizationError):
            assert_owner(sess_b, "user_A", "library")

        # Attempt forged userId in bridge payload
        with self.assertRaises(AuthorizationError):
            self.auth.authenticate_bridge_payload({"userId": "user_A"})

    # 11: Supabase RLS SQL + safe backward-compatible migration
    def test_11_supabase_rls_and_safe_migration(self):
        rls_sql = (BACKEND_DIR / "queries" / "supabase_rls_migration.sql").read_text(encoding="utf-8")
        for table in ("profiles", "user_preferences", "user_accounts", "user_library", "user_memory_preferences"):
            self.assertIn(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY", rls_sql)
            self.assertIn("auth.uid()::text", rls_sql)

        # Seed legacy rows (1 verified user, 1 unverified empty user_id row)
        with self.mem_db._conn:
            self.mem_db._conn.execute(
                """
                INSERT INTO user_accounts (account_key, user_id, email, full_name, provider, is_active, token, updated_at)
                VALUES ('google:legacy@example.com', 'legacy_user_1', 'legacy@example.com', 'Legacy One', 'google', 1, 'secret-tok', 100.0)
                """
            )
            self.mem_db._conn.execute(
                """
                INSERT INTO user_accounts (account_key, user_id, email, full_name, provider, is_active, token, updated_at)
                VALUES ('google:orphan@example.com', '', 'orphan@example.com', 'Orphan', 'google', 1, 'orphan-tok', 100.0)
                """
            )

        report = AccountMigrationService(memory_db=self.mem_db).run_migration()
        self.assertEqual(report["sqlite_inspected"], 2)
        self.assertEqual(report["sqlite_verified_migrated"], 1)
        self.assertEqual(report["sqlite_marked_unverified"], 1)
        self.assertEqual(report["errors"], [])

        # Unverified row must NOT be returned as an authenticated account
        orphan_rows = self.repo.get_user_accounts_for_owner("")
        self.assertEqual(orphan_rows, [])

    # 12 - 17: Memory Engine monitoring, cooldowns, launcher vs game, cleanup
    def test_12_to_17_memory_engine_lifecycle(self):
        engine = MemoryEngine(account_repo=self.repo, cooldown_seconds=30.0)
        status = engine.get_memory_status()
        self.assertGreater(status["ram_total_mb"], 0)
        self.assertGreater(status["backend_rss_mb"], 0)
        self.assertIn(status["pressure"], ("normal", "elevated", "critical"))

        diag = engine.get_resource_diagnostics(top_n=3)
        self.assertIn("top_working_sets", diag)
        self.assertIn("leak_check", diag)

        # Launcher startup must NOT trigger game mode or cleanup
        launcher_res = engine.notify_process_event("steam.exe", event="start")
        self.assertEqual(launcher_res["classification"], "LAUNCHER")
        self.assertFalse(launcher_res["game_mode_active"])
        self.assertTrue(launcher_res["cleanup_skipped"])

        # Actual game startup triggers game mode + safe cleanup
        game_res = engine.notify_process_event("witcher3.exe", event="start", is_known_game=True)
        self.assertEqual(game_res["classification"], "GAME")
        self.assertTrue(game_res["game_mode_active"])
        self.assertTrue(game_res["cleanup"]["executed"])

        # Immediate second optimization must respect cooldown
        cooldown_res = engine.request_safe_optimization(reason="spam_test", force=False)
        self.assertFalse(cooldown_res["executed"])
        self.assertEqual(cooldown_res["skipped_reason"], "cooldown_active")

        # Game exit restores normal state
        exit_res = engine.notify_process_event("witcher3.exe", event="exit")
        self.assertFalse(exit_res["game_mode_active"])
        self.assertTrue(exit_res["restored"])

        # Optimization history recorded
        hist = engine.get_optimization_history(limit=10)
        self.assertGreaterEqual(len(hist), 2)

    # 18: Application restart persistence & revocation
    def test_18_application_restart_session_persistence(self):
        res = self.auth.sign_in_or_sync(user_id="user_A", email="alice@example.com", provider="oauth_google")
        sid = res["session"].session_id
        token = res["token"]

        # Simulate backend restart with a fresh SessionService reading the same SQLite DB
        restarted_sessions = SessionService(security_ctx=self.security, memory_db=self.mem_db)
        restored = restarted_sessions.validate_session(session_id=sid, token=token)
        self.assertEqual(restored.user_id, "user_A")

        # Revoke and verify a fresh restart stays revoked
        restarted_sessions.revoke_session(sid)
        restarted_again = SessionService(security_ctx=self.security, memory_db=self.mem_db)
        with self.assertRaises(AuthorizationError):
            restarted_again.validate_session(session_id=sid, token=token)


if __name__ == "__main__":
    unittest.main(verbosity=2)
