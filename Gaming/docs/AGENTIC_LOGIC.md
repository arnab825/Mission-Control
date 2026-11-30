---
title: "Agentic AI Controller & Structured Function Calling"
category: "Core Logic"
badge: "Agentic Suite"
badgeColor: "text-neon-green"
excerpt: "Multi-stage agentic reasoning engine featuring 15 native structured tools, NVIDIA NIM function calling, interactive Action Cards, and autonomous game mode optimization."
---

# 🤖 Agentic AI Logic & Structured Function Calling Engine

The **Mission Control Agentic AI Architecture** translates natural language conversation, real-time screen perception (VLM/OCR), and host telemetry into deterministic hardware and OS actions through an expanded, enterprise-grade function calling pipeline.

---

## 🏗️ Intelligence & Reasoning Architecture

```mermaid
graph TD
    %% Source Inputs
    subgraph Perception_Layer [Perception & Telemetry Layer]
        A["Screen Capture (DXGI)"] -->|VLM / OCR| B["Scene & HUD Understanding"]
        C["Library Scanner"] -->|Local & Distributed| D["Installed Games & ROMs"]
        E["Hardware Sensors (NVML / WMI)"] -->|Metrics| F["Hardware & Thermal State"]
        MUX["GPU Hardware Probe"] -->|Direct / Hybrid| MUXState["MUX Switch Topology"]
    end

    %% Reasoning Center
    subgraph Neural_Brain [Neural Reasoning Core]
        B & D & F & MUXState --> G{"Agentic Mode Enabled?"}
        G -->|Passive Advice| H["Conversational Insights Only"]
        G -->|Active Agentic| I["Autonomous Decider & Planner"]
        I -->|RAG Knowledge| J["Local Game Walkthroughs & Mechanics"]
        I --> K["NVIDIA NIM Tool Call Selector"]
    end

    %% Action Output
    subgraph Tool_Suite [Expanded 15-Tool Agentic Suite]
        K --> T1["System Optimizer (5-Stage Game Mode)"]
        K --> T2["Thermal Management (Extreme / Turbo / Quiet)"]
        K --> T3["Standby Memory Purge (RAM Reclamation)"]
        K --> T4["GPU MUX State Verification"]
        K --> T5["Emulation & ROM Library Indexing"]
        K --> T6["Linux Wine & Proton Runner Config"]
        K --> T7["Benchmark Telemetry Session"]
        K --> T8["In-App Page Navigation"]
        K --> T9["Local RAG Game Knowledge Query"]
        K --> T10["Dynamic VRAM Reallocation"]
        K --> T11["Windows HDR Display Profiles"]
        K --> T12["Real-Time Hardware Telemetry"]
        K --> T13["Distributed Fleet Node Installations"]
        K --> T14["YOLO Vision Canvas Region Config"]
        K --> T15["System & Wine Crash Log Diagnosis"]
    end

    %% Execution Interlock
    subgraph Execution_Control [Dual-Execution Model]
        T1 & T2 & T3 & T4 & T5 & T6 & T7 & T8 & T9 & T10 & T11 & T12 & T13 & T14 & T15 --> Mode{"Execution Mode"}
        Mode -->|Observing Mode| Card["Interactive In-Chat Action Card<br/>[Execute Now] [Cancel] + 5s Timer"]
        Mode -->|Autonomous Mode| Auto["Instant Non-Blocking Execution<br/>(Background Worker Thread)"]
    end
```

---

## 🛠️ The Expanded 15-Tool Agentic Suite

All tools implement strict JSON Schema typing compatible with **OpenAI Tool Calling** and **NVIDIA NIM Structured Output** standards:

| Tool Identifier | Scope | Parameters | Description |
| :--- | :--- | :--- | :--- |
| `execute_system_optimization` | System | `mode`: `"balanced" \| "performance" \| "ultra"`, `target_pid?`: `int` | Executes the 5-stage gaming optimization pipeline (CPU core pinning, process priority boost, timer resolution hook, and I/O elevation). |
| `manage_thermal_mode` | Hardware | `profile`: `"extreme" \| "turbo" \| "balanced" \| "quiet"` | Adjusts host fan curves, thermal power limits (TGP/TDP), and acoustic profiles. |
| `purge_standby_memory` | Memory | `aggressive?`: `bool` | Evicts unreferenced standby cache memory via Windows `EmptyWorkingSet()` and OS page-trimming, eliminating game stutters. |
| `verify_gpu_mux_state` | Hardware | `force_probe?`: `bool` | Probes laptop/desktop display multiplexer to detect Discrete GPU (dGPU) Direct Routing vs Hybrid Optimus mode. |
| `index_emulation_library` | Emulation | `custom_path?`: `string`, `rescan_all?`: `bool` | Discovers 17+ emulators, re-indexes ROM folders, and aggregates multi-disc games into single library cards. |
| `manage_wine_runner` | Linux / Wine | `game_id`: `string`, `runner`: `string`, `enable_dxvk?`: `bool` | Configures sandboxed `WINEPREFIX`, DXVK 2.4+ / VKD3D translation layer, and GE-Proton versions per game. |
| `run_benchmark_session` | Telemetry | `duration_secs`: `int`, `game_name?`: `string` | Initiates high-resolution frametime logging, recording Average FPS, 1% Lows, 0.1% Lows, and GPU thermals. |
| `navigate_app_page` | UI / Client | `page`: `"dashboard" \| "library" \| "agent" \| "lab" \| "vision" \| "readiness" \| "updates" \| "settings"` | Dispatches immediate frontend client route navigation. |
| `query_game_knowledge` | Intelligence | `query`: `string`, `game_context?`: `string` | Queries local hybrid BM25 + dense vector RAG knowledge base for boss tactics, quest walkthroughs, and mechanics. |
| `adjust_vram_allocation` | Memory | `target_headroom_mb`: `int` | Dynamically throttles background vision pipelines and releases texture pools to prevent out-of-VRAM crashes. |
| `toggle_hdr_profile` | Display | `enable`: `bool`, `peak_nits?`: `int` | Adjusts Windows Advanced Color / HDR state and calibrates display tonemapping curves. |
| `get_system_telemetry` | Hardware | `include_temps?`: `bool`, `include_clocks?`: `bool` | Returns instantaneous GPU Core/VRAM clocks, temperatures, fan RPM, and CPU load. |
| `manage_game_installations`| Fleet | `game_title`: `string`, `action`: `"list" \| "verify"` | Resolves multi-node installation paths, disk sizes, and online node health across the distributed fleet. |
| `configure_vision_region` | Vision | `preset`: `"fullscreen" \| "center_hud" \| "minimap_tr" \| "subtitles"` | Re-configures the YOLO vision marquee crop area for targeted visual HUD tracking. |
| `diagnose_crash_log` | Diagnostics| `log_source`: `"event_viewer" \| "wine" \| "dxdiag"`, `lines?`: `int` | Parses recent crash traces, unhandled exceptions, and missing DLL errors with automated remediation steps. |

---

## 🎛️ Dual-Mode Action Cards & Safety Interlock

To guarantee user safety and transparency during autonomous operations, Mission Control features a **Dual-Mode Execution Architecture**:

```mermaid
sequenceDiagram
    autonumber
    actor User as Player / User
    participant Chat as Agent Chat Interface
    participant NIM as NVIDIA NIM (LLM Core)
    participant Dispatcher as Agentic Command Dispatcher
    participant Core as System / Hardware Core

    User->>Chat: "My game feels stuttery, clean up my RAM and optimize my system"
    Chat->>NIM: Send prompt + System Telemetry + 15 Tool Schemas
    NIM-->>Chat: Structured Tool Call: purge_standby_memory + execute_system_optimization
    
    alt Observing Mode (Safety-First)
        Chat->>Chat: Render Interactive Action Card with 5s Safety Countdown
        Note over Chat: Card shows parameters: mode='ultra', aggressive=true
        opt User clicks [Execute Now] or Timer Reaches 0s
            Chat->>Dispatcher: Confirm execution
            Dispatcher->>Core: Trigger working set flush & 5-stage game mode
            Core-->>Chat: Execution success telemetry (e.g., '1,840 MB RAM reclaimed')
            Chat->>User: Display success badge & updated telemetry
        end
        opt User clicks [Cancel]
            Chat->>Dispatcher: Abort execution
            Chat->>User: Action canceled by user
        end
    else Autonomous Direct Mode (Unattended)
        Chat->>Dispatcher: Immediate dispatch
        Dispatcher->>Core: Execute system actions in background thread
        Core-->>Chat: Telemetry response
        Chat->>User: Provide actionable completion summary
    end
```

### Action Card Features
- **Visual Argument Inspection**: Displays parsed JSON arguments in readable tactical badges.
- **5-Second Countdown Timer**: Allows automated execution while giving the player a clear window to intervene.
- **Instant Abort Control**: Clicking **Cancel** clears the pending execution pipeline immediately.
- **State Feedback**: Transitions into an emerald success badge or crimson error banner with retry diagnostics.

---

## 🧠 NVIDIA NIM Streaming Function Calling Integration

Mission Control interfaces with hosted or local NVIDIA NIM microservices (e.g. `meta/llama-3.3-70b-instruct`, `mistralai/mixtral-8x22b-instruct`) using SSE streaming:

```python
# Streaming OpenAI / NIM Tool Call Parsing (Backend Core)
for chunk in response:
    delta = chunk.choices[0].delta
    if delta.tool_calls:
        for tool_call in delta.tool_calls:
            index = tool_call.index
            if index not in accumulated_tools:
                accumulated_tools[index] = {
                    "name": tool_call.function.name,
                    "arguments": ""
                }
            if tool_call.function.arguments:
                accumulated_tools[index]["arguments"] += tool_call.function.arguments
```

When inference concludes, the accumulated JSON arguments are parsed against strict Pydantic schemas and dispatched through `AgentCommandHandler`.
