import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import connectDB from "@/lib/mongodb";
import BenchmarkModel from "@/models/Benchmark";
import { requireAdmin } from "@/lib/admin-auth";
import {
  BenchmarkUpsertSchema,
  handleApiError,
  validateRequestBody,
} from "@/lib/api-validation";
import { BENCHMARK_PROFILES } from "@/data/benchmarks";

export const dynamic = "force-dynamic";

function cleanSlugParam(rawId: string): string {
  return decodeURIComponent(rawId).trim().toLowerCase().slice(0, 80);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    const slug = cleanSlugParam(id);
    const doc = await BenchmarkModel.findOne({ id: slug }).lean();
    if (!doc) {
      return NextResponse.json({ error: "Benchmark not found." }, { status: 404 });
    }

    return NextResponse.json({
      benchmark: {
        ...doc,
        isSeeded: Boolean(BENCHMARK_PROFILES[slug]),
      },
    });
  } catch (error) {
    return handleApiError(
      "GET /api/admin/benchmarks/[id]",
      error,
      500,
      "Failed to load benchmark."
    );
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    const slug = cleanSlugParam(id);
    const rawBody = await request.json();
    const validation = validateRequestBody(BenchmarkUpsertSchema, {
      ...rawBody,
      id: slug,
    });
    if (!validation.success) {
      return validation.response;
    }

    const data = validation.data;
    const updated = await BenchmarkModel.findOneAndUpdate(
      { id: slug },
      {
        $set: {
          ...data,
          coverImage: data.coverImage || `/games/${slug}.webp`,
          avgReportedFps: parseInt(data.testedSpecs?.avgFps || "60", 10) || 60,
        },
      },
      { returnDocument: "after", upsert: true }
    ).lean();

    try {
      revalidatePath("/games-tested");
      revalidatePath("/");
    } catch {
      // Cache revalidation should not fail a successful DB update
    }

    return NextResponse.json({
      benchmark: {
        ...updated,
        isSeeded: Boolean(BENCHMARK_PROFILES[slug]),
      },
    });
  } catch (error) {
    return handleApiError(
      "PUT /api/admin/benchmarks/[id]",
      error,
      500,
      "Failed to update benchmark."
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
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

    const { id } = await context.params;
    const slug = cleanSlugParam(id);
    const { searchParams } = new URL(request.url);
    const permanent = searchParams.get("permanent") === "true";
    const isSeeded = Boolean(BENCHMARK_PROFILES[slug]);

    // Seeded fallback games are soft-hidden by default so they don't resurrect from static files.
    if (isSeeded && !permanent) {
      await BenchmarkModel.findOneAndUpdate(
        { id: slug },
        { $set: { hidden: true } },
        { returnDocument: "after" }
      );
      revalidatePath("/games-tested");
      revalidatePath("/");
      return NextResponse.json({ success: true, hidden: true, id: slug });
    }

    const deleted = await BenchmarkModel.findOneAndDelete({ id: slug });
    if (!deleted) {
      return NextResponse.json({ error: "Benchmark not found." }, { status: 404 });
    }

    try {
      revalidatePath("/games-tested");
      revalidatePath("/");
    } catch {
      // Cache revalidation should not fail a successful DB update
    }

    return NextResponse.json({ success: true, deleted: true, id: slug });
  } catch (error) {
    return handleApiError(
      "DELETE /api/admin/benchmarks/[id]",
      error,
      500,
      "Failed to delete benchmark."
    );
  }
}
