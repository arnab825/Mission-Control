"use client";

import { useState } from "react";
import { CheckCircle2, Clock, Sparkles, Layers } from "lucide-react";

type RoadmapStatus = "shipped" | "in_progress" | "planned";

interface RoadmapItem {
  id: string;
  title: string;
  description: string;
  category: "Performance" | "Launcher" | "Platform" | "UI/UX" | "Controller";
  status: RoadmapStatus;
}

const ROADMAP_ITEMS: RoadmapItem[] = [
  {
    id: "resumable-updater",
    title: "Steam-Style Resumable Updater",
    description: "Persistent .part downloads with HTTP Range resume across app restarts.",
    category: "Platform",
    status: "shipped",
  },
  {
    id: "vendor-presets",
    title: "Vendor-Adaptive GPU Presets",
    description: "Automatic NVIDIA RTX, AMD Radeon, and Intel Arc preset profiles.",
    category: "Performance",
    status: "shipped",
  },
  {
    id: "zero-idle-capture",
    title: "Zero-Idle-Capture Power Fix",
    description: "Pauses DXGI screen capture when no game is active to keep fans silent.",
    category: "Performance",
    status: "shipped",
  },
  {
    id: "controller-detection",
    title: "Console-Aware Controller Detection & Glyphs",
    description: "Auto-detects Xbox, PlayStation DualSense, Nintendo Switch, and Steam Deck with dynamic button glyphs, USB/Bluetooth status, and 5 context modes.",
    category: "Controller",
    status: "shipped",
  },
  {
    id: "controller-battery-triggers",
    title: "Live Battery, Trigger Curves & Calibration",
    description: "Real-time XInput battery indicator, LT/RT deadzone & hair-trigger curves, resting stick drift calibration, and DualSense USB HID readiness.",
    category: "Controller",
    status: "shipped",
  },
  {
    id: "controller-per-game",
    title: "Per-Game Controller Profiles & Handheld Nav",
    description: "Assign custom console layouts per game, navigate the library with D-pad/A/B, and jump straight to settings via the 1-click Pad button.",
    category: "Controller",
    status: "shipped",
  },
  {
    id: "per-game-profiles",
    title: "Per-Game Power & Launch Profiles",
    description: "Auto-apply GPU power limit, power plan, and custom flags per game.",
    category: "Performance",
    status: "in_progress",
  },
  {
    id: "auto-pause-gaming",
    title: "Auto-Pause Updates While Gaming",
    description: "Automatically pause background downloads mid-match and resume on exit.",
    category: "Platform",
    status: "in_progress",
  },
  {
    id: "verify-install",
    title: "Pre-Launch Verify Install",
    description: "Check executable and runtime dependencies before launching standalone games.",
    category: "Launcher",
    status: "in_progress",
  },
  {
    id: "playtime-tracker",
    title: "Playtime Tracking & Recently Played",
    description: "Unified session playtime across Steam, Epic, GOG, Repacks, and Emulators.",
    category: "Launcher",
    status: "planned",
  },
  {
    id: "corner-hud",
    title: "Minimal Corner FPS & Latency HUD",
    description: "Lightweight toggleable overlay for FPS, 1% lows, thermals, and latency.",
    category: "UI/UX",
    status: "planned",
  },
  {
    id: "dualsense-hid-modes",
    title: "DualSense Adaptive Trigger & Speaker Modes",
    description: "Direct USB HID presets for trigger tension, resistance curves, and built-in DualSense speaker audio cues.",
    category: "Controller",
    status: "planned",
  },
  {
    id: "gyro-aim-remapping",
    title: "Full Gyro Motion Calibration & Remapping",
    description: "Dedicated gyroscope deadzone, sensitivity curves, and gyro-to-mouse aiming for DualSense, Switch Pro, and handheld PCs.",
    category: "Controller",
    status: "planned",
  },
  {
    id: "cloud-controller-profiles",
    title: "Cloud Sync for Controller Profiles",
    description: "Sync custom button bindings, trigger curves, and per-game layouts seamlessly across PC, handheld, and couch setups.",
    category: "Controller",
    status: "planned",
  },
];

const STATUS_META: Record<RoadmapStatus, { label: string; badgeClass: string; icon: React.ElementType }> = {
  shipped: {
    label: "Shipped",
    badgeClass: "bg-neon-green/15 text-neon-green border-neon-green/30",
    icon: CheckCircle2,
  },
  in_progress: {
    label: "In Progress",
    badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    icon: Clock,
  },
  planned: {
    label: "Planned",
    badgeClass: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    icon: Sparkles,
  },
};

export default function PublicRoadmap() {
  const [filter, setFilter] = useState<"all" | RoadmapStatus>("all");

  const filtered = filter === "all" ? ROADMAP_ITEMS : ROADMAP_ITEMS.filter((item) => item.status === filter);

  return (
    <section className="w-full rounded-3xl bg-white/[0.02] border border-white/10 p-6 sm:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-neon-green">
            <Layers className="w-4 h-4" />
            <span>Public Product Roadmap</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
            What&apos;s Shipped &amp; What&apos;s Next
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {(["all", "shipped", "in_progress", "planned"] as const).map((tab) => {
            const active = filter === tab;
            const label = tab === "all" ? "All" : STATUS_META[tab].label;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider border transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-neon-green/15 border-neon-green/40 text-neon-green"
                    : "bg-white/5 border-white/10 text-gray-400 hover:text-white hover:bg-white/10"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {filtered.map((item) => {
          const meta = STATUS_META[item.status];
          const Icon = meta.icon;
          return (
            <div
              key={item.id}
              className="p-4 rounded-2xl bg-black/35 border border-white/8 hover:border-white/15 transition-all flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-sm font-bold text-white leading-snug">{item.title}</h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border whitespace-nowrap shrink-0 ${meta.badgeClass}`}
                >
                  <Icon className="w-3 h-3" />
                  {meta.label}
                </span>
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">{item.description}</p>
              <div className="text-[10px] font-mono uppercase tracking-widest text-gray-500">
                {item.category}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
