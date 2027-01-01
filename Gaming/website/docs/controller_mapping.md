---
title: "Controller & Gamepad Input Mapping"
category: "Core Logic"
badge: "Input Engine"
badgeColor: "text-neon-green"
excerpt: "Complete guide to Mission Control's console-aware controller detection, dynamic glyphs, battery telemetry, trigger curves, per-game profiles, DualSense USB HID readiness, use cases, and roadmap."
---

# Controller & Gamepad Input Mapping

*Console-Aware Detection, Live Telemetry, Trigger Tuning, Per-Game Profiles & Roadmap*

![Controller Mapping Diagram](/images/controller_mapping.png)

> [!NOTE]
> Mission Control combines the browser Gamepad API with a native Python input backend (`XInput`, `pygame-ce`, and `hidapi`) to detect connected controllers, identify their console family and connection type (`USB`, `Bluetooth`, or `Wireless`), and sync settings in real time.

---

## Key Features (Shipped in v4.3.0)

1. **Console-Aware Detection & Dynamic Glyphs**:
   - Automatically identifies **Xbox**, **PlayStation (DualSense / DualShock 4)**, **Nintendo Switch (Pro / Joy-Con)**, and **Steam Deck** controllers.
   - Displays matching button icons (`A B X Y`, `✕ ○ □ △`, `B A Y X`) and swaps the live SVG diagram layout (symmetrical bottom sticks + touchpad for PlayStation vs offset sticks for Xbox/Switch).
   - **Confirm Button Mode**: Choose **Automatic** (East on Nintendo, South on Xbox/PlayStation) or override manually to South or East.
2. **5 Context Mode Views**:
   - **In a game**: Shortcuts active while playing (`L3 + R3`, screenshot, volume, AI macros).
   - **Outside games**: Library navigation, search, page switching, and game launch actions.
   - **On the desktop**: Optional D-pad movement, right-stick pointer, and trigger clicks outside console mode.
   - **Overlay open**: Controls scoped to the Mission Control HUD overlay.
   - **Console mode**: Fullscreen couch/handheld navigation rules.
3. **Real-Time Battery Telemetry**:
   - Reads live battery status on Windows via `XInputGetBatteryInformation` (`Wired`, `Full`, `Medium`, `Low`, or `Empty`).
4. **Analog Stick Deadzone & Drift Calibration**:
   - Configurable stick deadzone (`5%`–`35%`) plus one-click **Calibrate** to zero out resting stick offset without restarting your game.
5. **Trigger Deadzone & Hair-Trigger Curves (`LT/RT` & `L2/R2`)**:
   - Choose between **Linear**, **Hair Trigger** (instant actuation for shooters), and **Smooth** response curves with a configurable trigger deadzone (`0%`–`40%`) and live 60Hz output bars.
6. **Per-Game Controller Profiles**:
   - Assign `Auto`, `Xbox`, `PlayStation`, `Nintendo`, or `Steam Deck` glyph layouts per game directly from your detected library using an icon-assisted dropdown.
7. **DualSense USB Speaker & Adaptive Trigger Readiness**:
   - Checks native USB HID availability (`hidapi`) in the backend and displays a clear **Ready** or **Unavailable** status badge for direct DualSense USB features.
8. **1-Click Pad Shortcut & Custom Feature Bindings**:
   - Jump directly to **Settings → Controller** from the **Pad** button in the top titlebar.
   - Rebind Mission Control actions (`Boost`, `Voice AI`, `Tactical HUD Recon`, `Story Skip Assist`, `Toggle Overlay`) to any controller button.

---

## Supported Controller Architectures

| Controller Family | Detection Method | Battery Readout | Vibration / Haptics | Special Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **Xbox Wireless / Elite** | XInput & Gamepad API | ✅ Live (`XInputGetBatteryInformation`) | Dual Impulse Motors | Guide button, 3.5mm headset audio, LT/RT impulse triggers |
| **PlayStation DualSense / DS4** | Gamepad API, `pygame-ce` & `hidapi` | Via USB/HID | Dual Actuators | Touchpad SVG layout, gyro hardware, USB HID readiness |
| **Nintendo Switch Pro / Joy-Con** | Gamepad API & `pygame-ce` | Via system HID | HD Rumble | Auto-swapped East confirm button (`A` on right) |
| **Steam Deck / Handheld PCs** | Gamepad API & XInput | System battery | Dual motors | D-pad + A/B library navigation, `LB/RB` tab cycling |
| **Generic DirectInput** | `pygame-ce` / Gamepad API | — | Single/Dual fallback | Auto-mapped standard layout |

---

## Real-World Use Cases

### 1. Competitive FPS & Shooter Players
- **Goal**: Faster trigger response and consistent aim without accidental presses.
- **How to use it**: Switch Trigger Curve to **Hair Trigger** with a small deadzone (`5%`–`8%`). Verify instant actuation on the live 60Hz `LT/RT` output bars before queuing into a match.

### 2. Handheld PC & Couch-TV Gaming (ROG Ally, Legion Go, Steam Deck)
- **Goal**: Browse, search, and launch games without reaching for a mouse or keyboard.
- **How to use it**: Use D-pad/left stick to move focus in **Library**, **A** (or **B** on Nintendo) to launch, **Y** to search, **LB/RB** to switch tabs, and **L3 + R3** to toggle the HUD overlay.

### 3. Mixed-Controller Households (Xbox + PlayStation + Switch)
- **Goal**: Eliminate confusing button prompts when switching between controllers.
- **How to use it**: Leave **Buttons drawn as** and **Confirm button** on **Automatic**. Mission Control swaps glyphs and confirm/back positions automatically—no manual rebinding required.

### 4. Per-Game Layout Consistency (Emulators, Ports & PC Games)
- **Goal**: Keep Nintendo button layouts for Switch/retro emulators while using Xbox or PlayStation layouts for modern PC titles.
- **How to use it**: Use **Per-Game Controller Profiles** to pin a specific layout (`Xbox`, `PlayStation`, `Nintendo`, `Steam Deck`, or `Auto`) to each title in your library.

### 5. Drift-Prone or Older Controllers
- **Goal**: Play smoothly without unwanted camera drift or ghost movement.
- **How to use it**: Increase the **Analog Stick Deadzone** slider slightly above the drift range, then press **Calibrate** while the sticks are centered to zero out the resting offset.

### 6. Action RPG & Story-Driven Games
- **Goal**: Trigger AI assistance, screenshots, or boost optimizations mid-session without alt-tabbing.
- **How to use it**: Bind **One-Click System Boost** (`LB+RB`), **Voice AI Push-To-Talk** (`DPAD_UP`), **Tactical HUD Recon** (`Y`), or **Story Skip Assist** (`X`) directly in **Custom Feature Shortcuts**.

---

## Controller System Roadmap

| Milestone | Status | Details |
| :--- | :---: | :--- |
| **Console-Aware Detection & Glyphs** | ✅ Shipped | Auto-detects Xbox, PlayStation, Nintendo, and Steam Deck with USB/Bluetooth tags and 5 context views. |
| **Live Battery & Trigger Curves** | ✅ Shipped | Windows `XInputGetBatteryInformation`, `Linear` / `Hair Trigger` / `Smooth` curves, live 60Hz LT/RT bars, and stick drift calibration. |
| **Per-Game Controller Profiles** | ✅ Shipped | Icon-assisted dropdown per title persisted to the backend configuration. |
| **DualSense USB HID Foundation** | ✅ Shipped | Native `hidapi` backend installed with live Ready/Unavailable status reporting. |
| **DualSense Adaptive Trigger & Speaker Modes** | 🔵 Planned | Direct USB HID presets for trigger tension, resistance curves, and built-in DualSense speaker audio cues. |
| **Full Gyro Motion Calibration & Remapping** | 🔵 Planned | Dedicated gyroscope deadzone, sensitivity curves, and gyro-to-mouse aiming for DualSense, Switch Pro, and handheld PCs. |
| **Cloud Sync for Controller Profiles** | 🔵 Planned | Sync custom bindings, trigger curves, and per-game layouts across PC, handheld, and couch setups. |

---

## Backend Integration — `input_manager.py`

The Python backend polls connected devices, reads XInput battery state, checks `hidapi` availability, and persists controller settings through `get_controller_config` and `save_controller_mappings`:

```python
# System IPC handler for controller vibration
from control.input_manager import input_manager

# Trigger haptic impulse feedback (0.0 to 1.0 intensity)
input_manager.trigger_rumble(left_motor=0.8, right_motor=0.5, duration_ms=300)
```

> [!TIP]
> Open **Settings → Controller** (or click the **Pad** shortcut in the top titlebar) to test rumble, calibrate sticks, tune trigger curves, and assign per-game controller profiles.
