import { z } from "zod";
import { NextResponse } from "next/server";

// ── Contact Submission Schema ────────────────────────────────────────────────
export const ContactSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(100, "Name too long"),
    email: z.string().trim().email("Invalid email address").max(254, "Email too long"),
    subject: z.string().trim().max(150, "Subject too long").default("General Support Inquiry"),
    message: z
      .string()
      .trim()
      .min(5, "Message must be at least 5 characters")
      .max(5000, "Message too long"),
  })
  .strict();

// ── Issue Tracker Schemas ────────────────────────────────────────────────────
export const IssueSpecsSchema = z
  .object({
    os: z.string().trim().min(1, "OS is required").max(100),
    osVersion: z.string().trim().min(1, "OS Version is required").max(100),
    cpu: z.string().trim().min(1, "CPU is required").max(150),
    gpu: z.string().trim().min(1, "GPU is required").max(150),
    gpuDriver: z.string().trim().max(100).default("Unknown"),
    ramGB: z.coerce
      .number()
      .positive("RAM must be positive")
      .max(1024, "RAM exceeds realistic boundary"),
    appVersion: z.string().trim().min(1, "App Version is required").max(50),
  })
  .strict();

export const IssueCreateSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters")
      .max(150, "Title too long"),
    description: z
      .string()
      .trim()
      .min(5, "Description must be at least 5 characters")
      .max(2500, "Description too long"),
    category: z.enum(["hardware", "glitch", "performance", "other"]),
    game: z.string().trim().max(100).default("General System"),
    author: z.string().trim().max(100).default("Operator"),
    specs: IssueSpecsSchema,
  })
  .strict();

export const IssueVoteSchema = z
  .object({
    issueId: z.string().trim().min(1, "Issue ID is required").max(64, "Invalid issue ID length"),
    voteType: z.enum(["up", "down"]),
  })
  .strict();

// ── Newsletter Subscription Schema ───────────────────────────────────────────
export const SubscribeSchema = z
  .object({
    email: z.string().trim().email("Invalid email address format").max(254, "Email too long"),
  })
  .strict();

// ── Support Chat Schema ──────────────────────────────────────────────────────
export const SupportChatMessageSchema = z
  .object({
    id: z.string().max(100).optional(),
    sender: z.enum(["user", "assistant", "system", "model"]),
    text: z.string().max(10000),
    timestamp: z.string().max(50).optional(),
  })
  .strict();

export const SupportChatSchema = z
  .object({
    message: z.string().trim().max(4000, "Message exceeds 4000 characters limit").default(""),
    name: z.string().trim().min(1, "Name is required").max(100, "Name too long"),
    email: z.string().trim().email("Invalid email address").max(254, "Email too long"),
    sessionId: z.string().trim().max(100).optional(),
    gender: z.enum(["male", "female", "unspecified"]).default("unspecified"),
    subscribeWeekly: z.boolean().default(true),
    fullHistory: z.array(SupportChatMessageSchema).max(50).optional(),
  })
  .strict();

// ── Benchmark Rating Schemas ─────────────────────────────────────────────────
export const BenchmarkVoteSchema = z
  .object({
    ratingId: z.string().trim().min(1, "Rating ID is required").max(64),
    voteType: z.enum(["up", "down"]),
  })
  .strict();

export const BenchmarkRatingCreateSchema = z
  .object({
    gameSlug: z.string().trim().min(1, "Game slug is required").max(100),
    userRating: z.coerce
      .number()
      .min(1, "Rating must be between 1 and 5")
      .max(5, "Rating must be between 1 and 5"),
    fps: z.coerce.number().min(0).max(1000).optional(),
    resolution: z.string().trim().max(50).optional(),
    preset: z.string().trim().max(50).optional(),
    comment: z.string().trim().max(1000).optional(),
    specs: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const GameRatingSpecsSchema = z
  .object({
    gpu: z.string().trim().min(1, "GPU is required").max(100),
    cpu: z.string().trim().min(1, "CPU is required").max(100),
    ramGB: z.coerce.number().min(1).max(1024).default(16),
    resolution: z.string().trim().max(50).default("1440p"),
    fpsReported: z.coerce.number().min(0).max(1000).default(60),
    os: z.string().trim().max(100).default("Windows 11"),
    presetUsed: z.string().trim().max(100).default("Optimal Preset"),
  })
  .strict();

export const GameRatingMediaItemSchema = z
  .object({
    url: z.string().trim().min(1, "Media url is required").max(2000),
    type: z.enum(["image", "gif", "video"]),
    name: z.string().trim().max(100).optional(),
  })
  .strict();

export const GameRatingCreateSchema = z
  .object({
    gameId: z.string().trim().min(1, "gameId is required").max(100),
    gameName: z.string().trim().min(1, "gameName is required").max(150),
    userName: z.string().trim().max(100).default("Aero Operator"),
    rating: z.coerce.number().int("Rating must be an integer").min(1).max(5),
    title: z.string().trim().min(1, "title is required").max(120),
    review: z.string().trim().min(1, "review is required").max(2000),
    specs: GameRatingSpecsSchema,
    media: z.array(GameRatingMediaItemSchema).max(10).optional().default([]),
    recommend: z.boolean().default(true),
  })
  .strict();

export const GameRatingVoteSchema = z
  .object({
    ratingId: z.string().trim().min(1, "ratingId is required").max(64),
    voterId: z.string().trim().max(64).default("anonymous"),
  })
  .strict();

// ── Issue Diagnostic Schema ──────────────────────────────────────────────────
export const DiagnoseSpecsSchema = z
  .object({
    os: z.string().trim().max(100).optional(),
    osVersion: z.string().trim().max(100).optional(),
    cpu: z.string().trim().max(150).optional(),
    gpu: z.string().trim().max(150).optional(),
    gpuDriver: z.string().trim().max(100).optional(),
    ramGB: z.coerce.number().max(1024).optional(),
    appVersion: z.string().trim().max(50).optional(),
  })
  .strict();

export const DiagnoseMetricsSchema = z
  .object({
    fps: z.coerce.number().max(1000).optional(),
    vramUsed: z.coerce.number().max(131072).optional(),
    cpuPct: z.coerce.number().max(100).optional(),
    gpuTemp: z.coerce.number().max(150).optional(),
  })
  .strict();

export const DiagnoseSchema = z
  .object({
    rawError: z.string().trim().max(5000).optional().default(""),
    game: z.string().trim().max(150).optional().default("General System"),
    specs: DiagnoseSpecsSchema.optional().default({}),
    metrics: DiagnoseMetricsSchema.optional().default({}),
  })
  .strict();

// ── Download Type Schema ─────────────────────────────────────────────────────
export const DownloadTypeSchema = z.enum([
  "auto",
  "linux",
  "exe",
  "msi",
  "zip",
  "appimage",
  "deb",
  "rpm",
  "tar.gz",
  "tar",
  "tgz",
  "linux-zip",
  "linux_zip",
  "win-zip",
  "windows",
  "win",
]);

// ── Blob Pathname Schema ─────────────────────────────────────────────────────
export const BlobQuerySchema = z
  .object({
    pathname: z
      .string()
      .trim()
      .min(1, "Pathname is required")
      .max(256, "Pathname exceeds 256 characters")
      .regex(/^[a-zA-Z0-9_./-]+$/, "Invalid characters in pathname")
      .refine((val) => !val.includes(".."), "Directory traversal sequences not permitted"),
  })
  .strict();

// ── Utility to Escape Regex Inputs ───────────────────────────────────────────
export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ── Per-Account Dynamic Rate Limiter with Exponential Backoff ────────────────
interface AccountRateRecord {
  count: number;
  windowStart: number;
  violations: number;
  backoffUntil: number;
}

const accountStore = new Map<string, AccountRateRecord>();

export function checkAccountRateLimit(
  accountKey: string,
  options?: {
    windowMs?: number;
    maxRequests?: number;
    backoffBaseMs?: number;
    backoffMaxMs?: number;
  }
): { allowed: boolean; retryAfter?: number; response?: NextResponse } {
  const windowMs = options?.windowMs ?? Number(process.env.RATE_LIMIT_AUTH_WINDOW_MS || 60000);
  const maxRequests = options?.maxRequests ?? Number(process.env.RATE_LIMIT_AUTH_MAX || 10);
  const backoffBaseMs =
    options?.backoffBaseMs ?? Number(process.env.RATE_LIMIT_AUTH_BACKOFF_BASE_MS || 30000);
  const backoffMaxMs =
    options?.backoffMaxMs ?? Number(process.env.RATE_LIMIT_AUTH_BACKOFF_MAX_MS || 900000);

  const now = Date.now();
  const normalizedKey = accountKey.trim().toLowerCase();
  const record = accountStore.get(normalizedKey);

  if (!record) {
    accountStore.set(normalizedKey, {
      count: 1,
      windowStart: now,
      violations: 0,
      backoffUntil: 0,
    });
    return { allowed: true };
  }

  // Active exponential backoff
  if (record.backoffUntil > now) {
    const retryAfter = Math.ceil((record.backoffUntil - now) / 1000);
    return {
      allowed: false,
      retryAfter,
      response: NextResponse.json(
        {
          error: "Too Many Requests",
          message: `Account submission limit exceeded. Exponential backoff active. Retry in ${retryAfter} seconds.`,
          retryAfter,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfter) },
        }
      ),
    };
  }

  // Window reset
  if (now - record.windowStart > windowMs) {
    if (now - record.windowStart > windowMs * 3) {
      record.violations = 0;
    }
    record.count = 1;
    record.windowStart = now;
    return { allowed: true };
  }

  record.count += 1;
  if (record.count > maxRequests) {
    record.violations += 1;
    const backoffMs = Math.min(backoffMaxMs, backoffBaseMs * Math.pow(2, record.violations - 1));
    record.backoffUntil = now + backoffMs;
    const retryAfter = Math.ceil(backoffMs / 1000);
    return {
      allowed: false,
      retryAfter,
      response: NextResponse.json(
        {
          error: "Too Many Requests",
          message: `Account submission limit exceeded. Exponential backoff active. Retry in ${retryAfter} seconds.`,
          retryAfter,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfter) },
        }
      ),
    };
  }

  return { allowed: true };
}

// ── Standard Production Safe Error Formatter ─────────────────────────────────
/**
 * Safely logs the full error server-side and returns a sanitized, generic error
 * message to the client, preventing any database, stack trace, or internal path leakage.
 */
export function handleApiError(
  context: string,
  error: unknown,
  status: number = 500,
  userMessage?: string
): NextResponse {
  console.error(`[API Error: ${context}]`, error);

  const genericMessage =
    userMessage ||
    (status === 400
      ? "Invalid request parameters."
      : status === 401
        ? "Unauthorized request."
        : status === 404
          ? "Requested resource not found."
          : "An internal error occurred while processing your request. Please try again later.");

  return NextResponse.json({ error: genericMessage }, { status });
}

/**
 * Helper to validate request payload with a Zod schema and immediately return 400 if invalid.
 */
export function validateRequestBody<T>(
  schema: z.ZodType<T>,
  data: unknown
): { success: true; data: T } | { success: false; response: NextResponse } {
  const result = schema.safeParse(data);
  if (!result.success) {
    const firstError = result.error.issues?.[0]?.message || "Validation failed";
    return {
      success: false,
      response: NextResponse.json({ error: `Validation Error: ${firstError}` }, { status: 400 }),
    };
  }
  return { success: true, data: result.data };
}

// ── Distributed Node & Library Sync Schemas ────────────────────────────────
export const NodeStorageSchema = z
  .object({
    total: z.coerce.number().nonnegative().default(0),
    used: z.coerce.number().nonnegative().default(0),
    free: z.coerce.number().nonnegative().default(0),
  })
  .passthrough();

export const NodeRegisterSchema = z
  .object({
    nodeId: z.string().trim().max(64).optional().nullable(),
    node_id: z.string().trim().max(64).optional().nullable(),
    name: z.string().trim().min(1, "Node name is required").max(100),
    hostname: z.string().trim().max(100).optional().default(""),
    ip: z.string().trim().max(45).optional().default(""),
    clerkId: z.string().trim().max(100).optional().default(""),
    clerk_id: z.string().trim().max(100).optional().default(""),
    authProvider: z.string().trim().max(50).optional().default(""),
    auth_provider: z.string().trim().max(50).optional().default(""),
    platform: z.string().trim().max(50).optional().default("win32"),
    version: z.string().trim().max(50).optional().default("1.0.0"),
    storage: NodeStorageSchema.default({ total: 0, used: 0, free: 0 }),
    scanPaths: z.array(z.string().max(500)).max(100).optional().default([]),
    metadata: z.record(z.string(), z.any()).optional().default({}),
  })
  .passthrough();

export const NodeHeartbeatSchema = z
  .object({
    ip: z.string().trim().max(45).optional().default(""),
    storage: NodeStorageSchema.optional().default({ total: 0, used: 0, free: 0 }),
    status: z.enum(["online", "offline", "syncing"]).optional().default("online"),
  })
  .passthrough();

export const NodeSyncInstallationSchema = z
  .object({
    title: z.string().trim().min(1).max(250),
    store: z.string().trim().max(50).optional().default("manual"),
    store_app_id: z.any().optional(),
    storeAppId: z.any().optional(),
    install_path: z.string().trim().max(1000).optional(),
    installPath: z.string().trim().max(1000).optional(),
    exe_path: z.string().trim().max(1000).optional().nullable(),
    exePath: z.string().trim().max(1000).optional().nullable(),
    version: z.string().trim().max(50).optional().nullable(),
    size_bytes: z.coerce.number().nonnegative().optional().default(0),
    sizeBytes: z.coerce.number().nonnegative().optional().default(0),
    developer: z.string().trim().max(150).optional().nullable(),
    publisher: z.string().trim().max(150).optional().nullable(),
    release_date: z.string().trim().max(50).optional().nullable(),
    releaseDate: z.string().trim().max(50).optional().nullable(),
    genres: z.array(z.string().max(50)).max(20).optional().default([]),
    tags: z.array(z.string().max(50)).max(50).optional().default([]),
    features: z.array(z.string().max(50)).max(50).optional().default([]),
    cover_url: z.string().trim().max(1000).optional().nullable(),
    coverUrl: z.string().trim().max(1000).optional().nullable(),
    banner_url: z.string().trim().max(1000).optional().nullable(),
    bannerUrl: z.string().trim().max(1000).optional().nullable(),
    summary: z.string().max(5000).optional().nullable(),
    metadata: z.record(z.string(), z.any()).optional().default({}),
  })
  .passthrough();

export const NodeSyncSchema = z
  .object({
    installations: z.array(NodeSyncInstallationSchema).max(5000),
  })
  .passthrough();

// ── Admin Auth & Benchmark Management Schemas ────────────────────────────────
export const AdminLoginSchema = z
  .object({
    password: z.string().min(1, "Password is required").max(256, "Password too long"),
  })
  .strict();

export const AdminSetupSchema = z
  .object({
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(256, "Password too long"),
    confirmPassword: z.string().min(1, "Please confirm your password").max(256),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const AdminChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(256),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters")
      .max(256, "Password too long"),
    confirmPassword: z.string().min(1, "Please confirm your new password").max(256),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New passwords do not match",
    path: ["confirmPassword"],
  });

export const AdminResetRequestSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email address").max(254),
  })
  .strict();

export const AdminResetConfirmSchema = z
  .object({
    token: z.string().trim().min(32, "Invalid reset token").max(128),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters")
      .max(256, "Password too long"),
    confirmPassword: z.string().min(1, "Please confirm your new password").max(256),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New passwords do not match",
    path: ["confirmPassword"],
  });

export const AdminProfileUpdateSchema = z
  .object({
    name: z.string().trim().min(1, "Display name is required").max(100),
    email: z.string().trim().email("Enter a valid email address").max(254),
    avatarUrl: z.string().trim().max(2000).optional().default(""),
  })
  .strict();

export const BenchmarkGenerateOverviewSchema = z
  .object({
    name: z.string().trim().min(1, "Game name is required").max(150),
    publisher: z.string().trim().max(150).optional().default(""),
    genre: z.string().trim().max(100).optional().default(""),
    releaseYear: z.string().trim().max(40).optional().default(""),
  })
  .strict();

const BenchmarkMechanicSchema = z
  .object({
    name: z.string().trim().min(1, "Mechanic name is required").max(100),
    desc: z.string().trim().min(1, "Mechanic description is required").max(500),
  })
  .strict();

const BenchmarkFeatureSchema = z
  .object({
    name: z.string().trim().min(1, "Feature name is required").max(100),
    desc: z.string().trim().min(1, "Feature description is required").max(500),
    active: z.boolean().default(true),
  })
  .strict();

const DATA_MEDIA_URI_RE = /^data:(?:image\/(?:png|jpeg|jpg|webp|gif)|video\/(?:mp4|webm));base64,[A-Za-z0-9+/=]+$/;
const MAX_MEDIA_DATA_URI_CHARS = 8_000_000;

function isValidMediaSrc(val: string): boolean {
  if (!val) return true;
  if (val.startsWith("data:")) {
    return val.length <= MAX_MEDIA_DATA_URI_CHARS && DATA_MEDIA_URI_RE.test(val);
  }
  return val.length <= 2000;
}

const mediaSrcError =
  "Media URL/path must be <=2000 chars, or a valid base64 image/video data URI (<=8M chars).";

const BenchmarkScreenshotSchema = z
  .object({
    src: z
      .string()
      .trim()
      .min(1, "Screenshot URL or path is required")
      .refine(isValidMediaSrc, mediaSrcError),
    title: z.string().trim().min(1, "Screenshot title is required").max(120),
    desc: z.string().trim().max(500).default(""),
  })
  .strict();

export const BenchmarkUpsertSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(2, "Slug ID must be at least 2 characters")
      .max(80, "Slug ID too long")
      .regex(/^[a-z0-9-]+$/, "Slug ID may only contain lowercase letters, numbers, and hyphens"),
    name: z.string().trim().min(1, "Game name is required").max(150),
    publisher: z.string().trim().min(1, "Publisher is required").max(150),
    releaseYear: z.string().trim().max(50).default("2025"),
    genre: z.string().trim().min(1, "Genre is required").max(100),
    api: z.string().trim().min(1, "Graphics API is required").max(80),
    score: z.coerce.number().min(0).max(100).default(90),
    status: z.string().trim().max(60).default("VERIFIED BENCHMARK"),
    preset: z.string().trim().max(120).default("Ultra / DLSS Quality"),
    overview: z.string().trim().min(1, "Overview is required").max(1000),
    coverImage: z
      .string()
      .trim()
      .refine(isValidMediaSrc, mediaSrcError)
      .optional()
      .default(""),
    gameplayGif: z
      .string()
      .trim()
      .refine(isValidMediaSrc, mediaSrcError)
      .optional()
      .default(""),
    dlssVersion: z.string().trim().max(60).optional().default("DLSS 4"),
    aiVisionStatus: z.string().trim().max(120).optional().default(""),
    storeRating: z.string().trim().max(60).optional().default(""),
    keyTech: z.array(z.string().trim().min(1).max(60)).max(12).optional().default([]),
    hidden: z.boolean().optional().default(false),
    detailedOverview: z
      .object({
        story: z.string().trim().max(2500).default(""),
        gameplayLoop: z.string().trim().max(2500).default(""),
        keyMechanics: z.array(BenchmarkMechanicSchema).max(12).default([]),
      })
      .strict()
      .default({ story: "", gameplayLoop: "", keyMechanics: [] }),
    testedSpecs: z
      .object({
        gpu: z.string().trim().max(120).default("RTX 5050 Laptop GPU"),
        resolution: z.string().trim().max(80).default("1080p (1920x1080)"),
        avgFps: z.string().trim().max(40).default("60 FPS"),
        vramUsed: z.string().trim().max(60).default("5.5 GB / 8.0 GB"),
        latency: z.string().trim().max(40).default("12.0 ms"),
        gpuLoad: z.string().trim().max(40).default("95%"),
      })
      .strict(),
    presets: z
      .object({
        rtx40: z.string().trim().max(200).default("Ultra Ray Tracing + DLSS Quality"),
        rtx30: z.string().trim().max(200).default("High Settings + DLSS Quality"),
        gtx: z.string().trim().max(200).default("Medium Settings + FSR / Native 1080p"),
      })
      .strict(),
    features: z.array(BenchmarkFeatureSchema).max(20).default([]),
    screenshots: z.array(BenchmarkScreenshotSchema).max(20).default([]),
  })
  .strict();
