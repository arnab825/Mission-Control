import { NextResponse } from "next/server";
import connectDB from "./mongodb";
import AdminConfigModel from "@/models/AdminConfig";

export const ADMIN_COOKIE_NAME = "mc_admin_session";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const PBKDF2_ITERATIONS = 100000;

export interface AdminProfile {
  name: string;
  email?: string;
  avatarUrl?: string;
  method: "password" | "google";
}

export interface AdminCredentials {
  source: "db" | "env";
  signingSecret: string;
  passwordHash?: string;
  passwordSalt?: string;
  iterations?: number;
  envPassword?: string;
}

/**
 * Constant-time string comparison to reduce timing side-channel risk.
 */
export function safeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export async function hashAdminPassword(
  password: string,
  saltHex?: string,
  iterations: number = PBKDF2_ITERATIONS
): Promise<{ hash: string; salt: string; iterations: number }> {
  const saltBytes = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const saltBuffer = saltBytes.buffer.slice(
    saltBytes.byteOffset,
    saltBytes.byteOffset + saltBytes.byteLength
  ) as ArrayBuffer;
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBuffer,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return {
    hash: bytesToHex(new Uint8Array(derivedBits)),
    salt: bytesToHex(saltBytes),
    iterations,
  };
}

export function generateSessionSecret(): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
}

export async function getAdminCredentials(): Promise<AdminCredentials | null> {
  // 1. Prefer DB-stored admin password (set/updated from the dashboard itself)
  try {
    const conn = await connectDB();
    if (conn) {
      const doc = (await AdminConfigModel.findOne({ key: "primary" }).lean()) as {
        passwordHash?: string;
        passwordSalt?: string;
        iterations?: number;
        sessionSecret?: string;
      } | null;

      if (doc?.passwordHash && doc?.passwordSalt && doc?.sessionSecret) {
        const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
        // Mixing a prefix of passwordHash invalidates old cookies whenever password changes.
        const signingSecret = `mc-admin-v1:${envSecret || doc.sessionSecret}:${doc.passwordHash.slice(0, 16)}`;
        return {
          source: "db",
          signingSecret,
          passwordHash: doc.passwordHash,
          passwordSalt: doc.passwordSalt,
          iterations: doc.iterations || PBKDF2_ITERATIONS,
        };
      }
    }
  } catch (err) {
    console.warn("[admin-auth] Failed to read AdminConfig from DB:", err);
  }

  // 2. Fallback to ADMIN_PASSWORD env var if configured
  const envPassword = process.env.ADMIN_PASSWORD?.trim();
  if (envPassword) {
    const envSecret = process.env.ADMIN_SESSION_SECRET?.trim() || envPassword;
    return {
      source: "env",
      signingSecret: `mc-admin-v1:${envSecret}`,
      envPassword,
    };
  }

  return null;
}

export async function verifyPasswordAgainstCredentials(
  password: string,
  creds: AdminCredentials
): Promise<boolean> {
  if (creds.source === "db" && creds.passwordHash && creds.passwordSalt) {
    const derived = await hashAdminPassword(password, creds.passwordSalt, creds.iterations);
    return safeEqual(derived.hash, creds.passwordHash);
  }
  if (creds.source === "env" && creds.envPassword) {
    return safeEqual(password, creds.envPassword);
  }
  return false;
}

export async function getStoredAdminProfile(
  fallbackMethod: "password" | "google" = "password"
): Promise<AdminProfile> {
  const envEmail =
    (process.env.ADMIN_ALLOWED_EMAILS || "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)[0] ||
    process.env.CONTACT_EMAIL?.trim().toLowerCase() ||
    undefined;

  try {
    const conn = await connectDB();
    if (conn) {
      const doc = (await AdminConfigModel.findOne({ key: "primary" }).lean()) as {
        adminName?: string;
        adminEmail?: string;
        adminAvatar?: string;
      } | null;

      if (doc) {
        const email = doc.adminEmail || envEmail;
        const name = doc.adminName || (email ? email.split("@")[0] : "Administrator");
        return {
          name,
          email,
          avatarUrl: doc.adminAvatar || undefined,
          method: fallbackMethod,
        };
      }
    }
  } catch (err) {
    console.warn("[admin-auth] Failed to read stored admin profile:", err);
  }

  return {
    name: envEmail ? envEmail.split("@")[0] : "Administrator",
    email: envEmail,
    method: fallbackMethod,
  };
}

export async function saveAdminProfileToDB(profile: {
  name: string;
  email: string;
  avatarUrl?: string;
}): Promise<AdminProfile> {
  const conn = await connectDB();
  if (!conn) {
    throw new Error("Database connection unavailable.");
  }

  await AdminConfigModel.findOneAndUpdate(
    { key: "primary" },
    {
      $set: {
        adminName: profile.name.trim(),
        adminEmail: profile.email.trim().toLowerCase(),
        adminAvatar: (profile.avatarUrl || "").trim(),
      },
    }
  );

  return {
    name: profile.name.trim(),
    email: profile.email.trim().toLowerCase(),
    avatarUrl: (profile.avatarUrl || "").trim() || undefined,
    method: "password",
  };
}

export async function saveAdminPasswordToDB(password: string): Promise<AdminCredentials> {
  const conn = await connectDB();
  if (!conn) {
    throw new Error("Database connection unavailable. Check MONGODB_URI.");
  }

  const { hash, salt, iterations } = await hashAdminPassword(password);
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
    },
    { upsert: true, returnDocument: "after" }
  );

  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  return {
    source: "db",
    signingSecret: `mc-admin-v1:${envSecret || sessionSecret}:${hash.slice(0, 16)}`,
    passwordHash: hash,
    passwordSalt: salt,
    iterations,
  };
}

async function hmacSign(payload: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return toBase64Url(new Uint8Array(sig));
}

export async function createAdminSessionToken(
  creds?: AdminCredentials,
  profile?: AdminProfile
): Promise<string> {
  const resolved = creds || (await getAdminCredentials());
  if (!resolved) {
    throw new Error("Admin authentication is not configured.");
  }

  const now = Date.now();
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const payloadObj = {
    role: "admin",
    iat: now,
    exp: now + SESSION_TTL_MS,
    nonce: toBase64Url(nonceBytes),
    profile: profile || { name: "Administrator", method: "password" },
  };
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const signature = await hmacSign(payload, resolved.signingSecret);
  return `${payload}.${signature}`;
}

export async function getAdminSession(
  token: string | undefined,
  creds?: AdminCredentials | null
): Promise<{ valid: boolean; profile?: AdminProfile }> {
  if (!token) return { valid: false };
  const resolved = creds === undefined ? await getAdminCredentials() : creds;
  if (!resolved) return { valid: false };

  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false };

  const [payload, signature] = parts;
  if (!payload || !signature) return { valid: false };

  const expectedSig = await hmacSign(payload, resolved.signingSecret);
  if (!safeEqual(signature, expectedSig)) return { valid: false };

  const decodedBytes = fromBase64Url(payload);
  if (!decodedBytes) return { valid: false };

  try {
    const data = JSON.parse(new TextDecoder().decode(decodedBytes));
    if (data?.role !== "admin") return { valid: false };
    if (typeof data?.exp !== "number" || Date.now() > data.exp) return { valid: false };
    const profile: AdminProfile | undefined = data?.profile
      ? {
          name: String(data.profile.name || "Administrator"),
          email: data.profile.email ? String(data.profile.email) : undefined,
          avatarUrl: data.profile.avatarUrl ? String(data.profile.avatarUrl) : undefined,
          method: data.profile.method === "google" ? "google" : "password",
        }
      : { name: "Administrator", method: "password" };
    return { valid: true, profile };
  } catch {
    return { valid: false };
  }
}

export async function verifyAdminSessionToken(
  token: string | undefined,
  creds?: AdminCredentials | null
): Promise<boolean> {
  const session = await getAdminSession(token, creds);
  return session.valid;
}

export function getAdminCookieFromRequest(request: Request): string | undefined {
  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) return undefined;

  const cookies = cookieHeader.split(";");
  for (const part of cookies) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === ADMIN_COOKIE_NAME) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return undefined;
}

export async function isAdminRequest(request: Request): Promise<boolean> {
  const token = getAdminCookieFromRequest(request);
  return verifyAdminSessionToken(token);
}

/**
 * Returns a 401/503 NextResponse if the request is not an authenticated admin session,
 * or null when authorized.
 */
export async function requireAdmin(request: Request): Promise<NextResponse | null> {
  const creds = await getAdminCredentials();
  if (!creds) {
    return NextResponse.json(
      { error: "Admin password is not set yet. Open /admin to create your password." },
      { status: 401 }
    );
  }
  const token = getAdminCookieFromRequest(request);
  const ok = await verifyAdminSessionToken(token, creds);
  if (!ok) {
    return NextResponse.json({ error: "Unauthorized. Please sign in as admin." }, { status: 401 });
  }
  return null;
}

export function setAdminCookie(response: NextResponse, token: string): void {
  response.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearAdminCookie(response: NextResponse): void {
  response.cookies.set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
