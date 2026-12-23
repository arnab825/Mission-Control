"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Plus,
  Search,
  RefreshCw,
  LogOut,
  ExternalLink,
  Pencil,
  Eye,
  EyeOff,
  Trash2,
  Loader2,
  Gamepad2,
  Lock,
  Copy,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  X,
} from "lucide-react";
import BenchmarkEditorModal from "@/components/admin/BenchmarkEditorModal";
import { AdminBenchmark, createEmptyBenchmark } from "@/components/admin/types";

export default function AdminClient() {
  const [authState, setAuthState] = useState<
    "checking" | "setup" | "login" | "unconfigured" | "ready"
  >("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passwordModalError, setPasswordModalError] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [dbErrorKind, setDbErrorKind] = useState<string | null>(null);

  const [benchmarks, setBenchmarks] = useState<AdminBenchmark[]>([]);
  const [stats, setStats] = useState({ total: 0, visible: 0, hidden: 0 });
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [visibilityFilter, setVisibilityFilter] = useState<"all" | "visible" | "hidden">("all");
  const [editing, setEditing] = useState<{ item: AdminBenchmark; isNew: boolean } | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const showToast = (type: "ok" | "err", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const loadBenchmarks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/benchmarks", { cache: "no-store" });
      if (res.status === 401) {
        setAuthState("login");
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        showToast("err", data?.error || "Failed to load benchmarks.");
        return;
      }
      setBenchmarks(data.benchmarks || []);
      setStats(data.stats || { total: 0, visible: 0, hidden: 0 });
    } catch {
      showToast("err", "Network error loading benchmarks.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/admin", { cache: "no-store" });
        const data = await res.json();
        if (data.dbUnavailable) {
          setDbErrorKind(data.dbErrorKind || null);
          setAuthState("unconfigured");
        } else if (data.needsSetup) {
          setAuthState("setup");
        } else if (data.authenticated) {
          setAuthState("ready");
          await loadBenchmarks();
        } else {
          setAuthState("login");
        }
      } catch {
        setAuthState("login");
      }
    })();
  }, [loadBenchmarks]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setLoggingIn(true);
    try {
      const res = await fetch("/api/auth/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data?.error || "Sign in failed.");
        return;
      }
      setPassword("");
      setAuthState("ready");
      await loadBenchmarks();
    } catch {
      setLoginError("Network error. Please try again.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/admin", { method: "DELETE" });
    setBenchmarks([]);
    setAuthState("login");
  };

  const handleSetupPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    if (password.length < 8) {
      setLoginError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setLoginError("Passwords do not match.");
      return;
    }
    setLoggingIn(true);
    try {
      const res = await fetch("/api/auth/admin", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirmPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data?.error || "Failed to set admin password.");
        return;
      }
      setPassword("");
      setConfirmPassword("");
      setAuthState("ready");
      showToast("ok", "Admin password created. You are now signed in.");
      await loadBenchmarks();
    } catch {
      setLoginError("Network error. Please try again.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordModalError("");
    if (newPassword.length < 8) {
      setPasswordModalError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordModalError("New passwords do not match.");
      return;
    }
    setChangingPassword(true);
    try {
      const res = await fetch("/api/auth/admin", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword: confirmNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPasswordModalError(data?.error || "Failed to change password.");
        return;
      }
      setShowPasswordModal(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      showToast("ok", "Admin password updated successfully.");
    } catch {
      setPasswordModalError("Network error. Please try again.");
    } finally {
      setChangingPassword(false);
    }
  };

  const handleToggleHidden = async (item: AdminBenchmark) => {
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/admin/benchmarks/${encodeURIComponent(item.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: item.id,
          name: item.name,
          publisher: item.publisher,
          releaseYear: item.releaseYear,
          genre: item.genre,
          api: item.api,
          score: item.score,
          status: item.status,
          preset: item.preset,
          overview: item.overview,
          coverImage: item.coverImage || "",
          gameplayGif: item.gameplayGif || "",
          dlssVersion: item.dlssVersion || "",
          aiVisionStatus: item.aiVisionStatus || "",
          storeRating: item.storeRating || "",
          keyTech: item.keyTech || [],
          hidden: !item.hidden,
          detailedOverview: item.detailedOverview,
          testedSpecs: item.testedSpecs,
          presets: item.presets,
          features: item.features || [],
          screenshots: item.screenshots || [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("err", data?.error || "Failed to update visibility.");
        return;
      }
      showToast("ok", `${item.name} is now ${!item.hidden ? "hidden" : "visible"}.`);
      await loadBenchmarks();
    } catch {
      showToast("err", "Network error updating benchmark.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: AdminBenchmark) => {
    const label = item.isSeeded
      ? `Hide built-in benchmark "${item.name}" from the public site?`
      : `Permanently delete "${item.name}" from MongoDB?`;
    if (!window.confirm(label)) return;

    setBusyId(item.id);
    try {
      const res = await fetch(`/api/admin/benchmarks/${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("err", data?.error || "Failed to delete benchmark.");
        return;
      }
      showToast("ok", item.isSeeded ? `Hidden "${item.name}".` : `Deleted "${item.name}".`);
      await loadBenchmarks();
    } catch {
      showToast("err", "Network error deleting benchmark.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicate = (item: AdminBenchmark) => {
    const copy = structuredClone(item);
    copy.id = `${item.id}-copy`;
    copy.name = `${item.name} (Copy)`;
    copy.isSeeded = false;
    setEditing({ item: copy, isNew: true });
  };

  const filtered = benchmarks.filter((b) => {
    if (visibilityFilter === "visible" && b.hidden) return false;
    if (visibilityFilter === "hidden" && !b.hidden) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      b.name.toLowerCase().includes(q) ||
      b.id.toLowerCase().includes(q) ||
      b.publisher.toLowerCase().includes(q) ||
      b.genre.toLowerCase().includes(q) ||
      b.api.toLowerCase().includes(q)
    );
  });

  if (authState === "checking") {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-neon-green" />
      </div>
    );
  }

  if (authState === "unconfigured") {
    const dbHint =
      dbErrorKind === "auth_failed"
        ? "MongoDB rejected the username/password in MONGODB_URI (authentication failed). Update the Atlas database user password in both .env and your deployment secrets."
        : dbErrorKind === "missing_uri"
          ? "MONGODB_URI is not set in this environment."
          : dbErrorKind === "timeout"
            ? "Connection to MongoDB timed out. Check Atlas Network Access (allow 0.0.0.0/0) and cluster status."
            : "Could not reach MongoDB. Check MONGODB_URI and Atlas Network Access.";
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md items-center justify-center px-4">
        <div className="w-full rounded-2xl border border-amber-500/30 bg-graphite p-6 text-center">
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-amber-400" />
          <h1 className="text-lg font-bold text-white">Database Unavailable</h1>
          <p className="mt-2 text-sm text-zinc-400">{dbHint}</p>
        </div>
      </div>
    );
  }

  if (authState === "setup") {
    return (
      <div className="mx-auto flex min-h-[75vh] max-w-md items-center justify-center px-4">
        <form
          onSubmit={handleSetupPassword}
          className="w-full rounded-2xl border border-white/10 bg-graphite p-7 shadow-2xl"
        >
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-neon-green/30 bg-neon-green/10">
              <KeyRound className="h-5 w-5 text-neon-green" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Create Admin Password</h1>
              <p className="text-xs text-zinc-400">First-time setup · stored securely hashed</p>
            </div>
          </div>

          {loginError && (
            <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {loginError}
            </div>
          )}

          <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
            New Admin Password
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoFocus
            placeholder="Minimum 8 characters"
            className="mb-3.5 w-full rounded-lg border border-white/10 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-neon-green/60 focus:outline-none"
          />

          <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
            Confirm Password
          </label>
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={8}
            placeholder="Re-enter your password"
            className="mb-4 w-full rounded-lg border border-white/10 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-neon-green/60 focus:outline-none"
          />

          <button
            type="submit"
            disabled={loggingIn}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-neon-green px-4 py-2.5 text-sm font-bold text-black transition hover:bg-neon-yellow disabled:opacity-60"
          >
            {loggingIn ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            {loggingIn ? "Saving..." : "Set Password & Continue"}
          </button>
        </form>
      </div>
    );
  }

  if (authState === "login") {
    return (
      <div className="mx-auto flex min-h-[75vh] max-w-md items-center justify-center px-4">
        <form
          onSubmit={handleLogin}
          className="w-full rounded-2xl border border-white/10 bg-graphite p-7 shadow-2xl"
        >
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-neon-green/30 bg-neon-green/10">
              <Lock className="h-5 w-5 text-neon-green" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Admin Dashboard</h1>
              <p className="text-xs text-zinc-400">Mission Control Benchmarks CMS</p>
            </div>
          </div>

          {loginError && (
            <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {loginError}
            </div>
          )}

          <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
            Admin Password
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoFocus
            placeholder="Enter ADMIN_PASSWORD"
            className="mb-4 w-full rounded-lg border border-white/10 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-neon-green/60 focus:outline-none"
          />

          <button
            type="submit"
            disabled={loggingIn}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-neon-green px-4 py-2.5 text-sm font-bold text-black transition hover:bg-neon-yellow disabled:opacity-60"
          >
            {loggingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            {loggingIn ? "Signing in..." : "Sign In"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-7xl px-4 pt-28 pb-16 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-neon-green/30 bg-neon-green/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-neon-green">
            <ShieldCheck className="h-3 w-3" /> Admin Console
          </div>
          <h1 className="text-2xl font-bold text-white sm:text-3xl">Benchmarks Manager</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Create, edit, upload media, and generate AI overviews for tested games.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/games-tested"
            target="_blank"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-white/25 hover:text-white"
          >
            <ExternalLink className="h-3.5 w-3.5" /> View Live
          </Link>
          <button
            type="button"
            onClick={loadBenchmarks}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-white/25 hover:text-white disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setEditing({ item: createEmptyBenchmark(), isNew: true })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-neon-green px-3.5 py-2 text-xs font-bold text-black transition hover:bg-neon-yellow"
          >
            <Plus className="h-3.5 w-3.5" /> New Benchmark
          </button>
          <button
            type="button"
            onClick={() => {
              setPasswordModalError("");
              setShowPasswordModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-white/25 hover:text-white"
          >
            <KeyRound className="h-3.5 w-3.5" /> Password
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`mb-5 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            toast.type === "ok"
              ? "border-neon-green/30 bg-neon-green/10 text-neon-green"
              : "border-red-500/30 bg-red-500/10 text-red-300"
          }`}
        >
          {toast.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Stats */}
      <div className="mb-6 grid grid-cols-3 gap-3 sm:max-w-lg">
        <div className="rounded-xl border border-white/10 bg-graphite p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Total</p>
          <p className="mt-1 text-2xl font-bold text-white">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-graphite p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Visible</p>
          <p className="mt-1 text-2xl font-bold text-neon-green">{stats.visible}</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-graphite p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Hidden</p>
          <p className="mt-1 text-2xl font-bold text-zinc-400">{stats.hidden}</p>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search games, publisher, genre, API..."
            className="w-full rounded-lg border border-white/10 bg-graphite py-2 pr-3 pl-9 text-sm text-white placeholder:text-zinc-500 focus:border-neon-green/60 focus:outline-none"
          />
        </div>
        <div className="flex gap-1.5 rounded-lg border border-white/10 bg-graphite p-1">
          {(["all", "visible", "hidden"] as const).map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => setVisibilityFilter(filter)}
              className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition ${
                visibilityFilter === filter
                  ? "bg-neon-green/15 text-neon-green"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              {filter}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-graphite">
        {loading && benchmarks.length === 0 ? (
          <div className="flex items-center justify-center py-20 text-zinc-400">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-neon-green" />
            Loading benchmarks...
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Gamepad2 className="mb-2 h-8 w-8 text-zinc-600" />
            <p className="text-sm font-medium text-zinc-300">No benchmarks found</p>
            <p className="mt-1 text-xs text-zinc-500">
              Try clearing your filter or add a new benchmark.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 bg-black/30 text-[11px] uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Game</th>
                  <th className="px-4 py-3">API / Genre</th>
                  <th className="px-4 py-3">Telemetry</th>
                  <th className="px-4 py-3">Score</th>
                  <th className="px-4 py-3">Visibility</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className={`transition hover:bg-white/[0.02] ${
                      item.hidden ? "opacity-60" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-11 w-16 shrink-0 overflow-hidden rounded-md border border-white/10 bg-black/40">
                          {item.coverImage ? (
                            <img
                              src={item.coverImage}
                              alt={item.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-600">
                              <Gamepad2 className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">{item.name}</p>
                          <p className="truncate text-xs text-zinc-500">
                            {item.id} · {item.publisher}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs font-medium text-zinc-200">{item.api}</p>
                      <p className="text-xs text-zinc-500">{item.genre}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-medium text-neon-green">
                        {item.testedSpecs?.avgFps || "—"}
                      </p>
                      <p className="text-zinc-500">
                        {item.testedSpecs?.vramUsed || "—"} · {item.testedSpecs?.latency || "—"}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-md border border-white/10 bg-black/40 px-2 py-0.5 text-xs font-bold text-white">
                        {item.score}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          item.hidden
                            ? "border border-zinc-600/40 bg-zinc-800/50 text-zinc-400"
                            : "border border-neon-green/30 bg-neon-green/10 text-neon-green"
                        }`}
                      >
                        {item.hidden ? "Hidden" : "Live"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setEditing({ item, isNew: false })}
                          className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                          title="Edit"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(item)}
                          className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                          title="Duplicate"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleToggleHidden(item)}
                          className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/10 hover:text-neon-green disabled:opacity-50"
                          title={item.hidden ? "Show on site" : "Hide from site"}
                        >
                          {item.hidden ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleDelete(item)}
                          className="rounded-lg p-2 text-zinc-400 transition hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"
                          title={item.isSeeded ? "Hide built-in benchmark" : "Delete"}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <BenchmarkEditorModal
          initial={editing.item}
          isNew={editing.isNew}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            setEditing(null);
            showToast(
              "ok",
              editing.isNew ? `Created "${saved.name}".` : `Saved changes to "${saved.name}".`
            );
            await loadBenchmarks();
          }}
        />
      )}

      {showPasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleChangePassword}
            className="w-full max-w-md rounded-2xl border border-white/10 bg-graphite p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <KeyRound className="h-5 w-5 text-neon-green" />
                <h2 className="text-base font-bold text-white">Change Admin Password</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswordModal(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {passwordModalError && (
              <div className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {passwordModalError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-neon-green/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                  New Password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-neon-green/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium uppercase tracking-wider text-zinc-400">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  required
                  minLength={8}
                  className="w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-neon-green/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasswordModal(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={changingPassword}
                className="inline-flex items-center gap-1.5 rounded-lg bg-neon-green px-4 py-2 text-xs font-bold text-black hover:bg-neon-yellow disabled:opacity-60"
              >
                {changingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {changingPassword ? "Updating..." : "Update Password"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
