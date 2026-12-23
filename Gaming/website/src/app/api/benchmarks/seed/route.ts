import { NextResponse } from "next/server";
import { ensureBenchmarksSeeded } from "@/lib/benchmarks-db";
import { handleApiError } from "@/lib/api-validation";
import { requireAdmin } from "@/lib/admin-auth";

export async function POST(request: Request) {
  try {
    const authError = await requireAdmin(request);
    if (authError) return authError;

    await ensureBenchmarksSeeded();
    return NextResponse.json({
      success: true,
      message: "MongoDB benchmark profiles seeded successfully (existing records preserved).",
    });
  } catch (error: unknown) {
    return handleApiError("POST /api/benchmarks/seed", error, 500, "Failed to seed benchmarks.");
  }
}
