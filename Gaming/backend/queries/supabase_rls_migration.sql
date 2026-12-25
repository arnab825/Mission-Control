-- =============================================================================
-- Mission Control: Supabase Schema & Row Level Security (RLS) Migration
-- Enforces strict per-user ownership isolation at the PostgreSQL database level.
-- Note: Clerk / Supabase Auth user IDs are compared as text via auth.uid()::text.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. User Profiles
CREATE TABLE IF NOT EXISTS profiles (
    id           TEXT PRIMARY KEY,
    display_name TEXT DEFAULT '',
    email        TEXT DEFAULT '',
    avatar_url   TEXT DEFAULT '',
    created_at   TIMESTAMPTZ DEFAULT NOW(),
    updated_at   TIMESTAMPTZ DEFAULT NOW()
);

-- 2. User Preferences
CREATE TABLE IF NOT EXISTS user_preferences (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     TEXT NOT NULL UNIQUE,
    preferences JSONB DEFAULT '{}'::jsonb,
    theme       TEXT DEFAULT 'dark',
    updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- 3. User Linked Accounts (Identity Scoped)
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS owner_user_id VARCHAR(255) DEFAULT '';
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS provider_user_id VARCHAR(255) DEFAULT '';
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS display_name VARCHAR(255) DEFAULT '';
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS verification_status VARCHAR(32) DEFAULT 'unverified';
ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_user_accounts_owner_user_id ON user_accounts(owner_user_id);

-- 4. User Library Entries (Owned per User)
CREATE TABLE IF NOT EXISTS user_library (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id       TEXT NOT NULL,
    game_id             TEXT NOT NULL,
    installation_path   TEXT DEFAULT '',
    installation_source TEXT DEFAULT 'UNKNOWN',
    metadata            JSONB DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (owner_user_id, game_id)
);

CREATE INDEX IF NOT EXISTS idx_user_library_owner ON user_library(owner_user_id);

-- 5. User Memory Preferences
CREATE TABLE IF NOT EXISTS user_memory_preferences (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    TEXT NOT NULL UNIQUE,
    settings   JSONB DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- Enable Row Level Security (RLS) on every user-owned table
-- =============================================================================

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_memory_preferences ENABLE ROW LEVEL SECURITY;

-- Profiles: owner_user_id is id
DROP POLICY IF EXISTS profiles_owner_policy ON profiles;
CREATE POLICY profiles_owner_policy ON profiles
    FOR ALL
    USING (auth.uid()::text = id)
    WITH CHECK (auth.uid()::text = id);

-- User Preferences: owner is user_id
DROP POLICY IF EXISTS user_preferences_owner_policy ON user_preferences;
CREATE POLICY user_preferences_owner_policy ON user_preferences
    FOR ALL
    USING (auth.uid()::text = user_id)
    WITH CHECK (auth.uid()::text = user_id);

-- User Accounts: owner is owner_user_id
DROP POLICY IF EXISTS user_accounts_owner_policy ON user_accounts;
CREATE POLICY user_accounts_owner_policy ON user_accounts
    FOR ALL
    USING (auth.uid()::text = owner_user_id)
    WITH CHECK (auth.uid()::text = owner_user_id);

-- User Library: owner is owner_user_id
DROP POLICY IF EXISTS user_library_owner_policy ON user_library;
CREATE POLICY user_library_owner_policy ON user_library
    FOR ALL
    USING (auth.uid()::text = owner_user_id)
    WITH CHECK (auth.uid()::text = owner_user_id);

-- User Memory Preferences: owner is user_id
DROP POLICY IF EXISTS user_memory_preferences_owner_policy ON user_memory_preferences;
CREATE POLICY user_memory_preferences_owner_policy ON user_memory_preferences
    FOR ALL
    USING (auth.uid()::text = user_id)
    WITH CHECK (auth.uid()::text = user_id);
