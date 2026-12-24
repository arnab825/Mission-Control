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
  Layers,
  Globe,
  LayoutGrid,
  List,
  Rows3,
  ChevronDown,
  UserCog,
  Upload,
} from "lucide-react";
import BenchmarkEditorModal from "@/components/admin/BenchmarkEditorModal";
import { AdminBenchmark, createEmptyBenchmark } from "@/components/admin/types";

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  not_configured: "Google sign-in is currently unavailable. Please sign in with your password.",
  no_allowlist: "Google sign-in is currently unavailable. Please sign in with your password.",
  not_authorized: "That Google account is not authorized to access this dashboard.",
  unverified_email: "Your Google account email is not verified.",
  cancelled: "Google sign-in was cancelled.",
  invalid_state: "Google sign-in session expired. Please try again.",
  setup_required: "Please create your admin password first.",
  token_exchange_failed: "Could not complete Google authentication. Please try again.",
  userinfo_failed: "Could not read your Google profile. Please try again.",
  server_error: "Something went wrong during Google sign-in. Please try again.",
};

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export default function AdminClient() {
  const [authState, setAuthState] = useState<
    "checking" | "setup" | "login" | "forgot" | "reset" | "unconfigured" | "ready"
  >("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetNotice, setResetNotice] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [adminProfile, setAdminProfile] = useState<{
    name: string;
    email?: string;
    avatarUrl?: string;
    method: "password" | "google";
  } | null>(null);
  const [profileName, setProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [profileAvatar, setProfileAvatar] = useState("");
  const [profileModalError, setProfileModalError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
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
  const [viewMode, setViewMode] = useState<"table" | "cards" | "compact">("table");
  const [sortBy, setSortBy] = useState<"updated" | "score" | "fps" | "name">("updated");
  const [groupBy, setGroupBy] = useState<"none" | "status" | "api" | "genre">("api");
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
    try {
      const savedView = window.localStorage.getItem("mc_admin_view_mode");
      if (savedView === "table" || savedView === "cards" || savedView === "compact") {
        setViewMode(savedView);
      }
      const savedGroup = window.localStorage.getItem("mc_admin_group_by");
      if (
        savedGroup === "none" ||
        savedGroup === "status" ||
        savedGroup === "api" ||
        savedGroup === "genre"
      ) {
        setGroupBy(savedGroup);
      }
    } catch {
      // ignore storage errors
    }

    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("oauth_error");
    const urlResetToken = params.get("reset_token");

    if (urlResetToken) {
      setResetToken(urlResetToken);
      setAuthState("reset");
      window.history.replaceState({}, "", "/admin");
      return;
    }

    if (oauthError) {
      setLoginError(OAUTH_ERROR_MESSAGES[oauthError] || "Google sign-in failed.");
      window.history.replaceState({}, "", "/admin");
    }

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
          setAdminProfile(data.profile || { name: "Administrator", method: "password" });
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
      setAdminProfile(data.profile || { name: "Administrator", method: "password" });
      setAuthState("ready");
      await loadBenchmarks();
    } catch {
      setLoginError("Network error. Please try again.");
    } finally {
      setLoggingIn(false);
    }
  };

  const openProfileModal = () => {
    setShowProfileMenu(false);
    setProfileModalError("");
    setProfileName(adminProfile?.name || "");
    setProfileEmail(adminProfile?.email || "");
    setProfileAvatar(adminProfile?.avatarUrl || "");
    setShowProfileModal(true);
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingAvatar(true);
    setProfileModalError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setProfileModalError(data?.error || "Failed to upload avatar.");
        return;
      }
      setProfileAvatar(data.url || "");
    } catch {
      setProfileModalError("Network error uploading avatar.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileModalError("");
    setSavingProfile(true);
    try {
      const res = await fetch("/api/auth/admin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: profileName.trim(),
          email: profileEmail.trim(),
          avatarUrl: profileAvatar.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProfileModalError(data?.error || "Failed to save profile.");
        return;
      }
      setAdminProfile(data.profile);
      setShowProfileModal(false);
      showToast("ok", "Admin profile updated.");
    } catch {
      setProfileModalError("Network error saving profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/admin", { method: "DELETE" });
    setBenchmarks([]);
    setAdminProfile(null);
    setShowProfileMenu(false);
    setAuthState("login");
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setResetNotice("");
    setLoggingIn(true);
    try {
      const res = await fetch("/api/auth/admin/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resetEmail.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data?.error || "Failed to send reset link.");
        return;
      }
      setResetNotice(
        data?.message || "If that email is registered as an admin, a reset link has been sent."
      );
      setResetEmail("");
    } catch {
      setLoginError("Network error. Please try again.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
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
      const res = await fetch("/api/auth/admin/reset", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: resetToken,
          newPassword: password,
          confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data?.error || "Failed to reset password.");
        return;
      }
      setPassword("");
      setConfirmPassword("");
      setResetToken("");
      setAuthState("ready");
      showToast("ok", "Password reset successfully. You are now signed in.");
      await loadBenchmarks();
    } catch {
      setLoginError("Network error. Please try again.");
    } finally {
      setLoggingIn(false);
    }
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

  const handleViewChange = (mode: "table" | "cards" | "compact") => {
    setViewMode(mode);
    try {
      window.localStorage.setItem("mc_admin_view_mode", mode);
    } catch {
      // ignore storage errors
    }
  };

  const handleGroupChange = (mode: "none" | "status" | "api" | "genre") => {
    setGroupBy(mode);
    try {
      window.localStorage.setItem("mc_admin_group_by", mode);
    } catch {
      // ignore storage errors
    }
  };

  const filtered = benchmarks
    .filter((b) => {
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
    })
    .sort((a, b) => {
      if (sortBy === "score") return (b.score ?? 0) - (a.score ?? 0);
      if (sortBy === "fps") {
        const fpsA = parseInt(a.testedSpecs?.avgFps || "0", 10) || 0;
        const fpsB = parseInt(b.testedSpecs?.avgFps || "0", 10) || 0;
        return fpsB - fpsA;
      }
      if (sortBy === "name") return a.name.localeCompare(b.name);
      return (b.updatedAt || "").localeCompare(a.updatedAt || "");
    });

  const groupedSections: Array<{ key: string; label: string; items: AdminBenchmark[] }> = (() => {
    if (groupBy === "none") {
      return [{ key: "all", label: "All Benchmarks", items: filtered }];
    }
    const map = new Map<string, AdminBenchmark[]>();
    for (const item of filtered) {
      const label =
        groupBy === "status"
          ? item.hidden
            ? "Hidden"
            : "Live"
          : groupBy === "api"
            ? item.api || "Unspecified API"
            : (item.genre || "Other").split("/")[0].trim() || "Other";
      const existing = map.get(label) || [];
      existing.push(item);
      map.set(label, existing);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => {
        if (groupBy === "status") return a === "Live" ? -1 : 1;
        return a.localeCompare(b);
      })
      .map(([label, items]) => ({ key: label, label, items }));
  })();

  const inputClass =
    "w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 transition focus:border-neon-green/60 focus:bg-black/60 focus:outline-none focus:ring-2 focus:ring-neon-green/15";

  if (authState === "checking") {
    return (
      <div className="flex min-h-[75vh] items-center justify-center">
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
      <div className="mx-auto flex min-h-[75vh] max-w-md items-center justify-center px-4 pt-20 pb-12">
        <div className="w-full rounded-2xl border border-amber-500/25 bg-graphite/90 p-7 text-center shadow-2xl backdrop-blur-md">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/25 bg-amber-500/10">
            <AlertCircle className="h-6 w-6 text-amber-400" />
          </div>
          <h1 className="text-lg font-semibold text-white">Database Unavailable</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">{dbHint}</p>
        </div>
      </div>
    );
  }

  if (authState === "forgot") {
    return (
      <div className="mx-auto flex min-h-[82vh] max-w-[420px] items-center justify-center px-4 pt-24 pb-16">
        <div className="w-full rounded-2xl border border-white/10 bg-[#0e0f12]/90 p-8 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.85)] backdrop-blur-xl">
          <div className="mb-7 text-center">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-neon-green/25 bg-neon-green/10">
              <KeyRound className="h-5 w-5 text-neon-green" />
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-white">Reset Password</h1>
            <p className="mt-1.5 text-sm text-zinc-400">
              Enter your admin email to receive a 15-minute reset link.
            </p>
          </div>

          {loginError && (
            <div className="mb-5 flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          {resetNotice && (
            <div className="mb-5 flex items-start gap-2 rounded-xl border border-neon-green/25 bg-neon-green/10 px-3.5 py-2.5 text-xs leading-relaxed text-neon-green">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{resetNotice}</span>
            </div>
          )}

          <form onSubmit={handleRequestReset} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Admin Email</label>
              <input
                type="email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                required
                autoFocus
                placeholder="you@example.com"
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-neon-green px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-neon-yellow disabled:opacity-60"
            >
              {loggingIn && <Loader2 className="h-4 w-4 animate-spin" />}
              {loggingIn ? "Sending..." : "Send Reset Link"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setLoginError("");
              setResetNotice("");
              setAuthState("login");
            }}
            className="mt-5 w-full text-center text-xs font-medium text-zinc-400 transition hover:text-white"
          >
            ← Back to Sign In
          </button>
        </div>
      </div>
    );
  }

  if (authState === "setup" || authState === "login" || authState === "reset") {
    const isSetup = authState === "setup";
    const isReset = authState === "reset";
    const isNewPwMode = isSetup || isReset;
    return (
      <div className="mx-auto flex min-h-[82vh] max-w-[420px] items-center justify-center px-4 pt-24 pb-16">
        <div className="w-full rounded-2xl border border-white/10 bg-[#0e0f12]/90 p-8 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.85)] backdrop-blur-xl">
          {/* Card Header */}
          <div className="mb-7 text-center">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-neon-green/25 bg-neon-green/10">
              {isNewPwMode ? (
                <KeyRound className="h-5 w-5 text-neon-green" />
              ) : (
                <Lock className="h-5 w-5 text-neon-green" />
              )}
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-white">
              {isReset
                ? "Set New Password"
                : isSetup
                  ? "Create Admin Password"
                  : "Admin Sign In"}
            </h1>
            <p className="mt-1.5 text-sm text-zinc-400">
              {isReset
                ? "Choose a new password for your admin account."
                : isSetup
                  ? "Set a password to manage Mission Control benchmarks."
                  : "Sign in to manage benchmarks and website data."}
            </p>
          </div>

          {loginError && (
            <div className="mb-5 flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          {/* Password Form */}
          <form
            onSubmit={
              isReset ? handleConfirmReset : isSetup ? handleSetupPassword : handleLogin
            }
            className="space-y-4"
          >
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-xs font-medium text-zinc-300">
                  {isNewPwMode ? "New Password" : "Password"}
                </label>
                {!isNewPwMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setLoginError("");
                      setResetNotice("");
                      setAuthState("forgot");
                    }}
                    className="text-xs font-medium text-zinc-400 transition hover:text-neon-green"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={isNewPwMode ? 8 : 1}
                  autoFocus
                  placeholder={isNewPwMode ? "At least 8 characters" : "Enter your password"}
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-zinc-500 transition hover:text-zinc-300"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {isNewPwMode && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Confirm Password
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="Re-enter your password"
                  className={inputClass}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loggingIn}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-neon-green px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-neon-yellow disabled:opacity-60"
            >
              {loggingIn ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              {loggingIn
                ? isNewPwMode
                  ? "Saving..."
                  : "Signing in..."
                : isReset
                  ? "Reset Password & Sign In"
                  : isSetup
                    ? "Set Password & Continue"
                    : "Sign In"}
            </button>
          </form>

          {!isReset && (
            <>
              {/* Divider */}
              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  or
                </span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              {/* Google OAuth Button */}
              <a
                href="/api/auth/admin/google"
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-white transition hover:border-white/25 hover:bg-white/[0.08]"
              >
                <GoogleIcon />
                Sign in with Google
              </a>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-7xl px-4 pt-28 pb-16 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-8 flex flex-col gap-5 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-neon-green">
            <ShieldCheck className="h-3.5 w-3.5" /> Admin Console
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Benchmarks Manager
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Create, edit, upload media, and generate AI overviews for tested games.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadBenchmarks}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-white/20 hover:text-white disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setEditing({ item: createEmptyBenchmark(), isNew: true })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-neon-green px-4 py-2 text-xs font-semibold text-black transition hover:bg-neon-yellow"
          >
            <Plus className="h-3.5 w-3.5" /> New Benchmark
          </button>

          {/* Admin Profile Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowProfileMenu((v) => !v)}
              className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#0e0f12]/90 py-1.5 pr-2.5 pl-1.5 text-left transition hover:border-white/20"
            >
              {adminProfile?.avatarUrl ? (
                <img
                  src={adminProfile.avatarUrl}
                  alt={adminProfile.name}
                  className="h-7 w-7 rounded-lg object-cover ring-1 ring-white/15"
                />
              ) : (
                <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-neon-green/30 bg-neon-green/15 text-xs font-bold text-neon-green">
                  {(adminProfile?.name || "A").charAt(0).toUpperCase()}
                </div>
              )}
              <div className="hidden max-w-[140px] sm:block">
                <p className="truncate text-xs font-semibold leading-tight text-white">
                  {adminProfile?.name || "Administrator"}
                </p>
                <p className="truncate text-[10px] leading-tight text-zinc-400">
                  {adminProfile?.email ||
                    (adminProfile?.method === "google" ? "Google OAuth" : "Admin Session")}
                </p>
              </div>
              <ChevronDown
                className={`h-3.5 w-3.5 text-zinc-400 transition ${showProfileMenu ? "rotate-180" : ""}`}
              />
            </button>

            {showProfileMenu && (
              <div className="absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-xl border border-white/10 bg-[#0e0f12] shadow-2xl">
                <div className="border-b border-white/[0.08] px-3.5 py-2.5">
                  <p className="truncate text-xs font-semibold text-white">
                    {adminProfile?.name || "Administrator"}
                  </p>
                  <p className="truncate text-[11px] text-zinc-400">
                    {adminProfile?.email || "Signed in with password"}
                  </p>
                  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-neon-green/25 bg-neon-green/10 px-2 py-0.5 text-[10px] font-medium text-neon-green">
                    <ShieldCheck className="h-2.5 w-2.5" />
                    {adminProfile?.method === "google" ? "Google Account" : "Password Auth"}
                  </span>
                </div>
                <div className="p-1.5">
                  <button
                    type="button"
                    onClick={openProfileModal}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-300 transition hover:bg-white/5 hover:text-white"
                  >
                    <UserCog className="h-3.5 w-3.5" /> Edit Profile
                  </button>
                  <Link
                    href="/games-tested"
                    target="_blank"
                    onClick={() => setShowProfileMenu(false)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-300 transition hover:bg-white/5 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> View Live Site
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setShowProfileMenu(false);
                      setPasswordModalError("");
                      setShowPasswordModal(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-zinc-300 transition hover:bg-white/5 hover:text-white"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> Change Password
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-red-300 transition hover:bg-red-500/10"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign Out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`mb-6 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === "ok"
              ? "border-neon-green/25 bg-neon-green/10 text-neon-green"
              : "border-red-500/25 bg-red-500/10 text-red-300"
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
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:max-w-xl">
        <div className="flex items-center gap-3.5 rounded-2xl border border-white/10 bg-[#0e0f12]/90 p-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-zinc-300">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Total</p>
            <p className="text-xl font-semibold text-white">{stats.total}</p>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-white/10 bg-[#0e0f12]/90 p-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-neon-green/10 text-neon-green">
            <Globe className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Live</p>
            <p className="text-xl font-semibold text-neon-green">{stats.visible}</p>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-white/10 bg-[#0e0f12]/90 p-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-zinc-400">
            <EyeOff className="h-4 w-4" />
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Hidden</p>
            <p className="text-xl font-semibold text-zinc-300">{stats.hidden}</p>
          </div>
        </div>
      </div>

      {/* Search, Filter, Sort & View Switcher */}
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search games, publisher, genre, API..."
            className="w-full rounded-xl border border-white/10 bg-[#0e0f12]/90 py-2 pr-3.5 pl-10 text-sm text-white placeholder:text-zinc-500 transition focus:border-neon-green/60 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={groupBy}
            onChange={(e) =>
              handleGroupChange(e.target.value as "none" | "status" | "api" | "genre")
            }
            aria-label="Group benchmarks"
            className="rounded-xl border border-white/10 bg-[#0e0f12]/90 px-3 py-2 text-xs font-medium text-zinc-200 focus:border-neon-green/60 focus:outline-none"
          >
            <option value="api">Group: API</option>
            <option value="status">Group: Status</option>
            <option value="genre">Group: Genre</option>
            <option value="none">Group: None</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "updated" | "score" | "fps" | "name")}
            aria-label="Sort benchmarks"
            className="rounded-xl border border-white/10 bg-[#0e0f12]/90 px-3 py-2 text-xs font-medium text-zinc-200 focus:border-neon-green/60 focus:outline-none"
          >
            <option value="updated">Sort: Recently Updated</option>
            <option value="score">Sort: Highest Score</option>
            <option value="fps">Sort: Highest FPS</option>
            <option value="name">Sort: Name (A–Z)</option>
          </select>

          <div className="inline-flex gap-1 rounded-xl border border-white/10 bg-[#0e0f12]/90 p-1">
            {(["all", "visible", "hidden"] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                onClick={() => setVisibilityFilter(filter)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                  visibilityFilter === filter
                    ? "bg-white/10 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {filter}
              </button>
            ))}
          </div>

          <div
            className="inline-flex gap-1 rounded-xl border border-white/10 bg-[#0e0f12]/90 p-1"
            role="group"
            aria-label="View mode"
          >
            {(
              [
                { id: "table", label: "Table", icon: List },
                { id: "cards", label: "Cards", icon: LayoutGrid },
                { id: "compact", label: "Compact", icon: Rows3 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => handleViewChange(id)}
                title={`${label} view`}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  viewMode === id
                    ? "bg-neon-green/15 text-neon-green"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Benchmarks View */}
      {loading && benchmarks.length === 0 ? (
        <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-[#0e0f12]/90 py-20 text-sm text-zinc-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-neon-green" />
          Loading benchmarks...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#0e0f12]/90 py-20 text-center">
          <Gamepad2 className="mb-2 h-8 w-8 text-zinc-600" />
          <p className="text-sm font-medium text-zinc-300">No benchmarks found</p>
          <p className="mt-1 text-xs text-zinc-500">
            Try clearing your filter or add a new benchmark.
          </p>
        </div>
      ) : viewMode === "cards" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              className={`group flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0e0f12]/90 shadow-lg transition hover:border-white/20 ${
                item.hidden ? "opacity-65" : ""
              }`}
            >
              <div className="relative h-40 w-full overflow-hidden bg-black/50">
                {item.coverImage ? (
                  <img
                    src={item.coverImage}
                    alt={item.name}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-600">
                    <Gamepad2 className="h-8 w-8" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0e0f12] via-transparent to-black/30" />
                <div className="absolute top-3 left-3 flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium backdrop-blur-md ${
                      item.hidden
                        ? "border border-white/15 bg-black/60 text-zinc-300"
                        : "border border-neon-green/35 bg-black/60 text-neon-green"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        item.hidden ? "bg-zinc-400" : "bg-neon-green"
                      }`}
                    />
                    {item.hidden ? "Hidden" : "Live"}
                  </span>
                </div>
                <span className="absolute top-3 right-3 rounded-lg border border-white/15 bg-black/70 px-2.5 py-0.5 text-xs font-bold text-white backdrop-blur-md">
                  {item.score}
                </span>
              </div>

              <div className="flex flex-1 flex-col p-4">
                <p className="truncate text-base font-semibold text-white">{item.name}</p>
                <p className="mt-0.5 truncate text-xs text-zinc-500">
                  {item.publisher} · {item.api}
                </p>
                <p className="mt-2 truncate text-xs text-zinc-400">{item.genre}</p>

                <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-xl border border-white/[0.06] bg-black/30 p-2.5 text-center">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">FPS</p>
                    <p className="mt-0.5 text-xs font-semibold text-neon-green">
                      {item.testedSpecs?.avgFps || "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">VRAM</p>
                    <p className="mt-0.5 truncate text-xs font-medium text-zinc-200">
                      {(item.testedSpecs?.vramUsed || "—").split("/")[0].trim()}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">Latency</p>
                    <p className="mt-0.5 text-xs font-medium text-zinc-200">
                      {item.testedSpecs?.latency || "—"}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3">
                  <button
                    type="button"
                    onClick={() => setEditing({ item, isNew: false })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-neon-green/15 hover:text-neon-green"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDuplicate(item)}
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
                      title="Duplicate"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleToggleHidden(item)}
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-neon-green disabled:opacity-50"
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
                      className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"
                      title={item.isSeeded ? "Hide built-in benchmark" : "Delete"}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : viewMode === "compact" ? (
        <div className="space-y-5">
          {groupedSections.map((section) => (
            <div
              key={section.key}
              className="overflow-hidden rounded-2xl border border-white/10 bg-[#0e0f12]/90 shadow-lg"
            >
              {groupBy !== "none" && (
                <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-neon-green" />
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-white">
                      {section.label}
                    </h2>
                  </div>
                  <span className="rounded-full border border-white/10 bg-black/40 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
                    {section.items.length} {section.items.length === 1 ? "game" : "games"}
                  </span>
                </div>
              )}

              <div className="hidden items-center justify-between border-b border-white/[0.06] bg-black/25 px-4 py-2 text-[10px] font-medium uppercase tracking-wider text-zinc-500 sm:flex">
                <span className="flex-1">Game</span>
                <div className="flex items-center gap-4">
                  <span className="w-28">API</span>
                  <span className="w-24">Genre</span>
                  <span className="w-16 text-right">FPS</span>
                  <span className="w-10 text-center">Score</span>
                  <span className="w-[104px] text-right">Actions</span>
                </div>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {section.items.map((item) => (
                  <div
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs transition hover:bg-white/[0.03] ${
                      item.hidden ? "opacity-60" : ""
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          item.hidden ? "bg-zinc-500" : "bg-neon-green"
                        }`}
                        title={item.hidden ? "Hidden" : "Live"}
                      />
                      <span className="truncate font-medium text-white">{item.name}</span>
                      <span className="hidden truncate text-zinc-500 lg:inline">{item.id}</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="hidden w-28 truncate text-zinc-300 sm:inline">
                        {item.api}
                      </span>
                      <span className="hidden w-24 truncate text-zinc-500 sm:inline">
                        {(item.genre || "").split("/")[0].trim()}
                      </span>
                      <span className="w-16 text-right font-medium text-neon-green">
                        {item.testedSpecs?.avgFps || "—"}
                      </span>
                      <span className="w-10 rounded-md border border-white/10 bg-white/[0.04] py-0.5 text-center font-semibold text-white">
                        {item.score}
                      </span>
                      <div className="flex w-[104px] items-center justify-end gap-0.5">
                        <button
                          type="button"
                          onClick={() => setEditing({ item, isNew: false })}
                          className="rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                          title="Edit"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(item)}
                          className="rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                          title="Duplicate"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleToggleHidden(item)}
                          className="rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-neon-green disabled:opacity-50"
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
                          className="rounded-md p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"
                          title={item.isSeeded ? "Hide built-in benchmark" : "Delete"}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {groupedSections.map((section) => (
            <div
              key={section.key}
              className="overflow-hidden rounded-2xl border border-white/10 bg-[#0e0f12]/90 shadow-xl"
            >
              {groupBy !== "none" && (
                <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-neon-green" />
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-white">
                      {section.label}
                    </h2>
                  </div>
                  <span className="rounded-full border border-white/10 bg-black/40 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
                    {section.items.length} {section.items.length === 1 ? "game" : "games"}
                  </span>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-white/10 bg-black/20 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-5 py-3">Game</th>
                      <th className="px-5 py-3">API / Genre</th>
                      <th className="px-5 py-3">Telemetry</th>
                      <th className="px-5 py-3">Score</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {section.items.map((item) => (
                      <tr
                        key={item.id}
                        className={`transition hover:bg-white/[0.025] ${
                          item.hidden ? "opacity-60" : ""
                        }`}
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3.5">
                            <div className="h-11 w-16 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-black/40">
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
                              <p className="truncate font-medium text-white">{item.name}</p>
                              <p className="truncate text-xs text-zinc-500">
                                {item.id} · {item.publisher}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="text-xs font-medium text-zinc-200">{item.api}</p>
                          <p className="text-xs text-zinc-500">{item.genre}</p>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <p className="font-medium text-neon-green">
                            {item.testedSpecs?.avgFps || "—"}
                          </p>
                          <p className="text-zinc-500">
                            {item.testedSpecs?.vramUsed || "—"} · {item.testedSpecs?.latency || "—"}
                          </p>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="inline-flex rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-xs font-semibold text-white">
                            {item.score}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                              item.hidden
                                ? "border border-white/10 bg-white/[0.04] text-zinc-400"
                                : "border border-neon-green/25 bg-neon-green/10 text-neon-green"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                item.hidden ? "bg-zinc-500" : "bg-neon-green"
                              }`}
                            />
                            {item.hidden ? "Hidden" : "Live"}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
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
            </div>
          ))}
        </div>
      )}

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

      {showProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0e0f12] p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <UserCog className="h-5 w-5 text-neon-green" />
                <h2 className="text-base font-semibold text-white">Edit Admin Profile</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {profileModalError && (
              <div className="mb-4 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {profileModalError}
              </div>
            )}

            <div className="mb-4 flex items-center gap-4">
              {profileAvatar ? (
                <img
                  src={profileAvatar}
                  alt="Avatar preview"
                  className="h-14 w-14 rounded-xl border border-white/15 object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-neon-green/30 bg-neon-green/15 text-lg font-bold text-neon-green">
                  {(profileName || "A").charAt(0).toUpperCase()}
                </div>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white transition hover:border-neon-green/50 hover:text-neon-green">
                {uploadingAvatar ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                {uploadingAvatar ? "Uploading..." : "Upload Photo"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Display Name
                </label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  required
                  placeholder="Your name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Email Address
                </label>
                <input
                  type="email"
                  value={profileEmail}
                  onChange={(e) => setProfileEmail(e.target.value)}
                  required
                  placeholder="you@example.com"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Avatar URL (optional)
                </label>
                <input
                  type="text"
                  value={profileAvatar}
                  onChange={(e) => setProfileAvatar(e.target.value)}
                  placeholder="https://... or upload above"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProfile || uploadingAvatar}
                className="inline-flex items-center gap-1.5 rounded-xl bg-neon-green px-4 py-2 text-xs font-semibold text-black hover:bg-neon-yellow disabled:opacity-60"
              >
                {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {savingProfile ? "Saving..." : "Save Profile"}
              </button>
            </div>
          </form>
        </div>
      )}

      {showPasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleChangePassword}
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0e0f12] p-6 shadow-2xl"
          >
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <KeyRound className="h-5 w-5 text-neon-green" />
                <h2 className="text-base font-semibold text-white">Change Admin Password</h2>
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
              <div className="mb-4 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {passwordModalError}
              </div>
            )}

            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  New Password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="At least 8 characters"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  required
                  minLength={8}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasswordModal(false)}
                className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={changingPassword}
                className="inline-flex items-center gap-1.5 rounded-xl bg-neon-green px-4 py-2 text-xs font-semibold text-black hover:bg-neon-yellow disabled:opacity-60"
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
