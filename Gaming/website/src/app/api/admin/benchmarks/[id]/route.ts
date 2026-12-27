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

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const validation = validateRequestBody(BenchmarkUpsertSchema, {
      ...(typeof rawBody === "object" && rawBody !== null ? rawBody : {}),
      id: slug,
    });
    if (!validation.success) {
      return validation.response;
    }

    const { id: _omitId, ...setFields } = validation.data;
    const updated = await BenchmarkModel.findOneAndUpdate(
      { id: slug },
      {
        $set: {
          ...setFields,
          coverImage: setFields.coverImage || `/games/${slug}.webp`,
          avgReportedFps: parseInt(setFields.testedSpecs?.avgFps || "60", 10) || 60,
        },
        $setOnInsert: { id: slug },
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
  } catch (error: unknown) {
    const errObj = error as { name?: string; code?: number; message?: string };
    const msg = errObj?.message || "";
    if (
      errObj?.code === 10334 ||
      /too large|exceeds.*size|BSONObj|DocumentTooLarge|RequestSizeTooLarge/i.test(msg)
    ) {
      return NextResponse.json(
        {
          error:
            "Benchmark payload exceeds the database document size limit. Try fewer or smaller screenshots.",
        },
        { status: 413 }
      );
    }
    if (errObj?.name === "ValidationError" || errObj?.name === "CastError") {
      return NextResponse.json(
        { error: "Benchmark data failed database schema validation." },
        { status: 400 }
      );
    }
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
