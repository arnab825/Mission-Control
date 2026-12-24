import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import connectDB from "@/lib/mongodb";
import AdminConfigModel from "@/models/AdminConfig";
import {
  createAdminSessionToken,
  generateSessionSecret,
  hashAdminPassword,
  safeEqual,
  setAdminCookie,
} from "@/lib/admin-auth";
import {
  AdminResetConfirmSchema,
  AdminResetRequestSchema,
  checkAccountRateLimit,
  handleApiError,
  validateRequestBody,
} from "@/lib/api-validation";

export const dynamic = "force-dynamic";

const RESET_TTL_MS = 15 * 60 * 1000; // 15 minutes
const GENERIC_RESET_MESSAGE =
  "If that email is registered as an admin, a password reset link has been sent.";

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

function getAllowedAdminEmails(): string[] {
  const list = (process.env.ADMIN_ALLOWED_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const contact = process.env.CONTACT_EMAIL?.trim().toLowerCase();
  if (list.length === 0 && contact) {
    return [contact];
  }
  return list;
}

function getOrigin(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

/**
 * POST /api/auth/admin/reset
 * Sends a single-use password reset link (15-min expiry) to a registered admin email.
 */
export async function POST(request: Request) {
  try {
    const rawBody = await request.json();
    const validation = validateRequestBody(AdminResetRequestSchema, rawBody);
    if (!validation.success) {
      return validation.response;
    }

    const email = validation.data.email.toLowerCase();
    const rateLimit = checkAccountRateLimit(`admin_reset:${email}`, {
      windowMs: Number(process.env.RATE_LIMIT_AUTH_WINDOW_MS || 60000),
      maxRequests: 4,
    });
    if (!rateLimit.allowed && rateLimit.response) {
      return rateLimit.response;
    }

    const allowedEmails = getAllowedAdminEmails();
    const smtpHost = process.env.SMTP_HOST?.trim();
    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    const smtpPort = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587;

    if (!smtpHost || !smtpUser || !smtpPass) {
      return NextResponse.json(
        { error: "Password reset email is not configured on this server." },
        { status: 503 }
      );
    }

    // Never reveal whether the email matched an admin account.
    if (!allowedEmails.includes(email)) {
      return NextResponse.json({ success: true, message: GENERIC_RESET_MESSAGE });
    }

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json(
        { error: "Database connection unavailable. Please try again later." },
        { status: 503 }
      );
    }

    const rawToken = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    const tokenHash = await sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);

    const existing = await AdminConfigModel.findOne({ key: "primary" });
    if (existing) {
      existing.resetTokenHash = tokenHash;
      existing.resetTokenExpiresAt = expiresAt;
      await existing.save();
    } else {
      // Allow reset to bootstrap password if an admin config doc doesn't exist yet.
      const { hash, salt, iterations } = await hashAdminPassword(generateSessionSecret());
      await AdminConfigModel.create({
        key: "primary",
        passwordHash: hash,
        passwordSalt: salt,
        iterations,
        sessionSecret: generateSessionSecret(),
        resetTokenHash: tokenHash,
        resetTokenExpiresAt: expiresAt,
      });
    }

    const origin = getOrigin(request);
    const resetUrl = `${origin}/admin?reset_token=${encodeURIComponent(rawToken)}`;

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });

    await transporter.sendMail({
      from: `"Mission Control" <${smtpUser}>`,
      to: email,
      subject: "Reset your Mission Control Admin Password",
      text: `You requested a password reset for the Mission Control Admin Dashboard.\n\nReset link (valid for 15 minutes):\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #0e0f12; color: #f4f4f5; border: 1px solid #27272a; border-radius: 12px;">
          <h2 style="margin: 0 0 12px; color: #ffffff;">Reset Admin Password</h2>
          <p style="margin: 0 0 20px; color: #a1a1aa; font-size: 14px; line-height: 1.6;">
            You requested a password reset for the Mission Control Admin Dashboard. This link is valid for <strong>15 minutes</strong>.
          </p>
          <a href="${resetUrl}" style="display: inline-block; padding: 10px 20px; background: #76b900; color: #000000; text-decoration: none; font-weight: 600; border-radius: 8px; font-size: 14px;">
            Set New Password
          </a>
          <p style="margin: 20px 0 0; color: #71717a; font-size: 12px;">
            If you did not request this reset, you can safely ignore this email.
          </p>
        </div>
      `,
    });

    return NextResponse.json({ success: true, message: GENERIC_RESET_MESSAGE });
  } catch (error) {
    return handleApiError(
      "POST /api/auth/admin/reset",
      error,
      500,
      "Failed to process password reset request."
    );
  }
}

/**
 * PUT /api/auth/admin/reset
 * Verifies the single-use reset token, updates the password, invalidates old sessions, and signs in.
 */
export async function PUT(request: Request) {
  try {
    const rateLimit = checkAccountRateLimit("admin_reset_confirm", {
      windowMs: Number(process.env.RATE_LIMIT_AUTH_WINDOW_MS || 60000),
      maxRequests: 10,
    });
    if (!rateLimit.allowed && rateLimit.response) {
      return rateLimit.response;
    }

    const rawBody = await request.json();
    const validation = validateRequestBody(AdminResetConfirmSchema, rawBody);
    if (!validation.success) {
      return validation.response;
    }

    const conn = await connectDB();
    if (!conn) {
      return NextResponse.json(
        { error: "Database connection unavailable. Please try again later." },
        { status: 503 }
      );
    }

    const doc = (await AdminConfigModel.findOne({ key: "primary" }).lean()) as {
      resetTokenHash?: string;
      resetTokenExpiresAt?: Date | string;
    } | null;

    if (!doc?.resetTokenHash || !doc?.resetTokenExpiresAt) {
      return NextResponse.json(
        { error: "Reset link is invalid or has already been used." },
        { status: 400 }
      );
    }

    const expiresMs = new Date(doc.resetTokenExpiresAt).getTime();
    if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) {
      return NextResponse.json(
        { error: "Reset link has expired. Please request a new one." },
        { status: 400 }
      );
    }

    const providedHash = await sha256Hex(validation.data.token);
    if (!safeEqual(providedHash, doc.resetTokenHash)) {
      return NextResponse.json(
        { error: "Reset link is invalid or has already been used." },
        { status: 400 }
      );
    }

    const { hash, salt, iterations } = await hashAdminPassword(validation.data.newPassword);
    const sessionSecret = generateSessionSecret();

    await AdminConfigModel.findOneAndUpdate(
      { key: "primary" },
      {
        $set: {
          passwordHash: hash,
          passwordSalt: salt,
          iterations,
          sessionSecret,
        },
        $unset: {
          resetTokenHash: "",
          resetTokenExpiresAt: "",
        },
      }
    );

    const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
    const signingSecret = `mc-admin-v1:${envSecret || sessionSecret}:${hash.slice(0, 16)}`;
    const sessionToken = await createAdminSessionToken({
      source: "db",
      signingSecret,
      passwordHash: hash,
      passwordSalt: salt,
      iterations,
    });

    const response = NextResponse.json({ authenticated: true, reset: true });
    setAdminCookie(response, sessionToken);
    return response;
  } catch (error) {
    return handleApiError(
      "PUT /api/auth/admin/reset",
      error,
      500,
      "Failed to reset admin password."
    );
  }
}
