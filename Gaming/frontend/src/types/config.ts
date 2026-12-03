/**
 * Strongly-typed application configuration.
 * Replaces the `config?: any` field in TelemetryState.
 */
export interface AppConfig {
  game_mode?: string;

  theme?: {
    id?: string;
    background_mode?: string;
    canvas_texture?: string;
    glow_intensity?: string;
    custom_primary?: string;
    custom_secondary?: string;
    gamer_profile?: any;
    adaptive?: any;
  };

  privacy?: {
    enabled?: boolean;
    uuid_lock?: boolean;
    secure_sandbox?: boolean;
    key_rotation?: boolean;
  };

  overlay?: {
    x?: number;
    y?: number;
    agent_x?: number;
    agent_y?: number;
    lock_position?: boolean;
    lock_agent?: boolean;
    agent_compact?: boolean;
    font_size?: number;
    /** HUD position preset e.g. 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' */
    layout?: string;
    /** Visual style preset e.g. 'standard' | 'compact' | 'minimal' */
    layout_style?: string;
    show_search_hud?: boolean;
    show_preview?: boolean;
    show_fps?: boolean;
    show_scene_type?: boolean;
    show_gpu_stats?: boolean;
    show_input_device?: boolean;
    show_gpu_tips?: boolean;
    text_color?: [number, number, number];
    alert_color?: [number, number, number];
    auto_spawn?: boolean;
    skip_admin_prompt?: boolean;
    /** Automatically coerce windowed games without native borderless options into borderless fullscreen */
    auto_borderless?: boolean;
    /** Target display for the HUD overlay: 'auto' | 'primary' | 'secondary' */
    target_display?: 'auto' | 'primary' | 'secondary' | string;
    /** Auto-route HUD to secondary display when game enters fullscreen on primary */
    auto_route_fullscreen?: boolean;
  };

  capture?: {
    region?: null | [number, number, number, number];
    backend?: string;
    fps_cap_limit?: number;
    cap_fps?: boolean;
    device_index?: number;
    output_index?: number;
  };

  recording?: {
    enabled?: boolean;
    fps?: number;
    save_directory?: string;
    rolling_buffer_seconds?: number;
  };

  vision?: {
    detector?: string;
    yolo_model?: string;
    scene_detection?: Record<string, unknown>;
    ocr?: {
      enabled?: boolean;
      run_every_n_frames?: number;
    };
  };

  memory?: {
    enabled?: boolean;
    mode?: string;
    save_path?: string;
  };

  agentic?: {
    confirmation_delay?: number;
  };

  pipeline?: {
    vision_hz?: number;
    brain_hz?: number;
    vlm_hz?: number;
    enable_threading?: boolean;
  };

  hotkeys?: {
    toggle_hud?: string;
    toggle_agentic?: string;
    take_screenshot?: string;
    toggle_benchmark?: string;
    toggle_recording?: string;
    inc_font?: string;
    dec_font?: string;
  };

  debug?: {
    log_child_processes?: boolean;
  };

  gpu_tuning?: {
    preset?: string;
    power_limit_percent?: number;
    power_management_mode?: string;
    gaming_features?: {
      dlss?: boolean;
      dlss_version?: string;
      frame_generation?: boolean;
      frame_gen?: boolean;
      frame_gen_multiplier?: string;
      dynamic_mfg_mode?: string;
      ray_tracing?: boolean;
      path_tracing?: boolean;
      reflex?: boolean;
      hdr?: boolean;
      // DLSS 5 Neural Rendering Extensions
      dlss5_neural_rendering?: boolean;
      dlss5_aesthetic_style?: string;
      dlss5_style_intensity?: number;
      dlss5_detail_reconstruction?: number;
      dlss5_temporal_denoising?: number;
      dlss5_neural_polish?: number;
      dlss5_target_resolution?: string;
      dlss5_nr_input_scale?: string;
      dlss5_prepare_nr_input?: boolean;
      dlss5_motion_vectors_conditioning?: boolean;
      dlss5_geometry_normal_buffer?: boolean;
      dlss5_specular_albedo_separation?: boolean;
      [key: string]: any;
    };
    gpu_monitoring?: {
      enabled?: boolean;
      device_index?: number;
      poll_interval?: number;
    };
    performance_advisor?: {
      enabled?: boolean;
    };
  };

  voice?: Record<string, unknown>;
  input?: Record<string, unknown>;
  auto_optimize_on_detect?: boolean;
  instance_lock_path?: string;
  headless?: boolean;
  ai_agent?: {
    provider?: string;
    model_id?: string;
    custom_model_id?: string;
    vision_model?: string;
    personality?: string;
    endpoint_url?: string;
    vision_endpoint_url?: string;
    insecure_tls_windows_fallback?: boolean;
    [key: string]: any;
  };
  nvidia?: any;
  [key: string]: any;
}
