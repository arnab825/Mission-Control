"use client";

import { useEffect, useState } from "react";
import { Download, Check, Copy, Monitor, Terminal } from "lucide-react";
import { WINDOWS_INSTALLER_URL, LINUX_APPIMAGE_URL } from "@/lib/download";

interface OsSmartDownloadProps {
  version: string;
}

export default function OsSmartDownload({ version }: OsSmartDownloadProps) {
  const [os, setOs] = useState<"windows" | "linux">("windows");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const ua = (typeof window !== "undefined" ? window.navigator.userAgent : "").toLowerCase();
    if (ua.includes("linux") || ua.includes("x11")) {
      setOs("linux");
    }
  }, []);

  const isLinux = os === "linux";
  const primaryUrl = isLinux ? LINUX_APPIMAGE_URL : WINDOWS_INSTALLER_URL;
  const primaryLabel = isLinux ? `Download for Linux (.AppImage)` : `Download for Windows (.exe)`;
  const wingetCmd = "winget install arnab825.MissionControl";

  const handleCopy = () => {
    navigator.clipboard?.writeText(wingetCmd).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  return (
    <div className="mb-10 p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-neon-green/10 via-emerald-500/5 to-transparent border border-neon-green/25 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-widest text-neon-green">
          {isLinux ? <Terminal className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5" />}
          <span>Recommended for your system · v{version}</span>
        </div>
        <h2 className="text-lg sm:text-xl font-black text-white">
          {isLinux ? "Mission Control for Linux" : "Mission Control for Windows 10 / 11"}
        </h2>
        <p className="text-xs text-gray-400">
          Standalone installer with resumable updates, unified game library, and hardware telemetry.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 shrink-0">
        <a
          href={primaryUrl}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-neon-green hover:bg-neon-green/90 text-black text-xs font-black uppercase tracking-wider transition-all whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          {primaryLabel}
        </a>

        {!isLinux && (
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-mono text-gray-200 transition-all whitespace-nowrap cursor-pointer"
            title="Copy WinGet install command"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-neon-green" /> : <Copy className="w-3.5 h-3.5 text-gray-400" />}
            <span>{copied ? "Copied!" : wingetCmd}</span>
          </button>
        )}
      </div>
    </div>
  );
}
