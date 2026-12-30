import React from 'react';
import {
  Brain,
  Sparkles,
  Zap,
  Cpu,
  Target,
  Shield,
  Sliders
} from 'lucide-react';

export interface OptionItem {
  value: string;
  label: string;
  group?: string;
  isMono?: boolean;
}

export const FOCUS_MODE_OPTIONS: OptionItem[] = [
  { value: 'Primary Only', label: 'Primary Only' },
  { value: 'Auto-Follow', label: 'Auto-Follow' },
  { value: 'Specific Display', label: 'Specific Display' }
];

export const CAPTURE_BACKEND_OPTIONS: OptionItem[] = [
  { value: 'auto', label: 'Auto (Recommended)' },
  { value: 'dxgi', label: 'DXGI Desktop Duplication' },
  { value: 'bitblt', label: 'BitBlt (Legacy)' }
];

export const DETECTOR_BACKEND_OPTIONS: OptionItem[] = [
  { value: 'simple', label: 'Simple (CPU/Auto)' },
  { value: 'trt', label: 'NVIDIA TensorRT (Ultra-Fast)' },
  { value: 'cuda', label: 'PyTorch CUDA (GPU)' }
];

export const OCR_ENGINE_OPTIONS: OptionItem[] = [
  { value: 'auto', label: 'Auto-Detect' },
  { value: 'rapidocr', label: 'RapidOCR (Fast / ONNX)' },
  { value: 'tesseract', label: 'Tesseract (Legacy)' }
];

export const AI_PROVIDER_OPTIONS: OptionItem[] = [
  { value: 'auto', label: '⚡ Auto (Smart Failover & Balancing)' },
  { value: 'groq', label: '⚡ Groq (100% Free · Ultra Fast)' },
  { value: 'nvidia', label: 'NVIDIA NIM (Free Credits)' },
  { value: 'gemini', label: 'Google Gemini (100% Free)' },
  { value: 'openrouter', label: 'OpenRouter (Free Tier)' }
];

export const AI_NEURAL_BACKBONE_OPTIONS: OptionItem[] = [
  { value: 'meta/llama-3.2-11b-vision-instruct', label: 'Llama 3.2 11B Vision · High Speed', group: 'NVIDIA NIM (Free Tier)', isMono: true },
  { value: 'nvidia/nemotron-3-super-120b-a12b', label: 'Nemotron 3 Super 120B · Frontier Reasoning', group: 'NVIDIA NIM (Free Tier)', isMono: true },
  { value: 'nvidia/nemotron-3.5-lightning-30b-a3b', label: 'Nemotron 3.5 Lightning 30B · Ultra Low Latency', group: 'NVIDIA NIM (Free Tier)', isMono: true },
  { value: 'meta/llama-3.2-90b-vision-instruct', label: 'Llama 3.2 90B Vision · Flagship Vision', group: 'NVIDIA NIM (Free Tier)', isMono: true },
  { value: 'mistralai/mistral-large-2-instruct', label: 'Mistral Large 2 · High Reasoning', group: 'NVIDIA NIM (Free Tier)', isMono: true },
  { value: 'deepseek-ai/deepseek-r1', label: 'DeepSeek R1 · Reasoning Engine', group: 'NVIDIA NIM (Free Tier)', isMono: true }
];

export const MEMORY_MODE_OPTIONS: OptionItem[] = [
  { value: 'read_write', label: 'Full Sync (Read/Write)' },
  { value: 'read_only', label: 'Observer (Read Only)' }
];

export const HUD_LAYOUT_OPTIONS: OptionItem[] = [
  { value: 'top-left', label: 'Top-Left (Standard)' },
  { value: 'top-right', label: 'Top-Right' },
  { value: 'bottom-right', label: 'Bottom-Right' },
  { value: 'bottom-left', label: 'Bottom-Left' }
];

export const HUD_LAYOUT_STYLE_OPTIONS: OptionItem[] = [
  { value: 'standard', label: 'Standard (Detailed Panel)' },
  { value: 'compact', label: 'Compact (Mini Widget)' },
  { value: 'horizontal', label: 'Horizontal Banner' }
];

export const HUD_TARGET_DISPLAY_OPTIONS: OptionItem[] = [
  { value: 'auto', label: '⚡ Auto (Follow Active Display)' },
  { value: 'primary', label: 'Primary Display' },
  { value: 'secondary', label: 'Secondary Display (Multi-Monitor Mode)' }
];

export const SPEECH_PROVIDER_OPTIONS: OptionItem[] = [
  { value: 'google', label: 'Aero (Cloud - Google)' },
  { value: 'elevenlabs', label: 'ElevenLabs (High-Fidelity)' },
  { value: 'edge', label: 'Microsoft Edge (Cloud - Free)' },
  { value: 'piper', label: 'Piper (Local Neural - Offline)' }
];

export interface DlssGuideItem {
  version: string;
  name: string;
  tech: string;
  impact: string;
}

export const DLSS_GUIDE: DlssGuideItem[] = [
  { version: "1", name: "AI Super Sampling", tech: "NVIDIA Tensor Cores + DLSS", impact: "The first step toward using AI to increase rendering performance." },
  { version: "2", name: "AI Super Resolution", tech: "Temporal feedback + deep-learning reconstruction.", impact: "Better image quality and broad game support without per-game AI models." },
  { version: "3", name: "AI Frame Generation", tech: "Optical Flow Accelerator + Tensor Cores + NVIDIA Reflex.", impact: "Higher displayed frame rates with improved latency management." },
  { version: "3.5", name: "Ray Reconstruction", tech: "Deep-learning model trained to reconstruct ray-traced images.", impact: "More detailed lighting, reflections and global illumination with temporal stability." },
  { version: "4", name: "Multi Frame Generation", tech: "Transformer models + 5th-gen Tensor Cores + Multi Frame Generation.", impact: "Up to 3 AI-generated frames per traditionally rendered frame on RTX 50 Series." },
  { version: "4.5", name: "Dynamic Multi Frame Gen", tech: "2nd-gen Transformer Super Resolution + Dynamic MFG.", impact: "Up to 5 AI-generated frames per rendered frame, enabling up to 6X frame generation." },
  {
    version: "5",
    name: "Neural Rendering & World Synthesis",
    tech: "Neural Rendering Engine (NRE) + Real-time Diffusion Transformer + Native Tensor Core Geometry Reconstruction + Dynamic Multi Frame Gen (DMFG).",
    impact: "Replaces classical rasterization and pixel shaders with continuous neural representation synthesis. Delivers cinematic lighting, zero-aliasing materials, customizable aesthetic styles, and up to 6X-8X frame generation with temporal coherence.",
  },
];

export interface DlssAestheticStyleItem {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  accentColor: string;
  badge: string;
}

export const DLSS5_AESTHETIC_STYLES: DlssAestheticStyleItem[] = [
  {
    id: 'cinematic',
    name: 'Cinematic Photorealism',
    subtitle: 'Ground-Truth Lighting & Subsurface Scatters',
    description: 'Physically grounded neural tone-mapping, filmic lens bloom, natural subsurface scattering, and studio color curves.',
    accentColor: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
    badge: 'Reference Standard',
  },
  {
    id: 'cyberpunk_neon',
    name: 'Cyberpunk Neon',
    subtitle: 'High Dynamic Color & Specular Lustre',
    description: 'Amplified chromatic bloom, vivid neon spectral reflections, high-contrast darks, and wet surface specular flare.',
    accentColor: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10',
    badge: 'High Dynamic',
  },
  {
    id: 'gritty_noir',
    name: 'Gritty Noir',
    subtitle: 'Hard Shadows & Cinematic Grain',
    description: 'Deep black floor, high-contrast chiaroscuro lighting, desaturated shadows, and subtle 35mm neural film grain.',
    accentColor: 'text-zinc-300 border-zinc-500/30 bg-zinc-500/10',
    badge: 'Atmospheric',
  },
  {
    id: 'vibrant_fantasy',
    name: 'Vibrant Fantasy',
    subtitle: 'Luminescent Flora & Volumetric Magic',
    description: 'Warm ambient radiance, saturated environmental palettes, shimmering particle trails, and soft ethereal glows.',
    accentColor: 'text-purple-400 border-purple-500/30 bg-purple-500/10',
    badge: 'Luminous',
  },
  {
    id: 'hyper_crisp',
    name: 'Hyper-Crisp Studio',
    subtitle: 'eSports Sharpness & Clinical Geometry',
    description: 'Zero motion blur, clinical edge definition, maximized high-frequency texture clarity, and zero ghosting.',
    accentColor: 'text-neon-green border-neon-green/30 bg-neon-green/10',
    badge: 'Competitive Clarity',
  },
  {
    id: 'painterly_anime',
    name: 'Painterly Cel-Shaded',
    subtitle: 'Toon Contour & Hand-Drawn Nuance',
    description: 'Neural edge-preserving contour lines, smooth step-gradient shading, and rich primary color expression.',
    accentColor: 'text-rose-400 border-rose-500/30 bg-rose-500/10',
    badge: 'Stylized Art',
  },
];

export interface DynamicMfgModeItem {
  id: string;
  name: string;
  multiplier: string;
  description: string;
  latencyNote: string;
}

export const DYNAMIC_MFG_MODES: DynamicMfgModeItem[] = [
  {
    id: 'dynamic_adaptive',
    name: 'Dynamic Adaptive (Refresh Rate Lock)',
    multiplier: '1X - 6X Auto',
    description: 'Dynamically scales AI frame generation up or down to strictly lock your display refresh rate without wasting GPU headroom.',
    latencyNote: 'Optimized Frame Pacing · ~12ms latency',
  },
  {
    id: 'dynamic_latency',
    name: 'Dynamic Latency-First (Paced MFG)',
    multiplier: '2X - 4X Paced',
    description: 'Synchronizes frame generation with NVIDIA Reflex input sampling to guarantee minimal click-to-photon latency.',
    latencyNote: 'Lowest Latency Mode · ~6ms - 9ms latency',
  },
  {
    id: 'dynamic_extreme',
    name: 'Dynamic Extreme Throughput (Max FPS)',
    multiplier: 'Up to 6X Max',
    description: 'Uncapped multi-frame synthesis pushing extreme FPS throughput for high-refresh 240Hz/360Hz monitors and flight simulators.',
    latencyNote: 'Maximum AI Throughput · ~14ms latency',
  },
  {
    id: 'fixed_2x',
    name: 'Fixed 2X Multiplier',
    multiplier: '2X Fixed',
    description: 'Generates 1 AI frame for every 1 traditionally rendered frame. Baseline standard frame generation.',
    latencyNote: 'Predictable Pacing · ~8ms latency',
  },
  {
    id: 'fixed_3x',
    name: 'Fixed 3X Multiplier',
    multiplier: '3X Fixed',
    description: 'Generates 2 AI frames per rendered frame. Ideal balance for RTX 50 Series GPUs.',
    latencyNote: 'Smooth Fluidity · ~10ms latency',
  },
  {
    id: 'fixed_4x',
    name: 'Fixed 4X Multiplier',
    multiplier: '4X Fixed',
    description: 'Generates 3 AI frames per rendered frame. Quadruples visual motion smoothness.',
    latencyNote: 'High Fluidity · ~12ms latency',
  },
  {
    id: 'fixed_6x',
    name: 'Fixed 6X Extreme Multiplier',
    multiplier: '6X Fixed',
    description: 'Generates 5 AI frames per rendered frame for unparalleled hyper-fluid motion on 360Hz+ displays.',
    latencyNote: 'Extreme Multiplier · ~16ms latency',
  },
];

export interface ResolutionPresetItem {
  id: string;
  name: string;
  width: number;
  height: number;
  aspect: string;
}

export const TARGET_RESOLUTIONS: ResolutionPresetItem[] = [
  { id: 'native', name: 'Match Display Native (Auto)', width: 0, height: 0, aspect: 'Auto' },
  { id: '3840x2160', name: '3840 × 2160 (4K UHD)', width: 3840, height: 2160, aspect: '16:9' },
  { id: '2560x1440', name: '2560 × 1440 (1440p QHD)', width: 2560, height: 1440, aspect: '16:9' },
  { id: '1920x1080', name: '1920 × 1080 (1080p FHD)', width: 1920, height: 1080, aspect: '16:9' },
  { id: '3440x1440', name: '3440 × 1440 (Ultrawide UWQHD)', width: 3440, height: 1440, aspect: '21:9' },
  { id: '5120x1440', name: '5120 × 1440 (Dual QHD 32:9)', width: 5120, height: 1440, aspect: '32:9' },
  { id: '7680x4320', name: '7680 × 4320 (8K Ultra HD)', width: 7680, height: 4320, aspect: '16:9' },
];

export interface NrInputScaleItem {
  id: string;
  name: string;
  scalePercent: number;
  scaleFraction: string;
  description: string;
}

export const NR_INPUT_SCALE_OPTIONS: NrInputScaleItem[] = [
  { id: 'ultra_performance', name: 'Ultra Performance', scalePercent: 33.33, scaleFraction: '1/3 Scale (1/9th Pixels)', description: 'Maximum speed. Best for 4K and 8K displays with ultra-fast neural synthesis.' },
  { id: 'performance', name: 'Performance', scalePercent: 50.0, scaleFraction: '1/2 Scale (1/4th Pixels)', description: 'High framerates with clean micro-detail reconstruction.' },
  { id: 'balanced', name: 'Balanced', scalePercent: 58.0, scaleFraction: '58% Scale (~1/3rd Pixels)', description: 'The golden ratio of rendering performance and reconstructed fidelity.' },
  { id: 'quality', name: 'Quality', scalePercent: 66.67, scaleFraction: '2/3 Scale (~4/9ths Pixels)', description: 'Flawless native-like sharpness, rich texture resolution, and minimal reconstruction artifacts.' },
  { id: 'dlaa', name: 'DLAA / Native NR', scalePercent: 100.0, scaleFraction: '100% Native Render Scale', description: 'Full resolution input buffer fed into the neural rendering model for unmatched visual perfection.' },
];

export interface PresetDetail {
  key: string;
  title: string;
  desc: string;
  powerLimit: string;
  powerPlan: string;
  features: string[];
  icon: React.ElementType;
}

export type GpuVendor = 'nvidia' | 'amd' | 'intel';

export const PRESET_DETAILS: PresetDetail[] = [
  {
    key: 'auto',
    title: 'Auto-Configure',
    desc: 'Analyzes your game library and hardware to select the optimal baseline preset.',
    powerLimit: 'Dynamic',
    powerPlan: 'Adaptive',
    features: ['Library Analytics Profiling', 'Hardware Capabilities Match', 'Auto Scaling'],
    icon: Brain
  },
  {
    key: 'quality',
    title: 'RTX Ultra Quality',
    desc: 'Full ray and path tracing visual showcase.',
    powerLimit: '100% GPU Power',
    powerPlan: 'Max Performance',
    features: ['DLSS 4.5 / 3.5 (Ray Recon)', 'Ray Tracing / Path Tracing', 'Reflex Low Latency', 'HDR Color'],
    icon: Sparkles
  },
  {
    key: 'performance',
    title: 'RTX High FPS',
    desc: 'Target maximum fluid motion via DLSS + Frame Gen.',
    powerLimit: '100% GPU Power',
    powerPlan: 'Max Performance',
    features: ['DLSS 4 / 3 (Multi Frame Gen)', 'Frame Generation (Up to 4x)', 'Reflex Low Latency', 'HDR Color'],
    icon: Zap
  },
  {
    key: 'balanced',
    title: 'RTX Balanced',
    desc: 'Optimal visual fluidity without heavy ray tracing or frame gen overhead.',
    powerLimit: '95% GPU Power',
    powerPlan: 'Balanced Mode',
    features: ['DLSS (Super Resolution)', 'Standard Ray Tracing (Off)', 'Reflex Low Latency', 'HDR Color'],
    icon: Cpu
  },
  {
    key: 'latency',
    title: 'Esports Latency',
    desc: 'Competitively optimized input response & thermals.',
    powerLimit: '95% GPU Power',
    powerPlan: 'Max Performance',
    features: ['NVIDIA Reflex Boost', 'Reduced Thermal Jitter', 'No Upscaling Overhead', 'HDR Disabled'],
    icon: Target
  },
  {
    key: 'off',
    title: 'Standard',
    desc: 'Standard game operation for non-RTX titles.',
    powerLimit: 'Dynamic',
    powerPlan: 'Balanced Mode',
    features: ['Direct Rendering', 'Balanced Thermals', 'Standard Preset'],
    icon: Shield
  },
  {
    key: 'custom',
    title: 'Custom Profile',
    desc: 'Granular manual configuration of each option below.',
    powerLimit: 'Configurable',
    powerPlan: 'Configurable',
    features: ['Manual Feature Control', 'Custom DLSS/FG/RT Scales'],
    icon: Sliders
  }
];

export function getVendorPresetDetails(vendor: GpuVendor): PresetDetail[] {
  if (vendor === 'amd') {
    return [
      PRESET_DETAILS[0],
      {
        key: 'quality',
        title: 'Radeon Ultra Quality',
        desc: 'Maximum visual fidelity with FSR Native AA & Radeon Ray Tracing.',
        powerLimit: '100% GPU Power',
        powerPlan: 'Max Performance',
        features: ['FSR 3.1 / Native AA', 'Radeon Ray Tracing', 'Radeon Anti-Lag+', 'HDR Color'],
        icon: Sparkles
      },
      {
        key: 'performance',
        title: 'Radeon High FPS',
        desc: 'Maximum fluid motion via FSR 3.1 + Fluid Motion Frames (AFMF 2).',
        powerLimit: '100% GPU Power',
        powerPlan: 'Max Performance',
        features: ['FSR 3.1 Frame Generation', 'Fluid Motion Frames 2', 'HYPR-RX Turbo', 'HDR Color'],
        icon: Zap
      },
      {
        key: 'balanced',
        title: 'Radeon Balanced',
        desc: 'Optimal visual clarity and thermals with FSR Quality scaling.',
        powerLimit: '95% GPU Power',
        powerPlan: 'Balanced Mode',
        features: ['FSR 3 Quality Upscaling', 'Radeon Super Resolution', 'Radeon Anti-Lag', 'HDR Color'],
        icon: Cpu
      },
      {
        key: 'latency',
        title: 'Esports Anti-Lag',
        desc: 'Competitively tuned input latency & frame pacing.',
        powerLimit: '95% GPU Power',
        powerPlan: 'Max Performance',
        features: ['Radeon Anti-Lag+ Boost', 'Reduced Thermal Jitter', 'No Upscaling Overhead', 'HDR Disabled'],
        icon: Target
      },
      {
        key: 'off',
        title: 'Standard',
        desc: 'Stock Radeon driver behavior with Radeon Chill thermals.',
        powerLimit: 'Dynamic',
        powerPlan: 'Balanced Mode',
        features: ['Direct Rendering', 'Radeon Chill Thermals', 'Standard Preset'],
        icon: Shield
      },
      {
        key: 'custom',
        title: 'Custom Profile',
        desc: 'Granular manual configuration of FSR, Anti-Lag & power limits.',
        powerLimit: 'Configurable',
        powerPlan: 'Configurable',
        features: ['Manual Feature Control', 'Custom FSR / AFMF / RT Scales'],
        icon: Sliders
      }
    ];
  }

  if (vendor === 'intel') {
    return [
      PRESET_DETAILS[0],
      {
        key: 'quality',
        title: 'Arc Ultra Quality',
        desc: 'Maximum visual fidelity with Intel XeSS Ultra Quality & Ray Tracing.',
        powerLimit: '100% GPU Power',
        powerPlan: 'Max Performance',
        features: ['Intel XeSS Ultra Quality', 'Hardware Ray Tracing', 'Xe Low Latency (XeLL)', 'HDR Color'],
        icon: Sparkles
      },
      {
        key: 'performance',
        title: 'Arc High FPS',
        desc: 'High frame rates powered by Intel XeSS 2 + Frame Generation.',
        powerLimit: '100% GPU Power',
        powerPlan: 'Max Performance',
        features: ['Intel XeSS 2 Frame Gen', 'XeSS Performance Mode', 'Xe Low Latency (XeLL)', 'HDR Color'],
        icon: Zap
      },
      {
        key: 'balanced',
        title: 'Arc Balanced',
        desc: 'Smooth everyday gaming balancing XeSS clarity and power efficiency.',
        powerLimit: '95% GPU Power',
        powerPlan: 'Balanced Mode',
        features: ['Intel XeSS Balanced', 'Standard Ray Tracing (Off)', 'Xe Low Latency (XeLL)', 'HDR Color'],
        icon: Cpu
      },
      {
        key: 'latency',
        title: 'Esports XeLL',
        desc: 'Competitive responsiveness with Intel Xe Low Latency enabled.',
        powerLimit: '95% GPU Power',
        powerPlan: 'Max Performance',
        features: ['Xe Low Latency (XeLL) Boost', 'Reduced Thermal Jitter', 'No Upscaling Overhead', 'HDR Disabled'],
        icon: Target
      },
      {
        key: 'off',
        title: 'Standard',
        desc: 'Stock Intel Arc Graphics driver defaults.',
        powerLimit: 'Dynamic',
        powerPlan: 'Balanced Mode',
        features: ['Direct Rendering', 'Balanced Thermals', 'Standard Preset'],
        icon: Shield
      },
      {
        key: 'custom',
        title: 'Custom Profile',
        desc: 'Granular manual configuration of XeSS, XeLL & power limits.',
        powerLimit: 'Configurable',
        powerPlan: 'Configurable',
        features: ['Manual Feature Control', 'Custom XeSS / XeLL / RT Scales'],
        icon: Sliders
      }
    ];
  }

  return PRESET_DETAILS;
}

export const GPU_RTX_FEATURES = ['DLSS', 'FRAME_GEN', 'FRAME GEN', 'FG', 'PATH_TRACING', 'PATH TRACING', 'RAY_TRACING', 'RAY TRACING', 'RTX'];
export const GPU_NVIDIA_FEATURES = ['REFLEX', 'PHYSX'];

export interface OAuthProviderItem {
  id: string;
  name: string;
  color: string;
  icon: React.ReactNode;
}

export const OAUTH_PROVIDERS: OAuthProviderItem[] = [
  {
    id: 'oauth_google',
    name: 'Google',
    color: 'from-red-500/10 to-orange-500/10 border-red-500/30 hover:border-red-500/50 text-red-400 hover:bg-red-500/20',
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="currentColor">
        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
      </svg>
    )
  },
  {
    id: 'oauth_discord',
    name: 'Discord',
    color: 'from-[#5865F2]/10 to-[#4752C4]/10 border-[#5865F2]/30 hover:border-[#5865F2]/50 text-[#5865F2] hover:bg-[#5865F2]/20',
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
        <path d="M19.27 5.33C17.94 4.71 16.5 4.26 15 4a.09.09 0 0 0-.07.03c-.18.33-.39.76-.53 1.09a16.09 16.09 0 0 0-4.8 0c-.14-.34-.35-.76-.54-1.09a.09.09 0 0 0-.07-.03c-1.5.26-2.93.71-4.27 1.33a.08.08 0 0 0-.05.05C2.79 11.53 1.74 17.58 2.3 23.53a.08.08 0 0 0 .04.06c1.8 1.33 3.53 2.13 5.23 2.68a.09.09 0 0 0 .09-.03c.4-.55.77-1.13 1.11-1.74a.09.09 0 0 0-.05-.12c-.59-.22-1.16-.48-1.71-.78a.09.09 0 0 1-.01-.15c.12-.09.24-.18.35-.28a.09.09 0 0 1 .09-.01c3.48 1.59 7.23 1.59 10.67 0a.09.09 0 0 1 .09.01c.11.09.23.19.36.28a.09.09 0 0 1-.01.15c-.56.3-1.13.56-1.73.78a.09.09 0 0 0-.04.12c.34.61.71 1.19 1.11 1.74a.09.09 0 0 0 .09.03c1.7-.55 3.44-1.35 5.24-2.68a.08.08 0 0 0 .03-.06c.64-6.8-.93-12.75-2.47-18.15a.08.08 0 0 0-.05-.05ZM8.5 17.47c-1.05 0-1.92-.96-1.92-2.13 0-1.18.85-2.14 1.92-2.14s1.94.97 1.92 2.14c0 1.17-.86 2.13-1.92 2.13Zm7 0c-1.05 0-1.92-.96-1.92-2.13 0-1.18.85-2.14 1.92-2.14s1.94.97 1.92 2.14c0 1.17-.86 2.13-1.92 2.13Z" />
      </svg>
    )
  }
];

export interface ModePipelineItem {
  label: string;
  active: boolean;
}

export interface ModeIntelItem {
  tagline: string;
  latency: string;
  pipelines: ModePipelineItem[];
  games: string[];
  details: string[];
  warning?: string;
}

export const MODE_INTELLIGENCE: Record<string, ModeIntelItem> = {
  competitive: {
    tagline: "Unleash maximum frame capture rates and hyper-fast response tracking for multiplayer shooters.",
    latency: "⚡ Ultra-Low (4ms - 8ms)",
    pipelines: [
      { label: "Hardware Capture Engine", active: true },
      { label: "Performance Optimizer", active: true },
      { label: "AI OCR Dialogue Reader", active: false },
      { label: "AI Scene Classifier", active: false },
      { label: "Agentic Decision Enclave", active: false },
      { label: "VLM Vision NIM Model", active: false }
    ],
    games: ["CS2", "Valorant", "Apex Legends", "Overwatch 2", "Call of Duty"],
    details: [
      "Bypasses heavy deep-learning visual processors to maintain maximum frames-per-second.",
      "Engages system thermal warning triggers and NVIDIA latency metrics in real-time.",
      "Optimized for high-FPS, fast-movement, and competitive esport environments."
    ]
  },
  story: {
    tagline: "Immersive narrative guidance and dialogue context extraction to help you track complex quests.",
    latency: "⚖️ Balanced (25ms - 50ms)",
    pipelines: [
      { label: "Hardware Capture Engine", active: true },
      { label: "Performance Optimizer", active: true },
      { label: "AI OCR Dialogue Reader", active: true },
      { label: "AI Scene Classifier", active: true },
      { label: "Agentic Decision Enclave", active: false },
      { label: "VLM Vision NIM Model", active: false }
    ],
    games: ["Cyberpunk 2077", "Elden Ring", "The Witcher 3", "Baldur's Gate 3", "Hades II"],
    details: [
      "Actively reads dialogue subtitles and quest logs via low-latency OCR scanning.",
      "Constructs localized character context blocks automatically in the AI's short-term memory.",
      "Triggers proactive strategy advice and narrative narration clues via voice engine."
    ]
  },
  hybrid: {
    tagline: "The optimal default gameplay engine balancing tactical threat alerts with dialogue tracking.",
    latency: "⚖️ Balanced (30ms - 60ms)",
    pipelines: [
      { label: "Hardware Capture Engine", active: true },
      { label: "Performance Optimizer", active: true },
      { label: "AI OCR Dialogue Reader", active: true },
      { label: "AI Scene Classifier", active: true },
      { label: "Agentic Decision Enclave", active: true },
      { label: "VLM Vision NIM Model", active: false }
    ],
    games: ["GTA V", "Red Dead Redemption 2", "Destiny 2", "Diablo IV", "Genshin Impact"],
    details: [
      "Runs simultaneous OCR dialogue reading and tactical object tracking pipelines.",
      "Utilizes Llama 3.1 70B for balanced threat evaluation and quest tracking.",
      "Recommended for open-world RPGs, action-adventure titles, and casual co-op games."
    ]
  },
  agent: {
    tagline: "Autonomous Agentic AI that processes visual screen state and deploys user-approved key directives.",
    latency: "🧠 Heavy reasoning (150ms - 300ms)",
    pipelines: [
      { label: "Hardware Capture Engine", active: true },
      { label: "Performance Optimizer", active: true },
      { label: "AI OCR Dialogue Reader", active: true },
      { label: "AI Scene Classifier", active: true },
      { label: "Agentic Decision Enclave", active: true },
      { label: "VLM Vision NIM Model", active: true }
    ],
    games: ["Custom Strategy Scripts", "Autonomous Grinding", "Complex In-Game Tasks"],
    details: [
      "Periodically queries deep vision VILA / Llama 3.2 VLM models for full screen analysis.",
      "Translates neural thoughts directly into abstract input directives (e.g. key presses).",
      "Features a strict 'User-Override' failsafe that pauses auto-actions if mouse or keyboard activity is detected."
    ],
    warning: "⚠️ SECURITY WARNING: Agent Mode can capture game frames, query cloud-reasoning LLMs, and simulate keyboard inputs. Ensure all local keystroke confirmations are reviewed carefully."
  }
};
