import { NextResponse } from "next/server";
import {
  clearAdminCookie,
  createAdminSessionToken,
  getAdminCookieFromRequest,
  getAdminCredentials,
  getAdminSession,
  getStoredAdminProfile,
  requireAdmin,
  saveAdminPasswordToDB,
  saveAdminProfileToDB,
  setAdminCookie,
  verifyAdminSessionToken,
  verifyPasswordAgainstCredentials,
} from "@/lib/admin-auth";
import {
  AdminChangePasswordSchema,
  AdminLoginSchema,
  AdminProfileUpdateSchema,
  AdminSetupSchema,
  checkAccountRateLimit,
  handleApiError,
  validateRequestBody,
} from "@/lib/api-validation";
import connectDB, { getLastDbErrorKind } from "@/lib/mongodb";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const googleEnabled = Boolean(
      process.env.GOOGLE_CLIENT_ID?.trim() &&
        process.env.GOOGLE_CLIENT_SECRET?.trim() &&
        process.env.ADMIN_ALLOWED_EMAILS?.trim()
    );
    const creds = await getAdminCredentials();
    if (!creds) {
      const conn = await connectDB();
      return NextResponse.json({
        authenticated: false,
        configured: false,
        needsSetup: Boolean(conn),
        dbUnavailable: !conn,
        dbErrorKind: conn ? null : getLastDbErrorKind(),
        googleEnabled,
      });
    }

    const token = getAdminCookieFromRequest(request);
    const session = await getAdminSession(token, creds);
    let profile = null;
    if (session.valid) {
      if (session.profile?.method === "google") {
        // Keep Google sessions strictly isolated to their own signed profile claims.
        profile = {
          name: session.profile.name,
          email: session.profile.email,
          avatarUrl: session.profile.avatarUrl,
          method: "google" as const,
        };
      } else {
        const stored = await getStoredAdminProfile("password");
        profile = {
          name: stored.name,
          email: stored.email,
          avatarUrl: stored.avatarUrl,
          method: "password" as const,
        };
      }
    }
    return NextResponse.json({
      authenticated: session.valid,
      configured: true,
      needsSetup: false,
      source: creds.source,
      googleEnabled,
      profile,
    });
  } catch (error) {
    return handleApiError("GET /api/auth/admin", error, 500, "Failed to verify session.");
  }
}

export async function POST(request: Request) {
  try {
    const rateLimit = checkAccountRateLimit("admin_login", {
      windowMs: Number(process.env.RATE_LIMIT_AUTH_WINDOW_MS || 60000),
      maxRequests: Number(process.env.RATE_LIMIT_AUTH_MAX || 8),
    });
    if (!rateLimit.allowed && rateLimit.response) {
      return rateLimit.response;
    }

    const creds = await getAdminCredentials();
    if (!creds) {
      return NextResponse.json(
        { error: "No admin password is set yet. Please create one first." },
        { status: 400 }
      );
    }

    const rawBody = await request.json();
    const validation = validateRequestBody(AdminLoginSchema, rawBody);
    if (!validation.success) {
      return validation.response;
    }

    const valid = await verifyPasswordAgainstCredentials(validation.data.password, creds);
    if (!valid) {
      return NextResponse.json({ error: "Invalid admin password." }, { status: 401 });
    }

    const profile = await getStoredAdminProfile("password");
    const token = await createAdminSessionToken(creds, profile);
    const response = NextResponse.json({ authenticated: true, source: creds.source, profile });
    setAdminCookie(response, token);
    return response;
  } catch (error) {
    return handleApiError("POST /api/auth/admin", error, 500, "Failed to sign in.");
  }
}

/**
 * PUT handles:
 * 1. First-time admin password setup (only when no password is configured yet)
 * 2. Changing the admin password (only when signed in + current password matches)
 */
export async function PUT(request: Request) {
  try {
    const rateLimit = checkAccountRateLimit("admin_password_update", {
      windowMs: Number(process.env.RATE_LIMIT_AUTH_WINDOW_MS || 60000),
      maxRequests: Number(process.env.RATE_LIMIT_AUTH_MAX || 8),
    });
    if (!rateLimit.allowed && rateLimit.response) {
      return rateLimit.response;
    }

    const rawBody = await request.json();
    const existingCreds = await getAdminCredentials();

    // Case 1: First-time setup (no password set in DB or env)
    if (!existingCreds) {
      const validation = validateRequestBody(AdminSetupSchema, rawBody);
      if (!validation.success) {
        return validation.response;
      }

      const newCreds = await saveAdminPasswordToDB(validation.data.password);
      const token = await createAdminSessionToken(newCreds);
      const response = NextResponse.json({
        authenticated: true,
        configured: true,
        source: "db",
      });
      setAdminCookie(response, token);
      return response;
    }

    // Case 2: Password already exists — must be authenticated and provide current password
    const token = getAdminCookieFromRequest(request);
    const authenticated = await verifyAdminSessionToken(token, existingCreds);
    if (!authenticated) {
      return NextResponse.json(
        { error: "Unauthorized. Sign in before changing the admin password." },
        { status: 401 }
      );
    }

    const validation = validateRequestBody(AdminChangePasswordSchema, rawBody);
    if (!validation.success) {
      return validation.response;
    }

    const currentMatches = await verifyPasswordAgainstCredentials(
      validation.data.currentPassword,
      existingCreds
    );
    if (!currentMatches) {
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 401 });
    }

    const newCreds = await saveAdminPasswordToDB(validation.data.newPassword);
    const newToken = await createAdminSessionToken(newCreds);
    const response = NextResponse.json({
      authenticated: true,
      updated: true,
      source: "db",
    });
    setAdminCookie(response, newToken);
    return response;
  } catch (error) {
    return handleApiError("PUT /api/auth/admin", error, 500, "Failed to update admin password.");
  }
}

export async function PATCH(request: Request) {
  try {
    const authError = await requireAdmin(request);
    if (authError) return authError;

    const rawBody = await request.json();
    const validation = validateRequestBody(AdminProfileUpdateSchema, rawBody);
    if (!validation.success) {
      return validation.response;
    }

    const creds = await getAdminCredentials();
    if (!creds) {
      return NextResponse.json({ error: "Admin session unavailable." }, { status: 401 });
    }

    const existingToken = getAdminCookieFromRequest(request);
    const session = await getAdminSession(existingToken, creds);
    const method = session.profile?.method || "password";
    const profile =
      method === "google"
        ? {
            name: validation.data.name.trim(),
            email: validation.data.email.trim().toLowerCase(),
            avatarUrl: validation.data.avatarUrl.trim() || undefined,
            method: "google" as const,
          }
        : { ...(await saveAdminProfileToDB(validation.data)), method: "password" as const };

    const token = await createAdminSessionToken(creds, profile);
    const response = NextResponse.json({ profile });
    setAdminCookie(response, token);
    return response;
  } catch (error) {
    return handleApiError("PATCH /api/auth/admin", error, 500, "Failed to update profile.");
  }
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false });
  clearAdminCookie(response);
  return response;
}
