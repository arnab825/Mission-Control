# Hugging Face Library AI, Security Isolation & Memory Engine

This guide documents Mission Control's **Hugging Face Library AI**, **Artwork Verification**, **Account Security & Supabase RLS Isolation**, and **Independent Memory Engine**, plus step-by-step instructions to create a Hugging Face repository, train a Library classifier, and deploy it to Hugging Face Hub.

---

## 1. Library Intelligence & Hugging Face Classification

Mission Control uses a layered pipeline to prevent installers, crash handlers, and system tools (`UnityCrashHandler64.exe`, `BootstrapPackagedGame.exe`, `ImgTec`, `setup.exe`, `unins000.exe`) from appearing as games:

1. **Deterministic Classifier (`Gaming/backend/system/library_classifier.py`)**:
   - Classifies every discovered candidate into `GAME`, `LAUNCHER`, or `UNKNOWN`.
   - Identifies launchers (`Steam`, `Epic Games`, `Xbox`, `EA App`, `Ubisoft Connect`, `GOG Galaxy`, `Battle.net`, `Rockstar Games`, `Riot Client`, `Heroic`) and preserves emulated ROMs.
   - Infers installation sources (`STEAM`, `EPIC`, `GOG`, `XBOX`, `EA`, `UBISOFT`, `BATTLENET`, `ROCKSTAR`, `FITGIRL`, `DODI`, `STANDALONE`, `EMULATOR`, `UNKNOWN`).
2. **Hugging Face Library AI (`LibraryAIClassifier` in `Gaming/backend/system/library_ai.py`)**:
   - Uses the **Hugging Face Inference Providers** chat-completion endpoint (`https://router.huggingface.co/v1/chat/completions`) exclusively for uncertain Library candidates.
   - **Strict AI Boundary**: Never connected to the global Agent, Dashboard, Vision, Stability Lab, or hardware telemetry.
   - Low-confidence (`< 0.75`) or failed responses stay `UNKNOWN` and never break the Library.
3. **Metadata Enrichment & Artwork Verification (`Gaming/backend/system/artwork_resolver.py`)**:
   - Priority: Local artwork -> Verified non-404 official Steam CDN URLs -> SteamGridDB -> IGDB -> Branded placeholder.
   - `_verify_image_url()` validates HTTP status (`200`/`206`) and `image/*` content type with caching so 404 Steam URLs fall back cleanly instead of leaving black cards.

---

## 2. Account Security, Backend Separation & Supabase RLS

To prevent cross-user account visibility or session switching:

- **Separated Backend Services (`Gaming/backend/services/`)**:
  - `services/security/`: Token verification (`SecurityContext`), ownership guards (`assert_owner`), and permission checks.
  - `services/auth/`: `SessionService`, `IdentityService`, and `AuthService` (HMAC-SHA256 local session tokens, Clerk JWT support, guest mode, expiration, logout revocation, and rollback on failed linked-identity switch).
  - `services/accounts/`: `AccountRepository`, `ProfileService`, `AccountService`, and `AccountMigrationService`.
- **Supabase Row Level Security (`Gaming/backend/queries/supabase_rls_migration.sql`)**:
  - Enables RLS on `profiles`, `user_preferences`, `user_accounts`, `user_library`, and `user_memory_preferences` with `auth.uid()::text` ownership policies.
- **Account Gateway UI (`AccountSwitcherModal.tsx`, `SidebarLeft.tsx`, `AccountSettingsSection.tsx`)**:
  - Displays only the authenticated user and their explicitly linked identities (`ownerUserId === activeId`), never global accounts from other users.

---

## 3. Independent Memory Engine (`Gaming/backend/services/memory/`)

The system resource-management engine runs independently of AI conversation memory:

- **Monitoring (`MemoryMonitor`)**: Samples RAM (total/available/used/percent), committed memory, standby memory, CPU%, backend RSS, optional CUDA VRAM, top working sets, and monotonic leak indicators.
- **Adaptive Safe Optimization (`MemoryOptimizer`)**:
  - Enforces cleanup cooldowns (`60s` default) and never terminates arbitrary applications or aggressively purges Windows standby memory.
  - **Launcher-aware**: `steam.exe`, `epicgameslauncher.exe`, `eadesktop.exe`, `upc.exe`, etc. are classified as `LAUNCHER` and skip unnecessary cleanup/game mode.
  - **Game-aware**: Activates game mode on real game launch and restores state on exit.

---

## 4. Environment Variables (`.env`)

Configure these keys in `Gaming/backend/.env` (and `.env.example` for templates):

```env
# Hugging Face (Library AI, Training & Hub Deploy)
HF_TOKEN=hf_YOUR_HUGGINGFACE_TOKEN_HERE
HF_LIBRARY_MODEL=Qwen/Qwen2.5-7B-Instruct
HF_LIBRARY_AI_ENABLED=true
HF_TRAIN_REPO=YOUR_HF_USERNAME/mission-control-library-classifier
```

---

## 5. Where to Get Your Hugging Face Repo (`HF_TRAIN_REPO`) & Token (`HF_TOKEN`)

1. **Create / Open Your Hugging Face Account**:
   - Go to [https://huggingface.co](https://huggingface.co) and sign in (or create a free account).
2. **Create a Model Repository**:
   - Click your profile icon (top-right) -> **New Model** (or visit [https://huggingface.co/new](https://huggingface.co/new)).
   - Enter a **Model name**, for example: `mission-control-library-classifier`.
   - Choose **Public** or **Private**, then click **Create model**.
   - Your repository ID (`HF_TRAIN_REPO`) is `<your-username>/mission-control-library-classifier` (shown in the page URL: `https://huggingface.co/<your-username>/mission-control-library-classifier`).
3. **Generate an Access Token (`HF_TOKEN`)**:
   - Go to [https://huggingface.co/settings/tokens](https://huggingface.co/settings/tokens).
   - Click **Create new token**, choose **Write** permissions (needed to upload trained models with `--push`; **Read** or **Make calls to Inference Providers** is enough for inference only), and copy the `hf_...` token into `Gaming/backend/.env`.

---

## 6. Training & Deploying the Library Classifier

Ensure dependencies are installed (`huggingface-hub`, `transformers`, `datasets` are pre-installed in `Gaming/backend/.venv`):

```powershell
# 1. Export the labeled GAME / LAUNCHER / UNKNOWN dataset
Gaming\backend\.venv\Scripts\python.exe Gaming\backend\scripts\hf_library_trainer.py --export

# 2. Train the local Hugging Face classifier (saved to Gaming/backend/models/library_classifier)
Gaming\backend\.venv\Scripts\python.exe Gaming\backend\scripts\hf_library_trainer.py --train

# 3. Push the trained model to your Hugging Face Hub repository
Gaming\backend\.venv\Scripts\python.exe Gaming\backend\scripts\hf_library_trainer.py --push
```
