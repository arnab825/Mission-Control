import { NextResponse } from "next/server";
import {
  createAdminSessionToken,
  getAdminCredentials,
  safeEqual,
  saveAdminProfileToDB,
  setAdminCookie,
} from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

const OAUTH_STATE_COOKIE = "mc_oauth_state";

function getOrigin(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

function getCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

function redirectWithError(origin: string, code: string): NextResponse {
  const res = NextResponse.redirect(`${origin}/admin?oauth_error=${encodeURIComponent(code)}`);
  res.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}

export async function GET(request: Request) {
  const origin = getOrigin(request);
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    return redirectWithError(origin, "not_configured");
  }

  const allowedEmails = (process.env.ADMIN_ALLOWED_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (allowedEmails.length === 0) {
    return redirectWithError(origin, "no_allowlist");
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthErr = url.searchParams.get("error");
  const storedState = getCookie(request, OAUTH_STATE_COOKIE);

  if (oauthErr) {
    return redirectWithError(origin, "cancelled");
  }

  if (!code || !state || !storedState || !safeEqual(state, storedState)) {
    return redirectWithError(origin, "invalid_state");
  }

  try {
    const redirectUri = `${origin}/api/auth/admin/google/callback`;
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return redirectWithError(origin, "token_exchange_failed");
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      return redirectWithError(origin, "token_exchange_failed");
    }

    const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userRes.ok) {
      return redirectWithError(origin, "userinfo_failed");
    }

    const user = (await userRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    const email = (user.email || "").trim().toLowerCase();

    if (!email || !user.email_verified) {
      return redirectWithError(origin, "unverified_email");
    }

    if (!allowedEmails.includes(email)) {
      return redirectWithError(origin, "not_authorized");
    }

    const creds = await getAdminCredentials();
    if (!creds) {
      return redirectWithError(origin, "setup_required");
    }

    const googleProfile = {
      name: (user.name || email.split("@")[0] || "Admin").trim(),
      email,
      avatarUrl: user.picture || undefined,
      method: "google" as const,
    };

    try {
      await saveAdminProfileToDB({
        name: googleProfile.name,
        email: googleProfile.email,
        avatarUrl: googleProfile.avatarUrl,
      });
    } catch {
      // Non-fatal: still sign the user in with the Google session profile
    }

    const sessionToken = await createAdminSessionToken(creds, googleProfile);
    const response = NextResponse.redirect(`${origin}/admin`);
    response.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    setAdminCookie(response, sessionToken);
    return response;
  } catch (err) {
    console.error("[Google OAuth Callback]", err);
    return redirectWithError(origin, "server_error");
  }
}
