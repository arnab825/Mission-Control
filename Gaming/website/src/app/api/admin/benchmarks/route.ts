import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/mongodb";
import BenchmarkModel from "@/models/Benchmark";
import { ensureBenchmarksSeeded } from "@/lib/benchmarks-db";
import { requireAdmin } from "@/lib/admin-auth";
import {
  BenchmarkUpsertSchema,
  handleApiError,
  validateRequestBody,
} from "@/lib/api-validation";
import { BENCHMARK_PROFILES } from "@/data/benchmarks";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const authError = await requireAdmin(request);
    if (authError) return authError;

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json(
        { error: "Database connection unavailable. Check MONGODB_URI." },
        { status: 503 }
      );
    }

    await ensureBenchmarksSeeded();
    const docs = await BenchmarkModel.find({}).sort({ updatedAt: -1 }).lean();

    const benchmarks = docs.map((doc: any) => ({
      id: doc.id,
      name: doc.name,
      publisher: doc.publisher,
      releaseYear: doc.releaseYear || "2024",
      genre: doc.genre,
      api: doc.api,
      score: doc.score ?? 90,
      status: doc.status || "VERIFIED BENCHMARK",
      preset: doc.preset || "",
      overview: doc.overview || "",
      coverImage: doc.coverImage || `/games/${doc.id}.webp`,
      gameplayGif: doc.gameplayGif || "",
      dlssVersion: doc.dlssVersion || "DLSS 4",
      aiVisionStatus: doc.aiVisionStatus || "",
      storeRating: doc.storeRating || "",
      keyTech: doc.keyTech || [],
      hidden: Boolean(doc.hidden),
      isSeeded: Boolean(BENCHMARK_PROFILES[doc.id]),
      detailedOverview: doc.detailedOverview || {
        story: "",
        gameplayLoop: "",
        keyMechanics: [],
      },
      testedSpecs: doc.testedSpecs || {
        gpu: "",
        resolution: "",
        avgFps: "",
        vramUsed: "",
        latency: "",
        gpuLoad: "",
      },
      presets: doc.presets || { rtx40: "", rtx30: "", gtx: "" },
      features: doc.features || [],
      screenshots: doc.screenshots || [],
      averageRating: doc.averageRating ?? 4.9,
      totalRatings: doc.totalRatings ?? 0,
      recommendationRate: doc.recommendationRate ?? 98,
      avgReportedFps: doc.avgReportedFps ?? 60,
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
      createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
    }));

    const hiddenCount = benchmarks.filter((b) => b.hidden).length;

    return NextResponse.json({
      benchmarks,
      stats: {
        total: benchmarks.length,
        visible: benchmarks.length - hiddenCount,
        hidden: hiddenCount,
      },
    });
  } catch (error) {
    return handleApiError(
      "GET /api/admin/benchmarks",
      error,
      500,
      "Failed to load benchmarks."
    );
  }
}

export async function POST(request: Request) {
  try {
    const authError = await requireAdmin(request);
    if (authError) return authError;

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json(
        { error: "Database connection unavailable. Check MONGODB_URI." },
        { status: 503 }
      );
    }

    const rawBody = await request.json();
    const validation = validateRequestBody(BenchmarkUpsertSchema, rawBody);
    if (!validation.success) {
      return validation.response;
    }

    const data = validation.data;
    const existing = await BenchmarkModel.findOne({ id: data.id }).lean();
    if (existing) {
      return NextResponse.json(
        { error: `A benchmark with slug "${data.id}" already exists.` },
        { status: 409 }
      );
    }

    const created = await BenchmarkModel.create({
      ...data,
      coverImage: data.coverImage || `/games/${data.id}.webp`,
      averageRating: Math.round(((data.score || 90) / 20) * 10) / 10,
      totalRatings: 0,
      recommendationRate: 100,
      avgReportedFps: parseInt(data.testedSpecs?.avgFps || "60", 10) || 60,
    });

    revalidatePath("/games-tested");
    revalidatePath("/");

    return NextResponse.json(
      {
        benchmark: {
          ...created.toObject(),
          isSeeded: Boolean(BENCHMARK_PROFILES[created.id]),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(
      "POST /api/admin/benchmarks",
      error,
      500,
      "Failed to create benchmark."
    );
  }
}
