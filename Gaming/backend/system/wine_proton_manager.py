"""
Mission Control — Wine & Proton Compatibility Manager
Discovers GE-Proton, Proton Experimental, Proton 9, Wine-GE, and system Wine runners,
manages isolated per-game WINEPREFIX sandboxes, configures DXVK / VKD3D-Proton
translation layers and DLL overrides, launches Windows titles on Linux / Steam Deck,
and diagnoses missing runtimes from launch logs.
"""

import json
import logging
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

# Supported runner definitions matching Mission Control's compatibility matrix.
SUPPORTED_RUNNERS: Dict[str, Dict[str, Any]] = {
    "ge-proton": {
        "id": "ge-proton",
        "name": "GE-Proton",
        "kind": "proton",
        "description": "Community Proton build with extra media, game, and shader patches.",
        "match_patterns": ["ge-proton", "proton-ge"],
        "binaries": ["proton"],
        "search_dirs": [
            "~/.steam/root/compatibilitytools.d",
            "~/.steam/steam/compatibilitytools.d",
            "~/.local/share/Steam/compatibilitytools.d",
            "~/.var/app/com.valvesoftware.Steam/.local/share/Steam/compatibilitytools.d",
        ],
        "website": "https://github.com/GloriousEggroll/proton-ge-custom",
    },
    "proton-exp": {
        "id": "proton-exp",
        "name": "Proton Experimental",
        "kind": "proton",
        "description": "Valve's bleeding-edge Proton branch with latest DXVK and VKD3D-Proton updates.",
        "match_patterns": ["proton - experimental", "proton experimental"],
        "binaries": ["proton"],
        "search_dirs": [
            "~/.steam/steam/steamapps/common",
            "~/.local/share/Steam/steamapps/common",
            "~/.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps/common",
        ],
        "website": "https://github.com/ValveSoftware/Proton",
    },
    "proton-9": {
        "id": "proton-9",
        "name": "Proton 9",
        "kind": "proton",
        "description": "Stable Valve Proton 9.0 release for broad Windows title compatibility.",
        "match_patterns": ["proton 9", "proton-9"],
        "binaries": ["proton"],
        "search_dirs": [
            "~/.steam/steam/steamapps/common",
            "~/.local/share/Steam/steamapps/common",
            "~/.steam/root/compatibilitytools.d",
        ],
        "website": "https://github.com/ValveSoftware/Proton",
    },
    "wine-ge": {
        "id": "wine-ge",
        "name": "Wine-GE",
        "kind": "wine",
        "description": "GloriousEggroll's Wine build tailored for non-Steam launchers and standalone EXEs.",
        "match_patterns": ["wine-ge", "lutris-ge-proton"],
        "binaries": ["bin/wine64", "bin/wine", "wine64", "wine"],
        "search_dirs": [
            "~/.local/share/lutris/runners/wine",
            "~/.config/heroic/tools/wine",
            "~/.var/app/net.lutris.Lutris/data/lutris/runners/wine",
        ],
        "website": "https://github.com/GloriousEggroll/wine-ge-custom",
    },
    "system-wine": {
        "id": "system-wine",
        "name": "System Wine",
        "kind": "wine",
        "description": "Distribution-provided Wine binary found on PATH.",
        "match_patterns": [],
        "binaries": ["wine64", "wine"],
        "search_dirs": ["/usr/bin", "/usr/local/bin"],
        "website": "https://www.winehq.org",
    },
}

_RUNTIME_DIAGNOSTIC_RULES: List[Dict[str, Any]] = [
    {
        "category": "Visual C++ Runtime",
        "severity": "error",
        "pattern": re.compile(r"(vcruntime\d+|msvcp\d+|msvcr\d+|vc\+\+|vcredist)", re.IGNORECASE),
        "recommendation": "Install Microsoft Visual C++ 2015–2022 Redistributable into this prefix.",
        "winetricks_hint": "vcrun2022",
    },
    {
        "category": ".NET Framework / Desktop Runtime",
        "severity": "error",
        "pattern": re.compile(r"(mscoree\.dll|dotnet|CLR error|\.NET Framework|coreclr)", re.IGNORECASE),
        "recommendation": "Install the required .NET runtime (or Wine Mono) inside the prefix.",
        "winetricks_hint": "dotnet48",
    },
    {
        "category": "DirectX Legacy Libraries",
        "severity": "warning",
        "pattern": re.compile(r"(d3dx9_\d+|d3dx10_\d+|d3dx11_\d+|d3dcompiler_\d+|xinput1_\d+|xaudio2_\d+)", re.IGNORECASE),
        "recommendation": "Install DirectX June 2010 / compiler DLLs or verify DXVK is enabled.",
        "winetricks_hint": "d3dx9 d3dcompiler_47",
    },
    {
        "category": "Vulkan / DXVK Translation",
        "severity": "error",
        "pattern": re.compile(r"(vkCreateDevice|vkCreateInstance|DXVK.*failed|vulkan.*not supported|no Vulkan)", re.IGNORECASE),
        "recommendation": "Verify Vulkan ICD drivers are installed (mesa-vulkan-drivers / nvidia-vulkan) or toggle DXVK.",
        "winetricks_hint": "",
    },
    {
        "category": "Media Foundation / Video Codecs",
        "severity": "warning",
        "pattern": re.compile(r"(mfplat\.dll|mfreadwrite\.dll|Media Foundation|winegstreamer.*error)", re.IGNORECASE),
        "recommendation": "Switch to GE-Proton which includes built-in Media Foundation video codec patches.",
        "winetricks_hint": "mf",
    },
    {
        "category": "Anti-Cheat Runtime",
        "severity": "error",
        "pattern": re.compile(r"(EasyAntiCheat|EAC.*failed|BattlEye|BEDaisy|vgk\.sys)", re.IGNORECASE),
        "recommendation": "Install the Proton EasyAntiCheat / BattlEye Runtime in Steam and ensure the game enables Linux anti-cheat support.",
        "winetricks_hint": "",
    },
    {
        "category": "Memory / VRAM Allocation",
        "severity": "warning",
        "pattern": re.compile(r"(vkAllocateMemory|ERROR_NOT_ENOUGH_MEMORY|out of memory|VirtualAlloc.*failed)", re.IGNORECASE),
        "recommendation": "Enable DXVK Async, lower texture quality, or verify sufficient system RAM/swap and GPU VRAM.",
        "winetricks_hint": "",
    },
]

_DEFAULT_GAME_SETTINGS: Dict[str, Any] = {
    "runner_id": "ge-proton",
    "exe_path": "",
    "dxvk_enabled": True,
    "vkd3d_enabled": True,
    "dxvk_async": True,
    "esync": True,
    "fsync": True,
    "nvapi": False,
    "dll_overrides": "",
    "launch_args": "",
}


def slugify_game(game_title: str) -> str:
    """Convert a game title into a safe, path-traversal-proof directory slug."""
    raw = str(game_title or "default-game").strip().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", raw).strip("-")
    if not slug:
        slug = "default-game"
    return slug[:64]


def _validate_clean_str(value: str, field_name: str, max_len: int = 512) -> str:
    """Reject control characters, null bytes, and oversized strings."""
    cleaned = str(value).strip()
    if len(cleaned) > max_len:
        raise ValueError(f"{field_name} exceeds maximum length of {max_len} characters.")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        raise ValueError(f"{field_name} contains invalid control characters.")
    return cleaned


def _normalize_runner_id(runner_id: Optional[str]) -> str:
    raw = str(runner_id or "ge-proton").strip().lower()
    if raw in SUPPORTED_RUNNERS:
        return raw
    if "ge-proton" in raw or "proton-ge" in raw:
        return "ge-proton"
    if "exp" in raw:
        return "proton-exp"
    if "proton" in raw:
        return "proton-9"
    if "wine-ge" in raw:
        return "wine-ge"
    if "wine" in raw:
        return "system-wine"
    return "ge-proton"


class WineProtonManager:
    """Manages Wine/Proton runner discovery, sandboxed prefixes, and launch diagnostics."""

    def __init__(
        self,
        config_dir: Optional[str] = None,
        prefixes_dir: Optional[str] = None,
    ) -> None:
        if config_dir:
            self.config_dir = Path(config_dir)
        else:
            self.config_dir = Path(__file__).resolve().parent.parent / "config"
        self.config_dir.mkdir(parents=True, exist_ok=True)
        self.config_file = self.config_dir / "wine_proton_config.json"

        if prefixes_dir:
            self.prefixes_dir = Path(prefixes_dir)
        else:
            self.prefixes_dir = Path.home() / ".local" / "share" / "mission-control" / "prefixes"

        self._data = self._load_config()

    def _load_config(self) -> Dict[str, Any]:
        if self.config_file.exists():
            try:
                with open(self.config_file, "r", encoding="utf-8") as f:
                    parsed = json.load(f)
                    if isinstance(parsed, dict):
                        parsed.setdefault("runners", {})
                        parsed.setdefault("games", {})
                        return parsed
            except Exception as exc:
                logger.warning("Could not read wine_proton_config.json: %s", exc)
        return {"runners": {}, "games": {}}

    def _save_config(self) -> None:
        try:
            with open(self.config_file, "w", encoding="utf-8") as f:
                json.dump(self._data, f, indent=2)
        except Exception as exc:
            logger.error("Failed to save wine_proton_config.json: %s", exc)

    def get_prefix_path(self, game_title: str) -> Path:
        slug = slugify_game(game_title)
        prefix = (self.prefixes_dir / slug).resolve()
        # Guard against escaping prefixes_dir even on malformed input.
        base = self.prefixes_dir.resolve()
        if base not in prefix.parents and prefix != base:
            raise ValueError("Invalid prefix path generated for game title.")
        return prefix

    def get_log_path(self, game_title: str) -> Path:
        return self.get_prefix_path(game_title) / "launch.log"

    def ensure_prefix(self, game_title: str) -> Dict[str, Any]:
        prefix = self.get_prefix_path(game_title)
        prefix.mkdir(parents=True, exist_ok=True)
        return {
            "game_title": str(game_title).strip() or "Default Game",
            "slug": prefix.name,
            "prefix_path": str(prefix),
            "exists": prefix.is_dir(),
        }

    def save_runner_override(
        self,
        runner_id: str,
        exe_path: Optional[str] = None,
        enabled: Optional[bool] = None,
    ) -> Dict[str, Any]:
        rid = _normalize_runner_id(runner_id)
        entry = self._data["runners"].setdefault(rid, {})
        if exe_path is not None:
            cleaned = _validate_clean_str(str(exe_path).strip().strip("'\""), "Runner executable path")
            entry["custom_exe_path"] = cleaned
        if enabled is not None:
            entry["enabled"] = bool(enabled)
        self._save_config()
        return entry

    def _find_runner_binary(self, defn: Dict[str, Any], custom_exe: str) -> Tuple[str, str]:
        """Returns (exe_path, version_hint) if found on disk, else ('', '')."""
        if custom_exe:
            cleaned = custom_exe.strip().strip("'\"")
            if os.path.isfile(cleaned):
                resolved = str(Path(cleaned).resolve())
                return resolved, Path(resolved).parent.name
            if os.path.isdir(cleaned):
                for bin_rel in defn.get("binaries", []):
                    cand = Path(cleaned) / bin_rel
                    if cand.is_file():
                        return str(cand.resolve()), Path(cleaned).name

        patterns = [p.lower() for p in defn.get("match_patterns", [])]
        for raw_dir in defn.get("search_dirs", []):
            base = Path(raw_dir).expanduser()
            if not base.is_dir():
                continue
            if patterns:
                try:
                    for child in sorted(base.iterdir(), reverse=True):
                        if not child.is_dir():
                            continue
                        name_lower = child.name.lower()
                        if any(pat in name_lower for pat in patterns):
                            for bin_rel in defn.get("binaries", []):
                                cand = child / bin_rel
                                if cand.is_file():
                                    return str(cand.resolve()), child.name
                except OSError:
                    continue
            else:
                for bin_rel in defn.get("binaries", []):
                    cand = base / bin_rel
                    if cand.is_file():
                        return str(cand.resolve()), "system"

        # Fallback: system PATH lookup for System Wine
        if defn["id"] == "system-wine":
            for b in ("wine64", "wine"):
                found = shutil.which(b)
                if found and os.path.isfile(found):
                    return str(Path(found).resolve()), "system"

        return "", ""

    def scan_runners(self) -> List[Dict[str, Any]]:
        results: List[Dict[str, Any]] = []
        is_linux = sys.platform.startswith("linux")
        for rid, defn in SUPPORTED_RUNNERS.items():
            override = self._data["runners"].get(rid, {})
            custom_exe = str(override.get("custom_exe_path", "") or "")
            enabled = bool(override.get("enabled", True))
            exe_path, version = self._find_runner_binary(defn, custom_exe)
            results.append({
                "id": rid,
                "name": defn["name"],
                "kind": defn["kind"],
                "description": defn["description"],
                "is_installed": bool(exe_path),
                "exe_path": exe_path,
                "custom_exe_path": custom_exe,
                "version": version,
                "enabled": enabled,
                "supported_on_platform": is_linux,
                "website": defn.get("website", ""),
            })
        return results

    def get_game_config(self, game_title: str) -> Dict[str, Any]:
        slug = slugify_game(game_title)
        saved = self._data["games"].get(slug, {})
        prefix_path = str(self.get_prefix_path(game_title))
        merged = dict(_DEFAULT_GAME_SETTINGS)
        merged.update(saved)
        merged["slug"] = slug
        merged["game_title"] = str(saved.get("game_title") or game_title).strip()
        merged["prefix_path"] = prefix_path
        merged["prefix_exists"] = Path(prefix_path).is_dir()
        merged["log_path"] = str(self.get_log_path(game_title))
        merged["log_exists"] = self.get_log_path(game_title).is_file()
        return merged

    def list_game_configs(self) -> List[Dict[str, Any]]:
        configs: List[Dict[str, Any]] = []
        for slug, saved in self._data["games"].items():
            title = saved.get("game_title") or slug
            configs.append(self.get_game_config(title))
        configs.sort(key=lambda c: c.get("updated_at", 0), reverse=True)
        return configs

    def set_game_config(
        self,
        game_title: str,
        runner_id: Optional[str] = None,
        exe_path: Optional[str] = None,
        dxvk_enabled: Optional[bool] = None,
        vkd3d_enabled: Optional[bool] = None,
        dxvk_async: Optional[bool] = None,
        esync: Optional[bool] = None,
        fsync: Optional[bool] = None,
        nvapi: Optional[bool] = None,
        dll_overrides: Optional[str] = None,
        launch_args: Optional[str] = None,
    ) -> Dict[str, Any]:
        title = str(game_title or "").strip()
        if not title or len(title) > 200:
            raise ValueError("Game title must be between 1 and 200 characters.")

        slug = slugify_game(title)
        existing = self._data["games"].get(slug, dict(_DEFAULT_GAME_SETTINGS))
        existing["game_title"] = title

        if runner_id is not None:
            existing["runner_id"] = _normalize_runner_id(runner_id)
        if exe_path is not None:
            cleaned_exe = _validate_clean_str(str(exe_path).strip().strip("'\""), "Executable path")
            existing["exe_path"] = cleaned_exe
        if dxvk_enabled is not None:
            existing["dxvk_enabled"] = bool(dxvk_enabled)
        if vkd3d_enabled is not None:
            existing["vkd3d_enabled"] = bool(vkd3d_enabled)
        if dxvk_async is not None:
            existing["dxvk_async"] = bool(dxvk_async)
        if esync is not None:
            existing["esync"] = bool(esync)
        if fsync is not None:
            existing["fsync"] = bool(fsync)
        if nvapi is not None:
            existing["nvapi"] = bool(nvapi)
        if dll_overrides is not None:
            existing["dll_overrides"] = _validate_clean_str(dll_overrides, "DLL overrides")
        if launch_args is not None:
            la = _validate_clean_str(launch_args, "Launch arguments")
            # Validate shell quoting early so launch never fails on unmatched quotes.
            try:
                shlex.split(la)
            except ValueError as exc:
                raise ValueError(f"Invalid launch arguments quoting: {exc}") from exc
            existing["launch_args"] = la

        existing["updated_at"] = time.time()
        self._data["games"][slug] = existing
        self._save_config()
        return self.get_game_config(title)

    def delete_game_config(self, game_title: str) -> bool:
        """Remove a saved per-game compatibility profile without deleting prefix files."""
        slug = slugify_game(game_title)
        if slug in self._data["games"]:
            del self._data["games"][slug]
            self._save_config()
            return True
        return False

    def _resolve_steam_install_path(self) -> str:
        for candidate in (Path.home() / ".steam" / "steam", Path.home() / ".local" / "share" / "Steam"):
            if candidate.is_dir():
                return str(candidate)
        return str(Path.home() / ".steam" / "steam")

    def build_environment(self, game_title: str) -> Dict[str, str]:
        cfg = self.get_game_config(game_title)
        prefix = cfg["prefix_path"]
        env: Dict[str, str] = {
            "WINEPREFIX": prefix,
            "STEAM_COMPAT_DATA_PATH": prefix,
            "STEAM_COMPAT_CLIENT_INSTALL_PATH": self._resolve_steam_install_path(),
        }
        if not cfg.get("esync", True):
            env["PROTON_NO_ESYNC"] = "1"
            env["WINEESYNC"] = "0"
        else:
            env["WINEESYNC"] = "1"
        if not cfg.get("fsync", True):
            env["PROTON_NO_FSYNC"] = "1"
            env["WINEFSYNC"] = "0"
        else:
            env["WINEFSYNC"] = "1"
        if cfg.get("dxvk_enabled", True):
            env["DXVK_ASYNC"] = "1" if cfg.get("dxvk_async", True) else "0"
        else:
            env["PROTON_USE_WINED3D"] = "1"
        if not cfg.get("vkd3d_enabled", True):
            env["VKD3D_DISABLE_EXTENSIONS"] = "VK_KHR_ray_tracing_pipeline"
        if cfg.get("nvapi", False):
            env["PROTON_ENABLE_NVAPI"] = "1"
            env["PROTON_HIDE_NVIDIA_GPU"] = "0"
        dll_overrides = str(cfg.get("dll_overrides") or "").strip()
        if dll_overrides:
            env["WINEDLLOVERRIDES"] = dll_overrides
        return env

    def build_launch_command(
        self,
        game_title: str,
        exe_path: Optional[str] = None,
    ) -> Dict[str, Any]:
        cfg = self.get_game_config(game_title)
        target_exe = str(exe_path or cfg.get("exe_path") or "").strip()
        runners = {r["id"]: r for r in self.scan_runners()}
        runner = runners.get(cfg["runner_id"]) or runners["ge-proton"]
        runner_exe = runner["exe_path"] or runner["id"]

        raw_args = str(cfg.get("launch_args") or "").strip()
        try:
            extra_args = shlex.split(raw_args) if raw_args else []
        except ValueError:
            extra_args = [a for a in raw_args.split() if a]
        if runner["kind"] == "proton":
            cmd = [runner_exe, "run", target_exe, *extra_args]
        else:
            cmd = [runner_exe, target_exe, *extra_args]

        return {
            "runner": runner,
            "command": cmd,
            "env": self.build_environment(game_title),
            "prefix_path": cfg["prefix_path"],
            "log_path": cfg["log_path"],
        }

    def diagnose_log(self, log_text: str) -> List[Dict[str, str]]:
        """Scans Wine/Proton log text for common missing runtimes and graphics errors."""
        findings: List[Dict[str, str]] = []
        seen_categories = set()
        if not log_text:
            return findings
        for rule in _RUNTIME_DIAGNOSTIC_RULES:
            match = rule["pattern"].search(log_text)
            if match and rule["category"] not in seen_categories:
                seen_categories.add(rule["category"])
                findings.append({
                    "category": rule["category"],
                    "severity": rule["severity"],
                    "match": match.group(0),
                    "recommendation": rule["recommendation"],
                    "winetricks_hint": rule["winetricks_hint"],
                })
        return findings

    def _resolve_configured_title(self, game_title: str) -> str:
        """Resolve exact or partial game_title against configured Wine/Proton profiles."""
        q = (game_title or "").strip().lower()
        if not q:
            return game_title
        configs = getattr(self, "_game_configs", {}) or {}
        for cfg in configs.values():
            if cfg.game_title.lower() == q or cfg.slug.lower() == q:
                return cfg.game_title
        for cfg in configs.values():
            if q in cfg.game_title.lower() or q in cfg.slug.lower():
                return cfg.game_title
        return game_title

    def diagnose_game_log(self, game_title: str) -> Dict[str, Any]:
        resolved_title = self._resolve_configured_title(game_title)
        log_path = self.get_log_path(resolved_title)
        if not log_path.is_file():
            msg = (
                "Windows host: Wine/Proton launch logs are generated when launching on Linux / Steam Deck."
                if os.name == "nt"
                else "No launch log found for this prefix yet. Launch the game via its runner first."
            )
            return {
                "game_title": resolved_title,
                "log_path": str(log_path),
                "has_log": False,
                "findings": [],
                "message": msg,
            }
        try:
            text = log_path.read_text(encoding="utf-8", errors="replace")[-100_000:]
            findings = self.diagnose_log(text)
            tail_lines = [line for line in text.splitlines()[-25:] if line.strip()]
            return {
                "game_title": game_title,
                "log_path": str(log_path),
                "has_log": True,
                "findings": findings,
                "log_tail": tail_lines,
                "message": (
                    f"Found {len(findings)} potential runtime issue(s)."
                    if findings
                    else "No missing runtime errors detected in the latest launch log."
                ),
            }
        except OSError as exc:
            logger.error("Failed to read Wine log %s: %s", log_path, exc)
            return {
                "game_title": game_title,
                "log_path": str(log_path),
                "has_log": False,
                "findings": [],
                "message": "Unable to read launch log file.",
            }

    def launch_game(self, game_title: str, exe_path: Optional[str] = None) -> Dict[str, Any]:
        cfg = self.get_game_config(game_title)
        target_exe = str(exe_path or cfg.get("exe_path") or "").strip()
        if not target_exe:
            return {
                "success": False,
                "launched": False,
                "error": "No executable path configured for this game.",
            }

        plan = self.build_launch_command(game_title, target_exe)
        is_linux = sys.platform.startswith("linux")
        if not is_linux:
            return {
                "success": False,
                "launched": False,
                "platform_supported": False,
                "error": "Wine & Proton launching requires Linux or Steam Deck. Your runner, prefix, and DXVK configuration has been saved.",
                "command": plan["command"],
                "env": plan["env"],
                "prefix_path": plan["prefix_path"],
            }

        if not plan["runner"]["is_installed"]:
            return {
                "success": False,
                "launched": False,
                "platform_supported": True,
                "error": f"Runner '{plan['runner']['name']}' is not installed. Configure its executable path in the Wine & Proton Hub.",
                "command": plan["command"],
                "env": plan["env"],
                "prefix_path": plan["prefix_path"],
            }

        if not os.path.isabs(target_exe) or not os.path.isfile(target_exe):
            return {
                "success": False,
                "launched": False,
                "platform_supported": True,
                "error": "Executable path must be an existing absolute file path.",
            }

        self.ensure_prefix(game_title)
        log_path = Path(plan["log_path"])
        proc_env = os.environ.copy()
        proc_env.update(plan["env"])

        try:
            with open(log_path, "w", encoding="utf-8") as log_file:
                subprocess.Popen(
                    plan["command"],
                    env=proc_env,
                    stdout=log_file,
                    stderr=subprocess.STDOUT,
                    cwd=str(Path(target_exe).parent),
                )
            return {
                "success": True,
                "launched": True,
                "platform_supported": True,
                "error": None,
                "command": plan["command"],
                "prefix_path": plan["prefix_path"],
                "log_path": str(log_path),
            }
        except Exception as exc:
            logger.error("Failed to launch Wine/Proton title '%s': %s", game_title, exc)
            return {
                "success": False,
                "launched": False,
                "platform_supported": True,
                "error": "Unable to spawn Wine/Proton process. Verify runner permissions and executable path.",
            }

    def get_state(self) -> Dict[str, Any]:
        runners = self.scan_runners()
        installed_count = sum(1 for r in runners if r.get("is_installed"))
        return {
            "platform": sys.platform,
            "is_linux": sys.platform.startswith("linux"),
            "prefixes_dir": str(self.prefixes_dir),
            "runners": runners,
            "installed_count": installed_count,
            "total_supported": len(runners),
            "game_configs": self.list_game_configs(),
        }


# Singleton instance
wine_proton_manager = WineProtonManager()
