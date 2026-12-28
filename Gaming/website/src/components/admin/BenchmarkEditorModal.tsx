"use client";

import { useState, useRef } from "react";
import {
  X,
  Save,
  Sparkles,
  Upload,
  Plus,
  Trash2,
  Loader2,
  Image as ImageIcon,
  Sliders,
  FileText,
  Cpu,
  CheckCircle2,
} from "lucide-react";
import { AdminBenchmark, slugifyGameName } from "./types";

type EditorTab = "core" | "specs" | "overview" | "media" | "features";

interface BenchmarkEditorModalProps {
  initial: AdminBenchmark;
  isNew: boolean;
  onClose: () => void;
  onSaved: (saved: AdminBenchmark) => void;
}

const TABS: Array<{ id: EditorTab; label: string; icon: typeof FileText }> = [
  { id: "core", label: "Core Info", icon: FileText },
  { id: "specs", label: "Telemetry & Presets", icon: Cpu },
  { id: "overview", label: "Overview & AI", icon: Sparkles },
  { id: "media", label: "Media & Shots", icon: ImageIcon },
  { id: "features", label: "Features", icon: Sliders },
];

const MAX_IMAGE_WIDTH = 1600;
const WEBP_QUALITY = 0.78;
const OVERSIZED_DATA_URI_CHARS = 250_000;

/**
 * Downscale oversized raster images (PNG/JPEG/WebP) to <=1600px wide WebP
 * client-side so uploads and MongoDB saves stay well under proxy/DB limits.
 */
async function compressImageForUpload(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = bitmap.width > MAX_IMAGE_WIDTH ? MAX_IMAGE_WIDTH / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", WEBP_QUALITY)
    );
    if (!blob || blob.size >= file.size) {
      return file;
    }
    const stem = file.name.replace(/\.[^/.]+$/, "") || "screenshot";
    return new File([blob], `${stem}.webp`, { type: "image/webp" });
  } catch {
    return file;
  }
}

/**
 * Shrinks any existing oversized raster data URI (e.g. legacy uncompressed PNGs)
 * to WebP before sending the save payload so the request body stays compact.
 */
async function compressOversizedDataUri(src: string): Promise<string> {
  if (
    !src.startsWith("data:image/") ||
    src.startsWith("data:image/gif") ||
    src.length <= OVERSIZED_DATA_URI_CHARS
  ) {
    return src;
  }
  try {
    const res = await fetch(src);
    const blob = await res.blob();
    const compressed = await compressImageForUpload(
      new File([blob], "image.png", { type: blob.type || "image/png" })
    );
    if (compressed.size >= blob.size) return src;
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === "string" ? reader.result : src);
      reader.onerror = () => resolve(src);
      reader.readAsDataURL(compressed);
    });
  } catch {
    return src;
  }
}

function titleFromFilename(
  filename: string,
  fallback: string,
  gameName?: string
): string {
  const stem = filename
    .replace(/\.[^/.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  const isGeneric =
    !stem ||
    /^(screenshot|screen shot|capture|image|img|dsc|photo)\s*(\(\d+\)|\d+)?$/i.test(stem);
  if (isGeneric) {
    return gameName?.trim() ? `${gameName.trim()} — ${fallback}` : fallback;
  }
  return stem;
}

export default function BenchmarkEditorModal({
  initial,
  isNew,
  onClose,
  onSaved,
}: BenchmarkEditorModalProps) {
  const [form, setForm] = useState<AdminBenchmark>(() => structuredClone(initial));
  const [activeTab, setActiveTab] = useState<EditorTab>("core");
  const [slugLocked, setSlugLocked] = useState<boolean>(!isNew && Boolean(initial.id));
  const [keyTechInput, setKeyTechInput] = useState<string>(initial.keyTech.join(", "));
  const [saving, setSaving] = useState<boolean>(false);
  const [generatingAI, setGeneratingAI] = useState<boolean>(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [error, setError] = useState<string>("");
  const [notice, setNotice] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const batchFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadTargetRef = useRef<{
    type: "coverImage" | "gameplayGif" | "screenshot";
    index?: number;
  } | null>(null);

  const handleNameChange = (name: string) => {
    setForm((prev) => ({
      ...prev,
      name,
      id: isNew && !slugLocked ? slugifyGameName(name) : prev.id,
    }));
  };

  const uploadSingleMedia = async (rawFile: File): Promise<{ url: string; name: string }> => {
    const file = await compressImageForUpload(rawFile);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `Failed to upload ${rawFile.name}.`);
    }
    return { url: data.url, name: data.name || file.name };
  };

  const triggerUpload = (type: "coverImage" | "gameplayGif" | "screenshot", index?: number) => {
    pendingUploadTargetRef.current = { type, index };
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const target = pendingUploadTargetRef.current;
    if (!file || !target) return;

    const fieldKey =
      target.type === "screenshot" ? `screenshot-${target.index}` : target.type;
    setUploadingField(fieldKey);
    setError("");
    setNotice("");

    try {
      const data = await uploadSingleMedia(file);

      if (target.type === "coverImage") {
        setForm((prev) => ({ ...prev, coverImage: data.url }));
      } else if (target.type === "gameplayGif") {
        setForm((prev) => ({ ...prev, gameplayGif: data.url }));
      } else if (target.type === "screenshot" && typeof target.index === "number") {
        const defaultTitle = titleFromFilename(
          data.name || file.name || "",
          `Telemetry Capture ${target.index + 1}`,
          form.name
        );
        setForm((prev) => {
          const next = [...prev.screenshots];
          const current = next[target.index!];
          next[target.index!] = {
            ...current,
            src: data.url,
            title: current.title.trim() ? current.title : defaultTitle,
          };
          return { ...prev, screenshots: next };
        });
      }
      setNotice(`Uploaded "${data.name}" successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error while uploading file.");
    } finally {
      setUploadingField(null);
      pendingUploadTargetRef.current = null;
    }
  };

  const handleBatchScreenshotsSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    setUploadingField("screenshots-batch");
    setError("");
    setNotice("");

    try {
      const defaultDesc = [
        form.testedSpecs.avgFps,
        form.testedSpecs.resolution,
        form.testedSpecs.vramUsed ? `VRAM ${form.testedSpecs.vramUsed}` : "",
      ]
        .filter(Boolean)
        .join(" • ");
      const uploaded = await Promise.all(
        files.map(async (file, idx) => {
          const data = await uploadSingleMedia(file);
          return {
            src: data.url,
            title: titleFromFilename(
              file.name,
              `Telemetry Capture ${form.screenshots.length + idx + 1}`,
              form.name
            ),
            desc: defaultDesc,
          };
        })
      );
      setForm((prev) => ({
        ...prev,
        screenshots: [...prev.screenshots, ...uploaded],
      }));
      setNotice(`Uploaded ${uploaded.length} screenshot${uploaded.length > 1 ? "s" : ""} (WebP-optimized).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload screenshots.");
    } finally {
      setUploadingField(null);
    }
  };

  const handleGenerateOverview = async () => {
    if (!form.name.trim()) {
      setError("Enter a game name before generating an overview.");
      setActiveTab("core");
      return;
    }

    setGeneratingAI(true);
    setError("");
    setNotice("");

    try {
      const res = await fetch("/api/admin/benchmarks/generate-overview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          publisher: form.publisher.trim(),
          genre: form.genre.trim(),
          releaseYear: form.releaseYear.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Failed to generate overview.");
        return;
      }

      setForm((prev) => ({
        ...prev,
        overview: data.overview || prev.overview,
        detailedOverview: {
          story: data.detailedOverview?.story || prev.detailedOverview.story,
          gameplayLoop: data.detailedOverview?.gameplayLoop || prev.detailedOverview.gameplayLoop,
          keyMechanics: Array.isArray(data.detailedOverview?.keyMechanics)
            ? data.detailedOverview.keyMechanics
            : prev.detailedOverview.keyMechanics,
        },
      }));
      setNotice(`Generated overview and mechanics via ${data.provider || "AI"}.`);
    } catch {
      setError("Network error while generating overview.");
    } finally {
      setGeneratingAI(false);
    }
  };

  const handleSave = async () => {
    setError("");
    setNotice("");

    const cleanId = form.id.trim().toLowerCase();
    if (!/^[a-z0-9-]{2,80}$/.test(cleanId)) {
      setError("Slug ID must be 2–80 characters using only lowercase letters, numbers, and hyphens.");
      setActiveTab("core");
      return;
    }
    if (!form.name.trim() || !form.publisher.trim() || !form.genre.trim() || !form.api.trim()) {
      setError("Name, Publisher, Genre, and Graphics API are required.");
      setActiveTab("core");
      return;
    }
    if (!form.overview.trim()) {
      setError("Please add a short overview (or use Generate with AI in Overview & AI tab).");
      setActiveTab("overview");
      return;
    }

    const payload = {
      id: cleanId,
      name: form.name.trim(),
      publisher: form.publisher.trim(),
      releaseYear: form.releaseYear.trim() || "2025",
      genre: form.genre.trim(),
      api: form.api.trim(),
      score: Number(form.score) || 0,
      status: form.status.trim() || "VERIFIED BENCHMARK",
      preset: form.preset.trim() || "Ultra / DLSS Quality",
      overview: form.overview.trim(),
      coverImage: form.coverImage.trim(),
      gameplayGif: form.gameplayGif.trim(),
      dlssVersion: form.dlssVersion.trim(),
      aiVisionStatus: form.aiVisionStatus.trim(),
      storeRating: form.storeRating.trim(),
      keyTech: keyTechInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12),
      hidden: Boolean(form.hidden),
      detailedOverview: {
        story: form.detailedOverview.story.trim(),
        gameplayLoop: form.detailedOverview.gameplayLoop.trim(),
        keyMechanics: form.detailedOverview.keyMechanics
          .filter((m) => m.name.trim() && m.desc.trim())
          .map((m) => ({ name: m.name.trim(), desc: m.desc.trim() })),
      },
      testedSpecs: {
        gpu: form.testedSpecs.gpu.trim(),
        resolution: form.testedSpecs.resolution.trim(),
        avgFps: form.testedSpecs.avgFps.trim(),
        vramUsed: form.testedSpecs.vramUsed.trim(),
        latency: form.testedSpecs.latency.trim(),
        gpuLoad: form.testedSpecs.gpuLoad.trim(),
      },
      presets: {
        rtx40: form.presets.rtx40.trim(),
        rtx30: form.presets.rtx30.trim(),
        gtx: form.presets.gtx.trim(),
      },
      features: form.features
        .filter((f) => f.name.trim() && f.desc.trim())
        .map((f) => ({ name: f.name.trim(), desc: f.desc.trim(), active: Boolean(f.active) })),
      screenshots: form.screenshots
        .filter((s) => s.src.trim())
        .map((s, idx) => ({
          src: s.src.trim(),
          title: s.title.trim() || `Screenshot ${idx + 1}`,
          desc: s.desc.trim(),
        })),
    };

    setSaving(true);
    try {
      const [compactCover, compactScreenshots] = await Promise.all([
        compressOversizedDataUri(payload.coverImage),
        Promise.all(
          payload.screenshots.map(async (s) => ({
            ...s,
            src: await compressOversizedDataUri(s.src),
          }))
        ),
      ]);
      const compactPayload = {
        ...payload,
        coverImage: compactCover,
        screenshots: compactScreenshots,
      };

      const url = isNew
        ? "/api/admin/benchmarks"
        : `/api/admin/benchmarks/${encodeURIComponent(initial.id)}`;
      const res = await fetch(url, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(compactPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Failed to save benchmark.");
        return;
      }
      onSaved(data.benchmark);
    } catch {
      setError("Network error while saving benchmark.");
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-neon-green/60 focus:outline-none";
  const labelCls = "mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
        onChange={handleFileSelected}
        className="hidden"
      />
      <input
        ref={batchFileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        onChange={handleBatchScreenshotsSelected}
        className="hidden"
      />

      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-graphite shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-white">
              {isNew ? "Add New Benchmark" : `Edit: ${initial.name}`}
            </h2>
            <p className="text-xs text-zinc-400">
              {isNew
                ? "Create a new verified benchmark profile directly in MongoDB."
                : `Slug: ${initial.id}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 p-2 text-zinc-400 transition hover:border-white/20 hover:text-white"
            aria-label="Close editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-white/10 bg-black/20 px-4 py-2">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-neon-green/15 text-neon-green ring-1 ring-neon-green/40"
                    : "text-zinc-400 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Status banners */}
        {error && (
          <div className="mx-5 mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="mx-5 mt-3 flex items-center gap-2 rounded-lg border border-neon-green/30 bg-neon-green/10 px-3 py-2 text-xs text-neon-green">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === "core" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Game Name *</label>
                <input
                  className={inputCls}
                  value={form.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Cyberpunk 2077"
                />
              </div>
              <div>
                <label className={labelCls}>Slug ID *</label>
                <input
                  className={inputCls}
                  value={form.id}
                  disabled={!isNew}
                  onChange={(e) => {
                    setSlugLocked(true);
                    setForm((prev) => ({
                      ...prev,
                      id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                    }));
                  }}
                  placeholder="cyberpunk-2077"
                />
                {!isNew && (
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Slug is locked for existing benchmarks to preserve URLs and ratings.
                  </p>
                )}
              </div>
              <div>
                <label className={labelCls}>Publisher / Studio *</label>
                <input
                  className={inputCls}
                  value={form.publisher}
                  onChange={(e) => setForm((p) => ({ ...p, publisher: e.target.value }))}
                  placeholder="CD Projekt Red"
                />
              </div>
              <div>
                <label className={labelCls}>Release Year / Engine</label>
                <input
                  className={inputCls}
                  value={form.releaseYear}
                  onChange={(e) => setForm((p) => ({ ...p, releaseYear: e.target.value }))}
                  placeholder="2024 (REDengine 4)"
                />
              </div>
              <div>
                <label className={labelCls}>Genre *</label>
                <input
                  className={inputCls}
                  value={form.genre}
                  onChange={(e) => setForm((p) => ({ ...p, genre: e.target.value }))}
                  placeholder="Action RPG"
                />
              </div>
              <div>
                <label className={labelCls}>Graphics API *</label>
                <select
                  className={inputCls}
                  value={form.api}
                  onChange={(e) => setForm((p) => ({ ...p, api: e.target.value }))}
                >
                  <option value="DirectX 12">DirectX 12</option>
                  <option value="DirectX 11">DirectX 11</option>
                  <option value="Vulkan">Vulkan</option>
                  <option value="DX12 / Vulkan">DX12 / Vulkan</option>
                  <option value="OpenGL">OpenGL</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Benchmark Score (0–100)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className={inputCls}
                  value={form.score}
                  onChange={(e) => setForm((p) => ({ ...p, score: Number(e.target.value) }))}
                />
              </div>
              <div>
                <label className={labelCls}>Status Badge</label>
                <input
                  className={inputCls}
                  value={form.status}
                  onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                  placeholder="VERIFIED BENCHMARK"
                />
              </div>
              <div>
                <label className={labelCls}>Recommended Preset Label</label>
                <input
                  className={inputCls}
                  value={form.preset}
                  onChange={(e) => setForm((p) => ({ ...p, preset: e.target.value }))}
                  placeholder="Ultra / DLSS Quality + 2x FG"
                />
              </div>
              <div>
                <label className={labelCls}>DLSS Version</label>
                <input
                  className={inputCls}
                  value={form.dlssVersion}
                  onChange={(e) => setForm((p) => ({ ...p, dlssVersion: e.target.value }))}
                  placeholder="DLSS 4"
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Key Tech Tags (comma-separated)</label>
                <input
                  className={inputCls}
                  value={keyTechInput}
                  onChange={(e) => setKeyTechInput(e.target.value)}
                  placeholder="DirectX 12, Ray Tracing, DLSS 4, Reflex"
                />
              </div>
              <div>
                <label className={labelCls}>AI Vision Status (optional)</label>
                <input
                  className={inputCls}
                  value={form.aiVisionStatus}
                  onChange={(e) => setForm((p) => ({ ...p, aiVisionStatus: e.target.value }))}
                  placeholder="Verified HUD Detection"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
                  <input
                    type="checkbox"
                    checked={form.hidden}
                    onChange={(e) => setForm((p) => ({ ...p, hidden: e.target.checked }))}
                    className="h-4 w-4 rounded border-white/20 bg-black/60 accent-neon-green"
                  />
                  Hide from public website
                </label>
              </div>
            </div>
          )}

          {activeTab === "specs" && (
            <div className="space-y-6">
              <div>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-neon-green">
                  Tested Hardware Telemetry
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className={labelCls}>GPU</label>
                    <input
                      className={inputCls}
                      value={form.testedSpecs.gpu}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          testedSpecs: { ...p.testedSpecs, gpu: e.target.value },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Resolution</label>
                    <input
                      className={inputCls}
                      value={form.testedSpecs.resolution}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          testedSpecs: { ...p.testedSpecs, resolution: e.target.value },
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Average FPS</label>
                    <input
                      className={inputCls}
                      value={form.testedSpecs.avgFps}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          testedSpecs: { ...p.testedSpecs, avgFps: e.target.value },
                        }))
                      }
                      placeholder="72 FPS"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>VRAM Used</label>
                    <input
                      className={inputCls}
                      value={form.testedSpecs.vramUsed}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          testedSpecs: { ...p.testedSpecs, vramUsed: e.target.value },
                        }))
                      }
                      placeholder="6.2 GB / 8.0 GB"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Latency</label>
                    <input
                      className={inputCls}
                      value={form.testedSpecs.latency}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          testedSpecs: { ...p.testedSpecs, latency: e.target.value },
                        }))
                      }
                      placeholder="11.4 ms"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>GPU Load</label>
                    <input
                      className={inputCls}
                      value={form.testedSpecs.gpuLoad}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          testedSpecs: { ...p.testedSpecs, gpuLoad: e.target.value },
                        }))
                      }
                      placeholder="96%"
                    />
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-neon-green">
                  GPU Tier Preset Recommendations
                </h3>
                <div className="space-y-3">
                  <div>
                    <label className={labelCls}>RTX 40 / 50 Series</label>
                    <input
                      className={inputCls}
                      value={form.presets.rtx40}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, presets: { ...p.presets, rtx40: e.target.value } }))
                      }
                    />
                  </div>
                  <div>
                    <label className={labelCls}>RTX 30 Series</label>
                    <input
                      className={inputCls}
                      value={form.presets.rtx30}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, presets: { ...p.presets, rtx30: e.target.value } }))
                      }
                    />
                  </div>
                  <div>
                    <label className={labelCls}>GTX / Entry Tier</label>
                    <input
                      className={inputCls}
                      value={form.presets.gtx}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, presets: { ...p.presets, gtx: e.target.value } }))
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "overview" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neon-green/25 bg-neon-green/5 p-3.5">
                <div>
                  <p className="text-sm font-medium text-white">AI Overview Generator</p>
                  <p className="text-xs text-zinc-400">
                    Auto-fill summary, story, gameplay loop, and 4 key mechanics using NVIDIA NIM /
                    Llama.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateOverview}
                  disabled={generatingAI}
                  className="inline-flex items-center gap-2 rounded-lg bg-neon-green px-3.5 py-2 text-xs font-semibold text-black transition hover:bg-neon-yellow disabled:opacity-60"
                >
                  {generatingAI ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {generatingAI ? "Generating..." : "Generate with AI"}
                </button>
              </div>

              <div>
                <label className={labelCls}>Short Overview *</label>
                <textarea
                  rows={2}
                  className={inputCls}
                  value={form.overview}
                  onChange={(e) => setForm((p) => ({ ...p, overview: e.target.value }))}
                  placeholder="Concise 1–2 sentence overview displayed on cards and header."
                />
              </div>
              <div>
                <label className={labelCls}>Story & Premise</label>
                <textarea
                  rows={3}
                  className={inputCls}
                  value={form.detailedOverview.story}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      detailedOverview: { ...p.detailedOverview, story: e.target.value },
                    }))
                  }
                />
              </div>
              <div>
                <label className={labelCls}>Gameplay Loop</label>
                <textarea
                  rows={3}
                  className={inputCls}
                  value={form.detailedOverview.gameplayLoop}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      detailedOverview: { ...p.detailedOverview, gameplayLoop: e.target.value },
                    }))
                  }
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                    Key Mechanics ({form.detailedOverview.keyMechanics.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        detailedOverview: {
                          ...p.detailedOverview,
                          keyMechanics: [
                            ...p.detailedOverview.keyMechanics,
                            { name: "", desc: "" },
                          ],
                        },
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-xs text-zinc-300 hover:border-neon-green/50 hover:text-neon-green"
                  >
                    <Plus className="h-3 w-3" /> Add Mechanic
                  </button>
                </div>
                <div className="space-y-2.5">
                  {form.detailedOverview.keyMechanics.map((mech, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 gap-2 rounded-lg border border-white/10 bg-black/30 p-3 sm:grid-cols-[1fr_2fr_auto]"
                    >
                      <input
                        className={inputCls}
                        value={mech.name}
                        placeholder="Mechanic name"
                        onChange={(e) => {
                          const next = [...form.detailedOverview.keyMechanics];
                          next[idx] = { ...next[idx], name: e.target.value };
                          setForm((p) => ({
                            ...p,
                            detailedOverview: { ...p.detailedOverview, keyMechanics: next },
                          }));
                        }}
                      />
                      <input
                        className={inputCls}
                        value={mech.desc}
                        placeholder="Description"
                        onChange={(e) => {
                          const next = [...form.detailedOverview.keyMechanics];
                          next[idx] = { ...next[idx], desc: e.target.value };
                          setForm((p) => ({
                            ...p,
                            detailedOverview: { ...p.detailedOverview, keyMechanics: next },
                          }));
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = form.detailedOverview.keyMechanics.filter(
                            (_, i) => i !== idx
                          );
                          setForm((p) => ({
                            ...p,
                            detailedOverview: { ...p.detailedOverview, keyMechanics: next },
                          }));
                        }}
                        className="rounded-lg p-2 text-zinc-500 hover:bg-red-500/10 hover:text-red-400"
                        aria-label="Remove mechanic"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "media" && (
            <div className="space-y-5">
              {/* Cover Image */}
              <div className="rounded-xl border border-white/10 bg-black/30 p-4">
                <label className={labelCls}>Cover Image URL or Path</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    className={inputCls}
                    value={form.coverImage}
                    onChange={(e) => setForm((p) => ({ ...p, coverImage: e.target.value }))}
                    placeholder="/games/my-game.webp or https://..."
                  />
                  <button
                    type="button"
                    onClick={() => triggerUpload("coverImage")}
                    disabled={uploadingField === "coverImage"}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:border-neon-green/50 hover:text-neon-green disabled:opacity-60"
                  >
                    {uploadingField === "coverImage" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    Upload
                  </button>
                </div>
                {form.coverImage && (
                  <img
                    src={form.coverImage}
                    alt="Cover preview"
                    className="mt-3 h-36 w-full rounded-lg border border-white/10 object-cover sm:w-64"
                  />
                )}
              </div>

              {/* Gameplay GIF / Video */}
              <div className="rounded-xl border border-white/10 bg-black/30 p-4">
                <label className={labelCls}>Gameplay GIF / Video URL (optional)</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    className={inputCls}
                    value={form.gameplayGif}
                    onChange={(e) => setForm((p) => ({ ...p, gameplayGif: e.target.value }))}
                    placeholder="https://... or upload gif/mp4/webm"
                  />
                  <button
                    type="button"
                    onClick={() => triggerUpload("gameplayGif")}
                    disabled={uploadingField === "gameplayGif"}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:border-neon-green/50 hover:text-neon-green disabled:opacity-60"
                  >
                    {uploadingField === "gameplayGif" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    Upload
                  </button>
                </div>
              </div>

              {/* Screenshots */}
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                    Screenshots ({form.screenshots.length})
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => batchFileInputRef.current?.click()}
                      disabled={uploadingField === "screenshots-batch"}
                      className="inline-flex items-center gap-1.5 rounded-md border border-neon-green/40 bg-neon-green/10 px-2.5 py-1 text-xs font-semibold text-neon-green hover:bg-neon-green/20 disabled:opacity-60"
                    >
                      {uploadingField === "screenshots-batch" ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Upload className="h-3 w-3" />
                      )}
                      {uploadingField === "screenshots-batch" ? "Uploading..." : "Upload Multiple"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((p) => ({
                          ...p,
                          screenshots: [...p.screenshots, { src: "", title: "", desc: "" }],
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-xs text-zinc-300 hover:border-neon-green/50 hover:text-neon-green"
                    >
                      <Plus className="h-3 w-3" /> Add Empty
                    </button>
                  </div>
                </div>
                <div className="space-y-3">
                  {form.screenshots.map((shot, idx) => (
                    <div
                      key={idx}
                      className="space-y-2 rounded-xl border border-white/10 bg-black/30 p-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          className={inputCls}
                          value={shot.src}
                          placeholder="/screenshots/... or https://..."
                          onChange={(e) => {
                            const next = [...form.screenshots];
                            next[idx] = { ...next[idx], src: e.target.value };
                            setForm((p) => ({ ...p, screenshots: next }));
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => triggerUpload("screenshot", idx)}
                          disabled={uploadingField === `screenshot-${idx}`}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs text-white hover:border-neon-green/50 hover:text-neon-green"
                        >
                          {uploadingField === `screenshot-${idx}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          Upload
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((p) => ({
                              ...p,
                              screenshots: p.screenshots.filter((_, i) => i !== idx),
                            }))
                          }
                          className="rounded-lg p-2 text-zinc-500 hover:bg-red-500/10 hover:text-red-400"
                          aria-label="Remove screenshot"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          className={inputCls}
                          value={shot.title}
                          placeholder="Screenshot title"
                          onChange={(e) => {
                            const next = [...form.screenshots];
                            next[idx] = { ...next[idx], title: e.target.value };
                            setForm((p) => ({ ...p, screenshots: next }));
                          }}
                        />
                        <input
                          className={inputCls}
                          value={shot.desc}
                          placeholder="Caption / telemetry note"
                          onChange={(e) => {
                            const next = [...form.screenshots];
                            next[idx] = { ...next[idx], desc: e.target.value };
                            setForm((p) => ({ ...p, screenshots: next }));
                          }}
                        />
                      </div>
                      {shot.src && (
                        <img
                          src={shot.src}
                          alt={shot.title || "Screenshot preview"}
                          className="h-24 w-44 rounded-md border border-white/10 object-cover"
                        />
                      )}
                    </div>
                  ))}
                  {form.screenshots.length === 0 && (
                    <p className="rounded-lg border border-dashed border-white/10 py-6 text-center text-xs text-zinc-500">
                      No screenshots added yet.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "features" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-400">
                  Verified hardware and driver features shown on the benchmark profile.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setForm((p) => ({
                      ...p,
                      features: [...p.features, { name: "", desc: "", active: true }],
                    }))
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:border-neon-green/50 hover:text-neon-green"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Feature
                </button>
              </div>
              {form.features.map((feat, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-white/10 bg-black/30 p-3 sm:grid-cols-[1fr_2fr_auto_auto]"
                >
                  <input
                    className={inputCls}
                    value={feat.name}
                    placeholder="Feature name"
                    onChange={(e) => {
                      const next = [...form.features];
                      next[idx] = { ...next[idx], name: e.target.value };
                      setForm((p) => ({ ...p, features: next }));
                    }}
                  />
                  <input
                    className={inputCls}
                    value={feat.desc}
                    placeholder="Description"
                    onChange={(e) => {
                      const next = [...form.features];
                      next[idx] = { ...next[idx], desc: e.target.value };
                      setForm((p) => ({ ...p, features: next }));
                    }}
                  />
                  <label className="flex cursor-pointer items-center gap-1.5 px-2 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={feat.active}
                      onChange={(e) => {
                        const next = [...form.features];
                        next[idx] = { ...next[idx], active: e.target.checked };
                        setForm((p) => ({ ...p, features: next }));
                      }}
                      className="h-4 w-4 accent-neon-green"
                    />
                    Active
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        features: p.features.filter((_, i) => i !== idx),
                      }))
                    }
                    className="rounded-lg p-2 text-zinc-500 hover:bg-red-500/10 hover:text-red-400"
                    aria-label="Remove feature"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-white/10 bg-black/30 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/5 hover:text-white"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-neon-green px-4 py-2 text-xs font-bold text-black transition hover:bg-neon-yellow disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {saving ? "Saving..." : isNew ? "Create Benchmark" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
