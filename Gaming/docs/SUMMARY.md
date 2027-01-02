# 📊 Project Summary: Mission Control Gaming Assistant

## 🎯 Core Objective

The **Mission Control Gaming Assistant** is a high-performance, real-time agentic system that enhances gaming through advanced computer vision, NVIDIA-accelerated reasoning, live web-powered game intelligence, and autonomous co-pilot capabilities — with zero VRAM impact on gaming performance.

---

## 📸 Interface & Dashboard Showcase

| 🖥️ **Main Console & Dashboard** | 🤖 **Autonomous AI Co-Pilot** |
| :---: | :---: |
| ![Main Console & Dashboard](/screenshots/dashboard.webp) | ![Autonomous AI Co-Pilot](/screenshots/agent.webp) |
| 📟 **Glassmorphic HUD Overlay** | 📊 **Real-Time Hardware Telemetry** |
| ![Glassmorphic HUD Overlay](/screenshots/hud.webp) | ![Real-Time Hardware Telemetry](/screenshots/system.webp) |

---

## 🛠️ Architectural Pillars

### 1. 👁️ Vision Pipeline (The Eyes)
- **Engine:** Pure TensorRT 10.x (YOLOv8). Sub-5ms inference, 0 MB PyTorch VRAM overhead.
- **Capture:** dxcam (DXGI), D3DShot, or MSS fallback at 60–120fps.
- **Capabilities:** Real-time object detection (enemies, items), RapidOCR (dialogue, quests), heuristic + ML scene classification.

### 2. 🧠 Decision Engine (The Brain)
- **Modes:** Competitive, Story, Hybrid, Agent — each with scene-aware routing logic.
- **NVIDIA NIM:** Cloud reasoning via Llama 3.1 8B (strategic/tactical) and Llama 3.2 11B Vision (multi-modal).
- **Auto Model Routing:** Task type (wiki / patch / strategy / real_time) auto-selects the fastest and most appropriate NIM model.
- **Context Awareness:** Tracks game state, process health, and window focus to manage resources adaptively.

### 3. 🌐 Web Search Intelligence (New)
A **gaming-optimized, multi-source search engine** that enriches AI responses with live web data. Completely free in both development and production — no credit card ever required.

| Source | Key | Limit | Purpose |
|---|---|---|---|
| **Wikipedia API** | None | ♾️ Unlimited | Game lore, characters, wiki lookups |
| **SteamSpy API** | None | ♾️ Unlimited | Steam stats, player counts, tags |
| **DuckDuckGo** | None | ♾️ Unlimited | Guides, patch notes, community tips |
| **RAWG.io** | Free key | 20,000/month | Ratings, genres, Metacritic, DLC |
| **Tavily AI** | User key | 1,000/month | Optional enrichment (richer AI answers) |

**Task → Source → Model routing architecture:**
```mermaid
graph TD
    A["User Tactical Query"] --> B["detect_task() Classifier"]
    B --> C["Provider Dispatch (Wiki / SteamSpy / RAWG / DuckDuckGo)"]
    C --> D["Fetch Real-Time Intelligence & Results"]
    D --> E["Inject Context into NVIDIA NIM Prompt"]
    E --> F["Task Model Selection (Nemotron / Llama / Vision)"]
    F --> G["AI Response Enriched with Live Game Data"]
```

### 4. 🗣️ Voice Engine (The Voice)
- **STT:** Google Cloud (primary), Sphinx (local/offline fallback).
- **TTS:** ElevenLabs (premium), Google Cloud TTS (cloud), SAPI5 / pyttsx3 (always-available local).
- **Profiles:** Named personality profiles (Aero Female / Aero Male / Custom) with distinct rate, pitch, and provider settings per profile.
- **Stability:** Direct COM integration for zero-crash SAPI5 access. Async queue prevents UI blocking.

### 5. 🎮 Agentic Control & Structured Tool Calling (The Hands)
- **15-Tool Structured Function Calling Suite:** Native OpenAI & NVIDIA NIM compatible tools (5-stage game mode, standby RAM purge, thermal mode, GPU MUX verification, Wine/Proton runner config, ROM indexing, benchmark sessions, app navigation).
- **Dual-Mode Action Cards:** Interactive in-chat Action Cards with parsed argument inspection, 5-second safety interlock countdown, and instant `[Execute Now]` or `[Cancel]` controls in Observing Mode, alongside background thread execution in Autonomous Mode.
- **Autonomous Inputs:** Programmatic keyboard, mouse, and virtual controller inputs via pynput/pyautogui with game window focus guards.
- **Agent Personalities:** Tactical, Friendly, Immersive, Sarcastic, Aggressive.

### 6. 🔧 Hardware Telemetry (The Foundation)
- **GPU:** pynvml (NVML) — real-time thermals, clocks, VRAM, utilization.
- **CPU:** psutil + adaptive priming loop (zero-latency startup, no 0% bug).
- **Thermal:** Multi-stage fallback chain — WMI (MSAcpi) → CIM → PerfData → LibreHardwareMonitor social sync.
- **RAM/Storage:** PowerShell CIM for robust hardware identification on Windows 11.
- **Network:** Real-time WiFi/LAN adapter telemetry.
- **Admin Note:** Full thermal sensor access (CPU temp) requires running as Administrator on modern motherboards.

### 7. ⌨️ Hotkey System
- **Engine:** pynput `GlobalHotKeys` + Win32 `GetAsyncKeyState` fallback.
- **UI:** Click-to-record `HotkeyEdit` widget — no manual `<ctrl>+<alt>+o` typing.
- **Display:** Clean `Ctrl + Alt + O` format (no angle brackets).
- **Configurable:** All 4 hotkeys (HUD toggle, Agentic toggle, Font +/-) editable in Settings.

### 8. 🕹️ Emulation & ROM Library Orchestration
- **Emulator Discovery:** Native auto-detection of 17+ standalone emulators (RPCS3, PCSX2, DuckStation, Dolphin, Cemu, Ryujinx, Citra, PPSSPP, Xenia, Xemu, etc.) and RetroArch libretro cores across Windows and Linux.
- **ROM Scanner:** Structured folder detection (`ps3/`, `ps2/`, `switch/`, `gamecube/`, `n64/`, etc.) with extension filtering and local cover art resolution.
- **Multi-Disc Merging:** Automatically groups multi-disc games into single unified library cards with dynamic disc switcher dropdowns.
- **Process Launcher:** Assembles emulator-specific CLI flags and launches titles directly with targeted ROM paths via argument-aware subprocess dispatch.
- **Emulators Hub:** Interactive management modal for configuring binary path overrides, adding custom ROM folders, and test-launching emulators.

---

## 🔄 Recent Changes

| Version | Key Feature / Change Description |
| :--- | :--- |
| **v4.3.3 (Latest)** | **Universal OEM Command Centres, Store UWP Launcher & Lab Fix** — Expanded OEM command centre & fan-control detection across Acer NitroSense, MyASUS, Dell Power Manager / MyDell, Samsung Settings, LG Control Center, Huawei/Honor PC Manager, Clevo/Tongfang/XMG/Eluktronics, FanControl, MSI Afterburner, and ASUS GPU Tweak III |
| **v4.3.2** | **Telemetry Accuracy, Brand MUX Matrix, Stability Lab & UI Overhaul** — Added live Windows PDH iGPU utilization matching Task Manager across System Telemetry. |
| **v4.3.1** | **Controller Hub, Live Trigger Curves & Cleanup** — Added console-aware detection and dynamic glyphs for Xbox, PlayStation, Nintendo and Steam Deck. |
| **v4.3.0** | **Gamer-First Update: Resumable Downloads, Zero-Idle Power & UI Overhaul** — Added Steam-style .part byte-range resume and auto-pause while gaming. |
| **v4.2.9** | **Steam-Style Resumable Updates, Zero-Idle-Capture Power Fix & UI Polish** — Added persistent .part byte-range resume and auto-pause while gaming. |
| **v4.2.8** | **Settings UI & GPU Pipeline Overhaul** — Master-Detail Global GPU Preset with NVIDIA/AMD/Intel detection. |
| **v4.2.7** | **Wine & Proton Launcher Refinements, Benchmark Editor & DPO Training** — Refined Wine & Proton Launcher with strict input/quoting validation, profile deletion, quick presets, live Linux/Steam Deck command preview, and expanded Anti-Cheat/VRAM log diagnostics |
| **v4.2.6** | **Benchmark Ordering, Media Upload Validation & DPO Trainer Windows Fix** — Ordered newly added non-seed benchmarks (including Uncharted 4) at the top of the Games Tested page and homepage |
| **v4.2.5** | **Universal Multi-Game Collection HUD Resolution** — Resolved active game titles for multi-game collections (e.g. Uncharted: Legacy of Thieves Collection, Mass Effect Legendary Edition, BioShock Collection, GTA Trilogy, Crysis Remastered Trilogy, and more). |
| **v4.2.4** | **Stability Lab, Vision & Packaging Responsive UI Fixes** — Fixed Stability Lab One-Click Game Mode and Benchmark Session text squeezing across restored and full-screen windows. |
| **v4.2.3** | **Library AI, Account Security Isolation, Memory Engine & UI Fixes** — Fixed Library classification and excluded UnityCrashHandler, BootstrapPackagedGame, and repack installers. |
| **v4.2.2** | **Wine & Proton Launcher, Admin Benchmark Dashboard & Support Chat API** — Implemented Wine & Proton compatibility manager, isolated WINEPREFIX sandboxes, DXVK/VKD3D-Proton flags, launch log diagnostics, and WineProtonModal UI. |
| **v4.2.1** | **Offline Library Access, Until Dawn Benchmark & Homepage Performance** — Added SafeClerkProvider and offline auth fallback so the app and game library work without internet. |
| **v4.2.0** | **Epic Games Launcher Detection & Library Scanner Hardening** — Added HKCR protocol and %LOCALAPPDATA% discovery for Epic Games Launcher in _scan_epic and _scan_launchers_fallback. |
| **v4.1.10** | **Library Scanning Fixes & Distributed Node Integration** — Fixed infinite library scan loop and bounded PCGamingWiki/Steam banner enrichment timeouts. |
| **v4.1.9** | **Record Gameplay Controls & In-App Screenshot Viewer** — In-App Screenshot Viewer: Added ScreenshotViewerModal lightbox with fit/100% zoom, previous/next keyboard navigation, download, delete, and folder access, backed by full-resolution get_screenshot_data and cached thumbnail previews |
| **v4.1.8** | **Electron WGC DesktopCapturer Screenshot Fallback** — Electron WGC Fallback: Added capture-desktop-screenshot IPC handler in main.ts using Electron desktopCapturer (Chromium Windows.Graphics.Capture) at full physical display resolution when Python DXGI/GDI fallbacks fail |
| **v4.1.7** | **Screenshot Fallback Hardening & Failure Toast Surfacing** — Window-to-DXGI Fallback Fix: Updated PipelineHost.take_screenshot() to allow 21 frame attempts in window mode so PrintWindow-blocked DX12/REFramework games trigger desktop DXGI fallback instead of aborting after 3 tries |
| **v4.1.6** | **Zero-Hook Input Lag Fix, Clean App Shutdown, Ctrl+Alt+P Hotkey & WinGet CI Guard** — Mouse & Trackpad Lag Fix: Replaced pynput WH_MOUSE_LL / WH_KEYBOARD_LL global hooks on Windows with zero-hook Win32 GetLastInputInfo() in InputManager and hook-free GetAsyncKeyState polling in PipelineHost |
| **v4.1.5** | **Active Capture Reuse & HUD Screenshot Feedback** — DXGI Contention Fix: Updated PipelineHost.take_screenshot() to reuse the active self.capture.get_frame() session before creating a fallback DXGI session, eliminating DuplicateOutput access conflicts |
| **v4.1.4** | **Win32 GetAsyncKeyState Hotkey Fix for REFramework & Hook-Blocking Games** — In-Game Hotkey Poller Fix: Started _setup_hotkeys() inside PipelineHost.start() with a generation guard so Win32 GetAsyncKeyState polling actually stays active after pipeline startup instead of exiting when self.running was False |
| **v4.1.3** | **DXGI Screenshot Fallback, Global Hotkeys & HUD Benchmark Controls** — DXGI-First Screenshot Fallback: Upgraded VideoRecorder.take_screenshot() and PipelineHost.take_screenshot() to reject black/blocked PrintWindow frames and capture via DXGI Desktop Duplication (bettercam/dxcam) before falling back to mss, fixing REFramework and DX12 in-game captures |
| **v4.1.2** | **Steam Launcher Deduplication & Multi-Drive Discovery Fix** — Scoped deduplication keys in `GameScanner` by launcher vs. game so sideloaded entries never overwrite the Steam platform launcher. |
| **v4.1.1** | **Expanded Agentic Tool Suite, Structured Function Calling & Multi-Partition Steam Discovery** — Expanded Agentic Tool Suite: 15 native OpenAI-compatible structured tools (ROM indexing, Wine runner management, thermal modes, standby memory purge, 5-stage game mode optimization, benchmark sessions, MUX switch verification, app navigation) |
| **v4.1.0** | **Emulation & ROM Orchestration, Wine & Proton Compatibility, GPU MUX Telemetry & Agent Knowledge Grounding** — Universal Emulation & ROMs Hub: Auto-discovery for 17+ emulators with custom ROM directory scanning and 1-click execution flags. |
| **v4.0.10** | **Library Scan Concurrency, Background Overlay Persistence & Desktop Discovery Optimization** — Engineered thread-safe multiplexed progress listeners in GameScanner, resolving the scan deadlock where concurrent calls were stuck at 50% Syncing with active scan. |
| **v4.0.9** | **App Shell Modernization, GPU Pipeline Suite & UI Polish** — Modernized App Shell architecture in App.tsx with integrated global theme support and active tab routing. |
| **v4.0.8** | **Interactive Vision Suite, 5-Stage Game Mode & Agentic Safeguards** — Interactive Canvas Region Selector: Drag-to-select marquee crop with pixel coordinates, area coverage readout, and 6 quick presets (Fullscreen, Center HUD, Minimap TR/BL, Subtitles, Top Half). |
| **v4.0.7** | **Gameplay Video Recording, Screenshot Capture Suite & Universal Benchmark Reporting** — Implemented high-performance zero-lag Gameplay Video Recorder with OpenCV background thread encoding and hardware acceleration fallback (NVENC/AVC1/H264/MP4V) |
| **v4.0.6** | **Exclusive Fullscreen Overlay Compatibility, Auto-Borderless Coercion & Benchmark Reporting** — Engineered out-of-process Win32 Borderless Window Coercion engine converting windowed games into seamless borderless windows for zero-latency DWM overlay compatibility. |
| **v4.0.5** | **Network Telemetry & Wi-Fi Protocol Intelligence, Agent Neural History Overhaul & Dynamic Pipeline Controls** — Added comprehensive network hardware inspection detecting IPv4 address, MAC address, active connection types (Ethernet vs Wi-Fi), and link speeds |
| **v4.0.4** | **Multi-OEM Display Routing, dGPU-Off Eco Mode, Discrete-Only Pipeline & Resident Evil 4 Remake Benchmarks** — Decoupled MUX mode vocabulary from hardcoded OMEN strings, prioritizing authentic detected OEM & GPU suites (NVIDIA App, Armoury Crate, Lenovo Vantage, AWCC, MSI, etc.). |
| **v4.0.3** | **Game Platform De-classification, Multi-Source Deduplication, AMD APU Architecture & OEM Companion Hardening** — Resolved game misclassification in library where games on Steam or Heronite were classified as PLATFORM with launcher emblems and action buttons |
| **v4.0.2** | **Scanner Permission Hardening, Standardized Unit Tests & Process Guard Polish** — Added directory permission guards in GameScanner for Public Desktop preventing Access Denied crashes during shortcut discovery. |
| **v4.0.1** | **Fixed Alienware CPU thermals, Heronite platform classification, launcher HDR cleanup & website SEO repartitioning** — Fixed Alienware CPU thermals, Heronite platform classification, launcher HDR cleanup & website SEO repartitioning. |
| **v4.0.0** | **Added Heronite launcher & library detection** — Added Heronite launcher & library detection. |
| **v3.9.10** | **Universal AMD APU & Intel Core Ultra iGPU Architecture, SmartAccess Graphics & OEM Resiliency** — Comprehensive AMD APU & iGPU detection engine classifying RDNA 2/3/3.5 (610M-890M), Vega, and generic Ryzen Radeon Graphics. |
| **v3.9.9** | **Native OEM Launch Engine, Intel Refresh & Emulation Hub Polish** — Added direct executable and Windows Shell AppID (UWP) launch targets for major OEM gaming suites (Alienware, OMEN, Armoury Crate, G-Helper, Lenovo Vantage/Legion Toolkit, MSI Center, Razer Synapse, NVIDIA App, AMD Adrenalin, Intel GCC). |
| **v3.9.8** | **Multi-GPU Discovery, Hardware MUX Switch Controls & Universal OEM Ecosystem Synchronization** — High-fidelity discrete (dGPU) and integrated (iGPU) multi-GPU hardware architecture and active display attachment detection |
| **v3.9.7** | **Telemetry Stress Map Responsiveness, Device Specs Panel & Deep Account Deletion Purge** — Redesigned Hardware Stress Map with stacked dual-row layout and responsive 10-segment track. |
| **v3.9.6** | **Discord & Google OAuth Profile Isolation, Avatar Proxy Validation & Handle Resolution** — Isolated Discord identity display from Google full name. |
| **v3.9.5** | **Live Gaming News Engine, Emulators Hub Vector Logos & Discover UI Redesign** — Replaced emulator text placeholders with 17 custom vector SVG brand logos. |
| **v3.9.4** | **v3.9.4: Games Grid Responsiveness, 16:9 Aspect Ratio, Dashboard & Modal Layout Fixes** — Balanced 4-column game library grid for maximized 1080p/1440p displays. |
| **v3.9.3** | **Fixed Agent Neural History persistence across page tabs** — Fixed Agent Neural History persistence across page tabs. |
| **v3.9.2** | **Performance Optimization, Zero-Hang Architecture & Emulators Hub Alignment** — Fixed Emulators & ROMs Hub z-index layering and resolution cutoff on scaled displays. |
| **v3.9.1** | **1440p/1600p QHD+ Display Optimization & ROM Scanning Schema Validation Fix** — Resolved Pydantic schema validation rejection on scan_roms and set_rom_paths commands when dispatched with authenticated user session context |
| **v3.9.0** | **DLSS 5.0 Neural Studio, ROM Scanner Guidance & E2EE Verification UX** — Added NVIDIA DLSS 5.0 Neural Studio with neural rendering aesthetic styles, intensity fine-tuning, and dynamic multi-frame generation modes |
| **v3.8.10** | **Cross-Platform Emulation Engine & ROM Library Orchestration** — Added cross-platform emulator discovery scanning for 17+ standalone emulators and RetroArch cores across Windows and Linux |
| **v3.8.9** | **Google OAuth Direct Browser Delegation & Website Theme Studio** — Delegated Google OAuth directly to default system browser in desktop app to completely prevent disallowed_useragent security blocks |
| **v3.8.8** | **Browser-Based Authentication Failsafe & Seamless Redirection** — Added automated browser-based authentication failsafe when in-app auth popups fail to load, stall, or get blocked |
| **v3.8.7** | **Game Scanner Singleton Lock Fix & OAuth Handshake Resilience** — Fixed NameError: name 'time' is not defined in GameScanner singleton lock retry loop during background library scans |
| **v3.8.6** | **App Themes, Gamer Identity & Adaptive Personalization Studio** — Introduced 8 curated engineering theme schemes: Emerald Protocol, Cyberpunk 2077, Crimson Fury, Quantum Cobalt, Void Amethyst, Solar Flare, Toxic Hazard, and Stealth Carbon |
| **v3.8.5** | **Media Extras Filtering, Window Detection & HUD Focus Alignment** — Ignored companion digital artwork and soundtrack executables across all scanner modes |
| **v3.8.4** | **Hardware Optimization & Library Scanner Performance Update** — Hardware Optimization & Library Scanner Performance Update. |
| **v3.8.3** | **TensorRT FP16 Engine Auto-Upgrade Architecture** — TensorRT FP16 engine auto-upgrade architecture has been optimized for improved performance and reduced overhead. |
| **v3.8.2** | **Hardware Optimization Architecture: CPU P-Core Affinity Isolation & Proactive RAM Reclamation** — Mission Control v3.8.2 enhances system performance with CPU P-Core affinity isolation and proactive RAM reclamation, ensuring seamless operations. |
| **v3.8.1** | **Responsive Settings & Dashboard Overhaul, Clerk CORS Auth Fix & Distributed Telemetry** — Mission Control v3.8.1 enhances user experience with a responsive settings dashboard, improved authentication, and distributed telemetry updates. |
| **v3.8.0** | **Fix Agentic AI command processing, session persistence, and system optimization** — Mission Control v3.8.0 enhances agentic AI command processing, session persistence, and system optimization with key bug fixes and performance improvements. |
| **v3.7.9** | **Comprehensive Setup Wizard Enhancements & Complete Release History** — Mission Control v3.7.9 introduces a revamped setup wizard with enhanced deployment descriptions, branded installer, and improved session management. |
| **v3.7.8** | **Responsive Setup Screen & Custom Windows Setup Wizard** — Mission Control v3.7.8 enhances the setup experience with a responsive setup screen and customized Windows setup wizard. |
| **v3.7.3** | **Responsive Setup Screen & Custom Windows Setup Wizard** — Mission Control v3.7.3 enhances the setup experience with a responsive setup screen and customized Windows setup wizard. |
| **v3.7.7** | **Custom Cyberpunk Security Portal & Authentication Gateway Enhancements** — Custom Mission Control dark cyberpunk theme for Clerk Security Portal and UserButton. |
| **v3.7.6** | **Account Switching & Authentication Gateway Upgrades** — Seamless Account Linking: Added pre-flight token refresh and automated retries when connecting Discord or Google accounts. |
| **v3.7.5** | **Fixed Provider Link Security Dialog & Re-auth Flow** — Enhanced provider link security and re-authentication flow with improved user experience and reliability. |
| **v3.7.4** | **Fixed Account Unlink Flow & Redesigned Settings Navigation** — Mission Control v3.7.4 enhances user experience with improved account unlink flow, redesigned settings navigation, and optimized error handling. |
| **v3.7.3** | **Fixed Account Unlink Flow & Redesigned Settings Navigation** — Mission Control v3.7.3 enhances user experience with improved account unlink flow and redesigned settings navigation. |
| **v3.7.2** | **Seamless OAuth Handshake & Account Switcher Flow** — Resolved OAuth popup infinite spinning and non-reactive redirection in Account Switcher |
| **v3.7.1** | **OAuth Popup Handshake Fix & Secret Sanitization** — Resolved OAuth popup infinite spinning and non-reactive redirection in Account Switcher, ensuring a seamless user experience. |
| **v3.7.0** | **Security Patch & Version Update Fix** — Purged leaked keys. |
| **v3.7.0** | **Security Patch & Version Update Fix** — Mission Control v3.7.0 addresses critical security vulnerabilities and resolves key functionality issues. |
| **v3.6.9** | **Fixed NSIS installer build failure** — Fixed NSIS installer build failure. |
| **v3.6.9** | **Fixed Version Not Updating After Install** — This release fixes issues with installer version updates, ensuring correct versioning and UI updates after installation changes. |
| **v3.6.8** | **Fixed Version Not Updating After Install** — Fixed version update issues by resolving semver guard and post-installation logic to ensure accurate versioning and UI updates. |
| **v3.6.7** | **Centered Installer Window, Branded Setup Wizard & Release Notes Text Wrapping** — Fixed installer window opening offset by centering window coordinates in NSIS GUI initialization via Windows API |
| **v3.6.6** | **Vision Command Center Fixes, Rate-Limited Streams & Pipeline Overrides** — Resolved VisionPage force activate command routing by introducing dedicated toggle_vision_pipeline bridge command. |
| **v3.6.5** | **GTA V Icon Fixes & Seamless Account Switching** — This release enhances the user experience with improved GTA V icon and artwork resolution, seamless account switching, and optimized testing. |
| **v3.6.4** | **Settings Architecture Modularization, Microsoft Store Certification & Edge Release Proxy** — Modularized monolithic SettingsPage (4,260 lines) into dedicated domain components under src/components/settings/ |
| **v3.6.3** | **Release Health Schema Normalization & False-Positive Unstable Banner Fix** — This release normalizes the release stability schema and fixes false-positive Unstable Release Detected banners. |
| **v3.6.2** | **NVIDIA NIM Decommissioning Fix & Multi-Model Cascade Failover** — Replaced decommissioned EOL model meta/llama-3.3-70b-instruct with active meta/llama-3.2-11b-vision-instruct. |
| **v3.6.1** | **Rockstar Games Launcher HUD Exclusion & Voice Agent DLSS Sanitization** — Resolved Rockstar Games Launcher (Launcher.exe) falsely triggering the in-game HUD overlay and FPS readings |
| **v3.6.0** | **Agentic System Control, Pre-Update Bug Warnings & Emergency Rollback** — Enabled Agentic system control with actionable intents for library scanning and updates |
| **v3.5.9** | **Generic Dynamic Icon Resolution & Hardcoded Game Removal** — Removed developer hardcoded 007 First Light overrides from game_scanner.py. |
| **v3.5.8** | **007 First Light Full-Bleed Artwork Resolution & Cache Sanitization** — Restored authentic 007 First Light game artwork with full-bleed widescreen aspect ratio matching standard library cards. |
| **v3.5.7** | **007 First Light Artwork Resolution, Hardware Matrix Icons & Post-Update Auth Persistence** — Resolved 007 First Light artwork resolution and added HTTP status verification in Steam store banner scanner to prevent 404 cache poisoning |
| **v3.5.6** | **Google OAuth Hang Resolution & Persistent Library Cache Across Sessions** — Resolved Electron IPC ready-to-show promise resolution hanging Google OAuth popup indefinitely. |
| **v3.5.5** | **Discover Web Dynamic Feeds, 250+ Game Canonical Resolver & Intelligent Recommendation System** — Resolved Electron IPC duplicate handler collision for fetch-steam-trending restoring live storefront feeds |
| **v3.5.4** | **Injected External OAuth Exit Bar, ESC Key Handler & Clerk Redirect Escape Hatches** — Injected top-level Mission Control Exit Bar on external OAuth pages (Google, Discord, Clerk) with drag region and window controls |
| **v3.5.3** | **Clerk Auth Exit & Session Persistence, Vision Model Uninstallation, AI Backbone Models & Build Freshness** — Added Exit/Cancel buttons on Clerk Auth modal and SSO callback redirect |
| **v3.5.2** | **Discover Web Dynamic Trending, Weekly News Engine, Render Shield & Code Modularization** — Added dynamic Steam trending storefront integration via Electron IPC, ISO-week news scheduling, strict Render credit shield, and modularized discovery datasets. |
| **v3.5.1** | **Nemotron 3 Ultra, Gemini 3.8, Settings Cleanup & Library UI Polish** — Added NVIDIA Nemotron 3 Ultra to Neural Backbone, OpenRouter, and NIM failover cascades. |
| **v3.5.0** | **Auto-Updater Seamless Relaunch, Installer Elevation, and Stale Cache Fixes** — Fixed auto-update restart deadlock, elevated silent install with auto-relaunch, and resolved stale directUpdateInfo cache. |
| **v3.4.9** | **Restored Discover from Web, Manage Nodes, and Fixed Library Unresponsiveness** — Restored persistent Discover from Web and Manage Nodes actions on Library header |
| **v3.4.8** | **Fixed launcher icons and cleaned CSS warnings** — Fixed launcher icons and cleaned CSS warnings. |
| **v3.4.7** | **Fixed launcher icons and cleaned CSS warnings** — Fixed launcher icons and cleaned CSS warnings. |
| **v3.4.6** | **Library Features Restoration, Official Launcher Logos & Scanner Resilience** — Restored official vector launcher logos for EA App, Epic Games, Xbox, Battle.net, PlayStation, and Ubisoft Connect |
| **v3.4.5** | **Distributed Fleet Scan Fixes, Real Host Telemetry & Catalog Asset Resilience** — Fixed 0 Games 0 B Storage issue with smart cache fallback to master database for Clerk users |
| **v3.4.4** | **NodeSync Lock Fix, Post-Update Clerk Auth Stability & Image Fallbacks** — Resolved NodeSync background daemon _reg_lock AttributeError in LibraryNodeService |
| **v3.4.3** | **Distributed Fleet Command & Node Management** — Enabled full local host node discovery and real-time disk storage metrics. |
| **v3.4.2** | **Multi-Launcher Support, Omni-Search & Dynamic AI Resolver** — Added EA App, Ubisoft Connect, PlayStation PC, Rockstar Games, and Battle.net launcher support. |
| **v3.4.1** | **Fix OpenCV in-memory loader and enable Gaming Readiness assessment system** — Implement zero-disk in-memory fallback loader for OpenCV to prevent missing config crashes on read-only installations. |
| **v3.4.0** | **Upgrade Discover with Live Steam, Epic, GOG, Xbox Game Pass & Breaking News Intelligence** — Upgrade Discover with Live Steam, Epic, GOG, Xbox Game Pass & Breaking News Intelligence. |
| **v3.3.9** | **Fix telemetry scanner bridge state and enable native 1-click node registration** — Fix telemetry scanner bridge state and enable native 1-click node registration. |
| **v3.3.8** | **Fixes some issue and bug of server update .Also fix the setup app** — Fixes some issue and bug of server update .Also fix the setup app. |
| **v3.3.7** | **Fixes some issue and bug of server** — Fixes some issue and bug of server. |
| **v3.3.6** | **Fix Supabase password URL decode for pooler connection** — Fix Supabase password URL decode for pooler connection. |
| **v3.3.5** | **Fix update installer: kill running processes before file extraction to prevent app freeze and OpenCV errors** — Fix update installer: kill running processes before file extraction to prevent app freeze and OpenCV errors. |
| **v3.3.4** | **Fix Supabase password URL decode for pooler connection** — Fix Supabase password URL decode for pooler connection. |
| **v3.3.3** | **Fixes some issue and bug of server** — Fixes some issue and bug of server. |
| **v3.3.2** | **Unified Supabase Architecture, Redis Caching Cascade & Weekly Intelligence Pipeline** — Removed Neon dependency and established Supabase PostgreSQL as single source of truth. |
| **v3.3.1** | **Multi-Cloud High Availability & Instant Zero-Lag Startup Architecture** — Added multi-tier cloud failover topology supporting Supabase (Tier 1), Neon Serverless PostgreSQL (Tier 2), and Local SQLite NVMe replica (Tier 3) |
| **v3.3.0** | **Ecosystem Optimization, Multi-Node Architecture & Dynamic Deduplication** — Added Win32 working set RAM compaction (EmptyWorkingSet) dropping idle background memory to ~40-60 MB during gameplay |
| **v3.2.9** | **Telemetry & Rollback Subsystem Reliability Hardening** — The Telemetry & Rollback Subsystem Reliability Hardening update enhances system stability and accuracy by addressing various reliability and performance issues. |
| **v3.2.8** | **OpenCV Resilience & Pipeline Stability Hardening** — Hardened all backend vision modules against OpenCV load failures with try/except guards and NumPy/PIL fallbacks |
| **v3.2.7** | **Distributed Server Agent and Vision Connection Integration** — Connected Agent and Vision UI pages to the central distributed library server with live node telemetry updates |
| **v3.2.6** | **OpenCV Loader & Supabase Metadata Enrichment Fixes** — This release addresses critical issues with OpenCV loader and Supabase metadata enrichment, while enhancing AI classifier reliability. |
| **v3.2.5** | **Distributed Cluster Architecture & Multi-Tenant User Isolation** — Implemented high-performance distributed cluster architecture with Load Balancer and multi-instance microservices |
| **v3.2.4** | **OpenCV Config Loader & PyInstaller Backend Fixes** — Resolved OpenCV cv2 config loader missing module errors in PyInstaller backend packaging |
| **v3.3.0** | **Distributed Game Library Server & Web Discovery Engine** — Implemented a multi-machine stateless server architecture with active heartbeats, Steam/Epic/GOG launcher crawlers, and Gemini Flash tag classifications. |
| **v3.2.4** | **OpenCV Config Loader & PyInstaller Backend Fixes** — This release resolves OpenCV configuration loader issues and improves PyInstaller backend packaging for Mission Control. |
| **v3.2.3** | **Fix First-Launch Setup Loading & Backend Process Startup Loop** — This release resolves critical issues with the first-launch setup and backend process startup loop, ensuring a stable and efficient user experience. |
| **v3.2.3** | **Fix OpenCV config loader missing configuration in PyInstaller backend packaging** — Improved PyInstaller backend packaging for OpenCV and RapidOCR components. |
| **v3.2.2** | **AI Support Assistant, Community Benchmarks & Live Telemetry Reporting** — Implemented comprehensive multi-tier AI support chatbot system with conversational assistance and model failovers |
| **v3.2.1** | **Library Scanner Sanitation & Steam Container Optimization** — Enhance the library scanner's accuracy and efficiency with improved steam container handling and automated game discovery. |
| **v3.2.1** | **Library Scanner Sanitation & Steam Container Optimization** — Resolved Steam library container false-positives by filtering out steamapps directory entries |
| **v3.2.0** | **Dynamic Game Root Resolution & Subfolder Optimization** — v3.2.0 enhances game management with dynamic root resolution, subfolder optimization, and improved executable analysis. |
| **v3.1.9** | **Universal Game Scanner & Dynamic Binary Title Resolution** — Enhance game title extraction and management for improved user experience. |
| **v3.1.8** | **Direct GitHub Releases In-App Updater Fallback & Elevated Offline Rollback** — Added direct GitHub Releases API fallback to Electron autoUpdater for seamless in-app downloads, and refactored automated offline rollback with robocopy retry loops and automatic UAC elevation escalation. |
| **v3.1.7** | **Multi-Vendor GPU Support & Unified GPU Tuning** — Added AMD & Intel GPU detection, Groq GPT OSS 120B/Qwen 3.6 models, and unified GPU power optimizer. |
| **v3.1.6** | **Alienware CPU Thermal Fix** — Fixed AWCC WMI sensor mapping & eliminated delayed telemetry readings. |
| **v3.1.5** | **Multi-Platform Linux Release** — Universal `.AppImage`, `.deb`, `.rpm`, `.tar.gz` packages + OS-dependent download router. |
| **v3.1.4** | **Mission Control UI Overhaul** — Premium glassmorphism, neural glow backgrounds, and Lucide icons. |
| **v3.1.3** | **Hybrid Connectivity** — Intelligent offline/online switching with Neural Lite local reasoning fallback. |
| **v3.1.2** | **Gaming Web Search Engine** — Free multi-source integration (Wikipedia, RAWG.io, SteamSpy, DuckDuckGo). |
| **v3.1.1** | **Auto Model Router** — Task-based NIM model selection (tactical, strategic, vision multi-modal). |
| **v3.1.0** | **Click-to-Record Hotkey Manager** — Live visual key combination recorder without manual config edits. |
| **v3.0.9** | **CPU Thermal Fallback Chain** — Multi-stage WMI → CIM → LibreHardwareMonitor sensor polling. |
| **v3.0.8** | **Voice Profile System** — Dynamic male/female profiles powered by ElevenLabs + Google TTS + SAPI5. |
| **v3.0.7** | **Zero-Waste TensorRT Vision Engine** — Sub-5ms YOLOv8 screen inference with 0 MB PyTorch VRAM overhead. |

---

## 📈 Roadmap Status

| Phase | Description | Status |
|---|---|---|
| 1–10 | Vision, capture, pipeline, multi-mode brain, memory, input, NVIDIA, TensorRT, Blackwell | ✅ Done |
| 11 | System & Hardware Dashboard + Full Settings | ✅ Done |
| 12 | In-App Auto-Update System | ✅ Done |
| 13 | Agentic AI Assistant (G-Assist interface) | ✅ Done |
| 14 | NVIDIA NIM full reasoning integration | ✅ Done |
| 15 | Autonomous co-pilot (input control) | ✅ Done |
| 16 | Multi-model pipeline optimization | ✅ Done |
| 17 | Multi-modal vision (VLM) | ✅ Done |
| 18 | Adaptive Agent Personalities | ✅ Done |
| 19 | High-Reliability Voice Engine | ✅ Done |
| 20 | Autonomous Gameplay + Safety Lab | ✅ Done |
| 21 | Gaming Web Search Intelligence | ✅ Done |
| 22 | Hotkey Recorder + Auto Model Routing | ✅ Done |
| 23 | Multi-Platform Packaging & Linux Downloads | ✅ Done |
| **24** | **Distributed Game Library & Web Discovery** | ✅ **Done** |
| **25** | **Open Knowledge Format (OKF) & Resilient RAG Engine** ([`OKF.md`](./OKF.md)) | ✅ **Done** |

---

*Last Updated: 02/01/2027*

