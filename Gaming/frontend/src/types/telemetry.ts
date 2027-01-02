import type { AppConfig } from './config';

export interface TelemetryState {
  // Game & Scene Info
  health: number;
  is_low_health: boolean;
  detections_count: number;
  detections: any[];
  scene_type: string;
  scene_confidence: number;
  dialogue_text: string;
  quest_texts: string[];
  
  // Hardware Metrics (Real-time)
  fps: number;
  capture_fps: number;
  vision_fps: number;
  /** Min average FPS recorded over the session (C++ QPC layer) */
  min_avg_fps?: number;
  /** Max average FPS recorded over the session (C++ QPC layer) */
  max_avg_fps?: number;
  /** Absolute min FPS recorded over the session (C++ QPC layer) */
  min_fps?: number;
  /** Absolute max FPS recorded over the session (C++ QPC layer) */
  max_fps?: number;
  /** 1% lows: average FPS of the slowest 1% of frames (C++ QPC layer) */
  one_percent_low?: number;
  /** Array of recent frametimes in ms */
  frametimes?: number[];
  vision_profiling?: {
    pre: number;
    inference: number;
    post: number;
  };
  cpu_pct: number;
  cpu_temp: number;
  cpu_freq: number;
  cpu_max_freq?: number;
  cpu_power_w?: number;
  mem_pct: number;
  mem_used_gb?: number;
  mem_total_gb?: number;
  ram_speed?: string;
  gpu_metrics: {
    /** GPU utilization percentage (0-100) */
    utilization?: number;
    /** @deprecated Use `utilization` */
    gpu_util?: number;
    /** GPU temperature in °C */
    temp?: number;
    /** @deprecated Use `temp` */
    temperature?: number;
    /** VRAM used in MB */
    vram_used?: number;
    /** @deprecated Use `vram_used` (MB) */
    vram_used_mb?: number;
    /** Total VRAM in MB */
    vram_total?: number;
    /** @deprecated Use `vram_total` (MB) */
    vram_total_mb?: number;
    fan_speed?: number;
    vram_percent?: number;
    /** GPU core clock in MHz */
    clock_core?: number;
    /** @deprecated Use `clock_core` */
    clock_gpu_mhz?: number;
    /** Memory clock in MHz */
    clock_mem?: number;
    /** @deprecated Use `clock_mem` */
    clock_mem_mhz?: number;
    /** Power draw in watts */
    power_draw?: number;
    /** @deprecated Use `power_draw` */
    power_draw_w?: number;
    power_draw_watts?: number;
    /** Power limit in watts */
    power_limit?: number;
    /** @deprecated Use `power_limit` */
    power_limit_w?: number;
    power_limit_watts?: number;
    /** Hardware TGP ceiling / chassis max power limit in watts */
    power_limit_max?: number;
    /** @deprecated Use `power_limit_max` */
    power_limit_max_w?: number;
    power_limit_max_watts?: number;
    driver_version?: string;
    gpu_name?: string;
    igpu_util?: number;
    igpu_name?: string;
  };
  disk_util?: number; // Added for UI parity
  net_util?: number;  // Network scaling equivalent
  net_speed?: string; // Network throughput String e.g., '14.5 MB/s'

  // Agent State
  agent_status: "standby" | "active" | "analyzing" | "executing";
  agent_intent?: string;
  agent_action?: string;
  agent_response?: string;
  ai_engine_telemetry?: {
    tokens_per_sec?: number;
    latency_ms?: number;
    model?: string;
    streaming?: boolean;
    updated_at?: number;
  };
  voice_prompt?: string;   // last STT transcript — populated by _handle_voice_command
  mic_active?: boolean;    // true when the push-to-toggle STT mic is actively listening
  
  // System State
  is_game_active: boolean;
  is_game_focused: boolean;
  current_game: string | null;
  game_fps?: number;
  game_loading?: boolean;
  system_specs?: SystemSpecs;
  game_minimized: boolean;
  game_library?: any[];
  scanned_games?: any[];
  emulation_state?: EmulationState;
  emulated_games?: any[];
  wine_proton_state?: WineProtonState;
  wine_launch_status?: WineLaunchStatus;
  wine_diagnostic_report?: WineDiagnosticReport;
  wine_proton_error?: string | null;
  config?: AppConfig;
  ai_analytic?: {
    reasoning_tokens: number;
    context_depth: string;
    search_active: boolean;
    mode: string;
  };
  gaming_news?: any[];
  gaming_news_updated_at?: number;
  gpu_tip?: string;
  nvidia_tip?: string;
  perf_score?: number;
  cooling_mode?: "silent" | "balanced" | "max";
  cooling_applied?: boolean;
  neural_status?: {
    tactical_latency: string;
    strategic_latency: string;
    vlm_status: string;
    model_active: string;
  };
  version?: string;
  is_frozen?: boolean;
  update_state?: any;
  update_install_state?: any;
  changelogs?: any;
  patches_sync?: any;
  annotated_frame?: string;
  vision_manual_override?: boolean;
  installed_models?: Record<string, boolean>;
  model_download_status?: {
    model_id: string;
    status: 'downloading' | 'success' | 'error';
    progress_pct?: number;
    downloaded_mb?: string;
    total_mb?: string;
    speed_mbps?: string;
    message?: string;
  };
  suggested_session_title?: {
    id: string;
    title: string;
  };
  launch_status?: any;
  connected_controllers?: Array<{ name: string; type: string; index: number }>;
  controller_bindings?: Record<string, string>;
  controller_deadzone?: number;
  scan_state?: {
    progress: number;
    status: string;
    is_running: boolean;
    is_background?: boolean;
  };
  chat_sessions?: {
    id: string;
    title: string;
    time: string;
    preview: string;
  }[];
  chat_history?: {
    sessionId: string;
    messages: any[];
  };
  active_chat_session_id?: string;
  session_history?: any[];

  // Preset Optimizer
  preset_optimizer?: PresetOptimizerState;

  // AI Performance Advisor
  advisor_recommendations?: AdvisorRecommendation[];
  yolo_supported?: boolean;
  active_user_id?: string;
  account_sync?: {
    userId?: string;
    email?: string;
    provider?: string;
    username?: string;
    synced?: boolean;
  };
  user_accounts?: any[];
  benchmark_summary?: BenchmarkSummary;
  benchmark_recording?: boolean;

  // Gameplay Video Recording & Highlights
  recording_state?: {
    is_recording: boolean;
    duration_secs: number;
    file_path?: string;
    file_name?: string;
    fps?: number;
    encoder?: string;
    buffer_active?: boolean;
    buffer_seconds?: number;
    buffer_frames?: number;
    save_dir?: string;
  };
  recordings_list?: Array<{
    file_name: string;
    file_path: string;
    size_mb: number;
    created_at: number;
    is_highlight?: boolean;
  }>;
  highlight_saved?: {
    success: boolean;
    file_name?: string;
    file_path?: string;
    duration_secs?: number;
    frame_count?: number;
    status?: string;
    error?: string;
  };

  // Screenshots
  latest_screenshot?: {
    success: boolean;
    file_name?: string;
    file_path?: string;
    size_kb?: number;
    created_at?: number;
    preview?: string;
    width?: number;
    height?: number;
    error?: string;
  };
  screenshots_list?: Array<{
    file_name: string;
    file_path: string;
    size_kb: number;
    created_at: number;
    preview?: string;
  }>;
  active_screenshot_view?: {
    success: boolean;
    file_name?: string;
    file_path?: string;
    size_kb?: number;
    created_at?: number;
    width?: number;
    height?: number;
    data_url?: string;
    error?: string;
  };

  // Vision Pipeline Enhancements
  capture_region?: {
    left: number;
    top: number;
    width: number;
    height: number;
  } | null;
  vision_degradation?: {
    active: boolean;
    capture_fps: number;
    vision_fps: number;
    target_capture_fps: number;
    target_vision_fps: number;
    message: string;
    suggestions: string[];
  } | null;
  vision_class_filters?: Record<string, number>;
  vision_enabled_classes?: string[] | null;
  vision_heatmap_summary?: {
    total_detections: number;
    grid: number[][];
    width: number;
    height: number;
    max_density?: number;
    hotspots?: Array<{ x: number; y: number; density: number }>;
  } | null;
  ocr_scan_result?: {
    region: string;
    coords?: number[] | null;
    texts: Array<{ text: string; confidence: number; bbox?: any }>;
    timestamp: number;
  } | null;

  // Game Mode & Hardware Guard Enhancements
  game_mode_status?: {
    active: boolean;
    stages?: Array<{ name: string; status: string; details?: string }>;
    freed_ram_mb?: number;
    power_plan?: string;
    timestamp?: string;
  } | null;
  ram_pressure?: {
    is_high: boolean;
    usage_pct: number;
    top_consumers: Array<{ pid: number; name: string; memory_mb: number }>;
  } | null;
  thermal_alert?: {
    active: boolean;
    component: 'GPU' | 'CPU';
    current_temp: number;
    threshold: number;
    suggestion?: string;
  } | null;
  confirmation_required?: {
    text: string;
    delay: number;
    action_id?: string;
  } | null;
  action_log?: Array<{
    id: string;
    timestamp: string;
    action_type: string;
    details: string;
    status: 'executed' | 'cancelled' | 'pending' | 'failed';
  }>;
  crash_analysis?: {
    detected: boolean;
    timestamp?: string;
    summary?: string;
    likely_cause?: string;
    recommendations?: string[];
  } | null;
}

export interface BenchmarkSummary {
  id: string;
  game_title: string;
  timestamp: number;
  duration_seconds: number;
  avg_fps: number;
  one_percent_low: number;
  min_fps: number;
  max_fps: number;
  total_frames: number;
  frametimes: number[];
  cpu_avg_pct?: number;
  gpu_avg_pct?: number;
  cpu_max_temp?: number;
  gpu_max_temp?: number;
  vram_max_mb?: number;
  bottleneck?: 'balanced' | 'cpu' | 'gpu' | 'idle' | string;
  is_fse?: boolean;
}


export interface AdvisorRecommendation {
  id: string;
  title: string;
  description: string;
  reason: string;
  action: string;
  severity: "Informational" | "Recommendation" | "Warning" | "Critical";
  confidence: number;
  category?: string;
}

export type PresetOptimizerStatus =
  | 'ok'
  | 'no_config_found'
  | 'no_game'
  | 'error';

export type PresetOptimizerItemStatus =
  | 'match'
  | 'mismatch'
  | 'optional_mismatch'
  | 'unknown'
  | 'not_supported';

export interface PresetOptimizerItem {
  feature: string;
  label: string;
  status: PresetOptimizerItemStatus;
  required: boolean;
  current_value: string | null;
  required_value: string;
  note: string;
  instruction: string;
  game_supports: boolean;
}

export interface PresetOptimizerState {
  game_title: string;
  preset: string;
  scan_time: number;
  status: PresetOptimizerStatus;
  match_count?: number;
  mismatch_count?: number;
  total_required?: number;
  items: PresetOptimizerItem[];
  error?: string;
}

export interface LogItem {
  timestamp: string;
  level: string;
  message: string;
  source?: string;
}

export interface GpuDeviceInfo {
  index: string;
  name: string;
  vendor: 'NVIDIA' | 'Intel' | 'AMD' | 'Other';
  type: 'discrete' | 'integrated';
  driver_version: string;
  vram_mb: number;
  vram_gb: number;
  is_primary: boolean;
  is_display_active: boolean;
  active_displays: string[];
  clock_core?: number;
  clock_mem?: number;
  power_draw?: number;
  temperature?: number;
}

export interface OemSoftwareSuite {
  id: string;
  name: string;
  brand: string;
  category: 'oem_suite' | 'fan_control' | 'gpu_vendor' | 'system_utility';
  protocol: string;
  modes?: Record<string, string>;
}

export interface MuxSwitchInfo {
  has_mux: boolean;
  has_dgpu?: boolean;
  has_igpu?: boolean;
  current_mode: 'hybrid' | 'discrete' | 'igpu_only' | 'auto';
  effective_mode?: 'hybrid' | 'discrete' | 'igpu_only' | 'auto';
  user_preferred_mode: 'hybrid' | 'discrete' | 'igpu_only' | 'auto';
  display_routing: string;
  latency_mode: 'standard_hybrid' | 'zero_latency_direct' | 'dynamic_switch';
  active_display_gpu: string;
  dgpu_name: string;
  igpu_name: string;
  supports_advanced_optimus?: boolean;
  form_factor?: 'laptop' | 'desktop' | 'handheld_apu';
  architecture_type?: 'hybrid_mux' | 'hybrid_optimus' | 'desktop_direct' | 'apu_unified' | 'integrated_only';
  primary_oem?: OemSoftwareSuite | null;
  installed_oem_suites?: OemSoftwareSuite[];
  brand_vocabulary?: {
    discrete?: string;
    hybrid?: string;
    igpu_only?: string;
    integrated?: string;
    auto?: string;
  };
}

export interface SystemSpecs {
  hardware: {
    cpu: string;
    cores?: number;
    threads?: number;
    gpu: string;
    gpus?: GpuDeviceInfo[];
    mux_switch?: MuxSwitchInfo;
    gpu_capabilities?: {
      brand: 'NVIDIA' | 'AMD' | 'Intel' | 'Other';
      architecture: string;
      max_dlss_quality: 'DLSS 4.5' | 'DLSS 3.5' | 'DLSS 2' | 'None';
      max_dlss_perf: 'DLSS 4' | 'DLSS 3' | 'DLSS 2' | 'None';
      max_fg: '4x' | '2x' | 'None';
      ray_tracing: boolean;
      path_tracing: boolean;
      reflex: boolean;
      tier: 'high' | 'mid' | 'low';
      is_rtx: boolean;
    };
    ram: string;
    storage: string;
    ram_details?: {
      slot: string;
      size: string;
      type: string;
      speed: string;
      manufacturer: string;
      partNumber: string;
      voltage: string;
    }[];
    storage_details?: {
      name: string;
      type: string;
      interface: string;
      size: string;
      serialNumber: string;
      generation: string;
      formFactor: string;
      readSpeed: string;
      writeSpeed: string;
      partitions?: string;
      systemDisk?: string;
      pageFile?: string;
    }[];
  };

  network: {
    name: string;
    speed: string;
    ip?: string;
    mac?: string;
    type?: string;
  } | null;
  wifi?: {
    ssid: string;
    signal: string;
    channel: string;
    protocol: string;
    auth: string;
    adapter: string;
  } | null;
  os_details?: {
    edition: string;
    version: string;
    architecture: string;
  };
  device_specs?: {
    device_name?: string;
    manufacturer?: string;
    model?: string;
    motherboard?: string;
    bios_version?: string;
    bios_date?: string;
  };
  displays: {
    resolution: string;
    refresh: string;
    dpi?: number;
  }[];
  peripherals: {
    name: string;
    type: string;
    status: string;
  }[];
  vram_gb?: number;
  gpus?: GpuDeviceInfo[];
  mux_switch?: MuxSwitchInfo;
}

export interface EmulatorInfo {
  id: string;
  name: string;
  console: string;
  console_slug: string;
  color: string;
  is_installed: boolean;
  exe_path: string;
  custom_exe_path?: string;
  enabled: boolean;
  extensions: string[];
  launch_args_template: string[];
  website?: string;
  cores?: string[];
}

export interface EmulationState {
  emulators: EmulatorInfo[];
  installed_count: number;
  total_supported: number;
  rom_paths: string[];
  emulated_games_count: number;
}

export interface WineRunnerInfo {
  id: string;
  name: string;
  kind: 'proton' | 'wine';
  description: string;
  is_installed: boolean;
  exe_path: string;
  custom_exe_path?: string;
  version: string;
  enabled: boolean;
  supported_on_platform: boolean;
  website?: string;
}

export interface WineGameConfig {
  slug: string;
  game_title: string;
  runner_id: string;
  exe_path: string;
  prefix_path: string;
  prefix_exists: boolean;
  log_path: string;
  log_exists: boolean;
  dxvk_enabled: boolean;
  vkd3d_enabled: boolean;
  dxvk_async: boolean;
  esync: boolean;
  fsync: boolean;
  nvapi: boolean;
  dll_overrides: string;
  launch_args: string;
  updated_at?: number;
}

export interface WineDiagnosticFinding {
  category: string;
  severity: 'error' | 'warning' | string;
  match: string;
  recommendation: string;
  winetricks_hint: string;
}

export interface WineDiagnosticReport {
  game_title: string;
  log_path: string;
  has_log: boolean;
  findings: WineDiagnosticFinding[];
  log_tail?: string[];
  message: string;
}

export interface WineLaunchStatus {
  success: boolean;
  launched?: boolean;
  platform_supported?: boolean;
  error?: string | null;
  command?: string[];
  prefix_path?: string;
  log_path?: string;
}

export interface WineProtonState {
  platform: string;
  is_linux: boolean;
  prefixes_dir: string;
  runners: WineRunnerInfo[];
  installed_count: number;
  total_supported: number;
  game_configs: WineGameConfig[];
}
