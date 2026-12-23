import mongoose from "mongoose";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  failed?: boolean;
  failedAt?: number;
  lastErrorKind?: DbErrorKind;
}

export type DbErrorKind = "missing_uri" | "auth_failed" | "timeout" | "connection_failed" | null;

declare global {
  var mongoose: MongooseCache | undefined;
}

if (!global.mongoose) {
  global.mongoose = { conn: null, promise: null, failed: false, failedAt: 0, lastErrorKind: null };
}
const cached = global.mongoose;

function classifyDbError(err: unknown): DbErrorKind {
  const msg = String((err as { message?: string })?.message || err || "").toLowerCase();
  if (msg.includes("bad auth") || msg.includes("authentication failed") || msg.includes("auth failed")) {
    return "auth_failed";
  }
  if (msg.includes("timed out") || msg.includes("timeout") || msg.includes("etimedout")) {
    return "timeout";
  }
  return "connection_failed";
}

export function getLastDbErrorKind(): DbErrorKind {
  return cached.lastErrorKind ?? null;
}

export function isDbConnected(): boolean {
  return Boolean(cached.conn && cached.conn.connection?.readyState === 1);
}

export function isDbFailed(): boolean {
  if (!cached.failed) return false;
  if (Date.now() - (cached.failedAt || 0) < 30000) {
    return true;
  }
  cached.failed = false;
  return false;
}

async function connectDB(): Promise<typeof mongoose | null> {
  const MONGODB_URI = process.env.MONGODB_URI;
  if (!MONGODB_URI) {
    cached.failed = true;
    cached.failedAt = Date.now();
    cached.lastErrorKind = "missing_uri";
    return null;
  }

  if (cached.conn) {
    return cached.conn;
  }

  if (cached.failed) {
    if (Date.now() - (cached.failedAt || 0) < 30000) {
      return null;
    }
    cached.failed = false;
  }

  if (!cached.promise) {
    const opts = {
      bufferCommands: false,
      serverSelectionTimeoutMS: 8000, // Allow cold Atlas SRV DNS + TLS handshake
      connectTimeoutMS: 8000,
    };

    cached.promise = mongoose
      .connect(MONGODB_URI, opts)
      .then((mongooseInstance) => {
        cached.lastErrorKind = null;
        return mongooseInstance;
      })
      .catch((err) => {
        cached.promise = null;
        cached.failed = true;
        cached.failedAt = Date.now();
        cached.lastErrorKind = classifyDbError(err);
        console.warn("[MongoDB] Connection failed, using static fallback:", err?.message || err);
        return null as any;
      });
  }

  try {
    cached.conn = await cached.promise;
  } catch (err) {
    cached.promise = null;
    cached.failed = true;
    cached.failedAt = Date.now();
    cached.lastErrorKind = classifyDbError(err);
    return null;
  }

  return cached.conn;
}

export default connectDB;
