export interface AdminBenchmark {
  id: string;
  name: string;
  publisher: string;
  releaseYear: string;
  genre: string;
  api: string;
  score: number;
  status: string;
  preset: string;
  overview: string;
  coverImage: string;
  gameplayGif: string;
  dlssVersion: string;
  aiVisionStatus: string;
  storeRating: string;
  keyTech: string[];
  hidden: boolean;
  isSeeded?: boolean;
  detailedOverview: {
    story: string;
    gameplayLoop: string;
    keyMechanics: Array<{ name: string; desc: string }>;
  };
  testedSpecs: {
    gpu: string;
    resolution: string;
    avgFps: string;
    vramUsed: string;
    latency: string;
    gpuLoad: string;
  };
  presets: {
    rtx40: string;
    rtx30: string;
    gtx: string;
  };
  features: Array<{ name: string; desc: string; active: boolean }>;
  screenshots: Array<{ src: string; title: string; desc: string }>;
  averageRating?: number;
  totalRatings?: number;
  recommendationRate?: number;
  avgReportedFps?: number;
  updatedAt?: string | null;
  createdAt?: string | null;
}

export function slugifyGameName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function createEmptyBenchmark(): AdminBenchmark {
  return {
    id: "",
    name: "",
    publisher: "",
    releaseYear: String(new Date().getFullYear()),
    genre: "Action RPG",
    api: "DirectX 12",
    score: 90,
    status: "VERIFIED BENCHMARK",
    preset: "Ultra / DLSS Quality",
    overview: "",
    coverImage: "",
    gameplayGif: "",
    dlssVersion: "DLSS 4",
    aiVisionStatus: "",
    storeRating: "",
    keyTech: ["DirectX 12", "DLSS", "Reflex"],
    hidden: false,
    isSeeded: false,
    detailedOverview: {
      story: "",
      gameplayLoop: "",
      keyMechanics: [],
    },
    testedSpecs: {
      gpu: "RTX 5050 Laptop GPU",
      resolution: "1080p (1920x1080)",
      avgFps: "60 FPS",
      vramUsed: "5.5 GB / 8.0 GB",
      latency: "12.0 ms",
      gpuLoad: "95%",
    },
    presets: {
      rtx40: "Ultra Ray Tracing + DLSS Quality + Frame Gen",
      rtx30: "High Settings + DLSS Quality",
      gtx: "Medium Settings + FSR / Native 1080p",
    },
    features: [
      {
        name: "NVIDIA DLSS Super Resolution",
        desc: "AI-accelerated upscaling with sharp temporal stability.",
        active: true,
      },
      {
        name: "NVIDIA Reflex Low Latency",
        desc: "Reduces system render queue latency for responsive input.",
        active: true,
      },
    ],
    screenshots: [],
  };
}
