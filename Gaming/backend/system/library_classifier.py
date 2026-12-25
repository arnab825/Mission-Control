"""
Deterministic Library Classification & Installation Source Engine for Mission Control.

Classifies discovered executables and store entries into:
- GAME
- LAUNCHER
- UNKNOWN

And infers normalized installation_source:
- STEAM, EPIC, GOG, XBOX, EA, UBISOFT, BATTLENET, ROCKSTAR,
  FITGIRL, DODI, STANDALONE, EMULATOR, UNKNOWN

Deterministic rules run first; only uncertain candidates are eligible for
optional LibraryAIClassifier inference.
"""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

CLASSIFICATION_GAME = "GAME"
CLASSIFICATION_LAUNCHER = "LAUNCHER"
CLASSIFICATION_UNKNOWN = "UNKNOWN"

VALID_INSTALLATION_SOURCES = {
    "STEAM",
    "EPIC",
    "GOG",
    "XBOX",
    "EA",
    "UBISOFT",
    "BATTLENET",
    "ROCKSTAR",
    "FITGIRL",
    "DODI",
    "STANDALONE",
    "EMULATOR",
    "UNKNOWN",
}

PLATFORM_TO_SOURCE: Dict[str, str] = {
    "steam": "STEAM",
    "epic games": "EPIC",
    "epic": "EPIC",
    "gog galaxy": "GOG",
    "gog": "GOG",
    "xbox": "XBOX",
    "xbox app": "XBOX",
    "ea desktop": "EA",
    "ea app": "EA",
    "ea": "EA",
    "origin": "EA",
    "ubisoft connect": "UBISOFT",
    "ubisoft": "UBISOFT",
    "uplay": "UBISOFT",
    "battle.net": "BATTLENET",
    "battlenet": "BATTLENET",
    "rockstar games": "ROCKSTAR",
    "rockstar games launcher": "ROCKSTAR",
    "rockstar": "ROCKSTAR",
}

# Known launcher names and executable stems -> canonical display name & platform
KNOWN_LAUNCHERS: Dict[str, Tuple[str, str]] = {
    "steam": ("Steam", "Steam"),
    "steam.exe": ("Steam", "Steam"),
    "epic games": ("Epic Games", "Epic Games"),
    "epic games launcher": ("Epic Games", "Epic Games"),
    "epicgameslauncher.exe": ("Epic Games", "Epic Games"),
    "xbox": ("Xbox", "Xbox"),
    "xbox app": ("Xbox", "Xbox"),
    "xboxpcapp.exe": ("Xbox", "Xbox"),
    "ea": ("EA App", "EA Desktop"),
    "ea app": ("EA App", "EA Desktop"),
    "ea desktop": ("EA App", "EA Desktop"),
    "eadesktop.exe": ("EA App", "EA Desktop"),
    "ea launcher.exe": ("EA App", "EA Desktop"),
    "origin": ("Origin", "EA Desktop"),
    "origin.exe": ("Origin", "EA Desktop"),
    "ubisoft": ("Ubisoft Connect", "Ubisoft Connect"),
    "ubisoft connect": ("Ubisoft Connect", "Ubisoft Connect"),
    "ubisoftconnect.exe": ("Ubisoft Connect", "Ubisoft Connect"),
    "upc.exe": ("Ubisoft Connect", "Ubisoft Connect"),
    "uplay": ("Ubisoft Connect", "Ubisoft Connect"),
    "gog galaxy": ("GOG Galaxy", "GOG Galaxy"),
    "galaxyclient.exe": ("GOG Galaxy", "GOG Galaxy"),
    "battle.net": ("Battle.net", "Battle.net"),
    "battle.net.exe": ("Battle.net", "Battle.net"),
    "battle.net launcher.exe": ("Battle.net", "Battle.net"),
    "rockstar games": ("Rockstar Games Launcher", "Rockstar Games"),
    "rockstar games launcher": ("Rockstar Games Launcher", "Rockstar Games"),
    "rockstar": ("Rockstar Games Launcher", "Rockstar Games"),
    "riot games": ("Riot Client", "Riot Games"),
    "riot client": ("Riot Client", "Riot Games"),
    "riotclientservices.exe": ("Riot Client", "Riot Games"),
    "riotclientux.exe": ("Riot Client", "Riot Games"),
    "heroic": ("Heroic Games Launcher", "Heroic"),
    "heroic games launcher": ("Heroic Games Launcher", "Heroic"),
    "heroic.exe": ("Heroic Games Launcher", "Heroic"),
    "heronite": ("Heronite", "Heronite"),
    "heronite-rs.exe": ("Heronite", "Heronite"),
    "amazon games": ("Amazon Games", "Amazon Games"),
    "itch.io": ("Itch.io", "Itch.io"),
    "humble": ("Humble Bundle", "Humble Bundle"),
}

# Known non-game crash handlers, bootstrappers, installers, uninstallers, SDKs, and system utilities
UNKNOWN_EXACT_NAMES = {
    "unitycrashhandler",
    "unitycrashhandler64",
    "unitycrashhandler32",
    "unity crash handler",
    "bootstrappackagedgame",
    "bootstrap packaged game",
    "imgtec",
    "crashreportclient",
    "crashpad_handler",
    "crashpad",
    "werfault",
    "redcrashreporter",
    "setup",
    "install",
    "installer",
    "uninstall",
    "uninstaller",
    "unins000",
    "unins001",
    "unwise",
    "update",
    "updater",
    "patch",
    "quicksfv",
    "md5sum",
    "dxsetup",
    "dxwebsetup",
    "vcredist",
    "vcredist_x64",
    "vcredist_x86",
    "vc_redist.x64",
    "vc_redist.x86",
    "oalinst",
    "physx",
    "easyanticheat",
    "easyanticheat_eos",
    "battleye",
    "beservice",
    "unrealcefsubprocess",
    "epicwebhelper",
    "steamwebhelper",
    "steamerrorreporter",
    "ue4prereqsetup_x64",
    "ueprereqsetup_x64",
    "dotnetfx",
    "ndp48",
    "directx",
    "python",
    "pythonw",
    "powershell",
    "cmd",
}

UNKNOWN_PATTERNS = (
    "unitycrashhandler",
    "unity crash handler",
    "bootstrappackagedgame",
    "crashreport",
    "crashhandler",
    "crashpad",
    "redistributable",
    "vcredist",
    "dxsetup",
    "dxwebsetup",
    "oalinst",
    "easyanticheat",
    "battleye",
    "punkbuster",
    "unins000",
    "unins001",
    "uninstaller",
    "dedicated server",
    "dedicated_server",
    "server_launcher",
    "cefsubprocess",
    "webhelper",
    "error reporter",
    "prereqsetup",
    "prerequisites",
    "imgtec",
    "powervr",
    "quicksfv",
    "verify bin files",
)

TRUSTED_STORE_PLATFORMS = set(PLATFORM_TO_SOURCE.keys()) | {
    "amazon games",
    "itch.io",
    "humble bundle",
    "heronite",
    "heroic",
}

TRUSTED_GAME_SOURCES = {
    "steam_acf",
    "epic_manifest",
    "gog_manifest",
    "ubisoft_registry",
    "ea_manifest",
    "xbox_uwp",
    "battlenet_db",
    "rockstar_registry",
    "emulation",
    "rom_scanner",
    "manual_discover",
    "manual_user",
}

REPACK_TAG_PATTERN = re.compile(
    r"\s*[\[\(](?:fitgirl(?:\s+repack)?|dodi(?:\s+repack)?|elamigos|xatab|repack|portable|gog)[\]\)]\s*",
    re.IGNORECASE,
)


def normalize_game_title(name: str) -> str:
    """Normalize a game or launcher title without stripping edition/sequel markers."""
    if not name:
        return ""
    cleaned = name
    for symbol in ("™", "®", "\u2122", "\u00ae", "\x99"):
        cleaned = cleaned.replace(symbol, "")
    cleaned = (
        cleaned.replace("–", "-")
        .replace("—", "-")
        .replace("\x96", "-")
        .replace("\u2013", "-")
        .replace("\u2014", "-")
    )
    cleaned = REPACK_TAG_PATTERN.sub(" ", cleaned)
    cleaned = " ".join(cleaned.split()).strip(" -_")
    return cleaned


def _strip_for_match(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (text or "").lower())


def is_unknown_utility(name: str, exe_path: Optional[str] = None, install_path: Optional[str] = None) -> Tuple[bool, str]:
    """Return (True, reason) if entry is an installer, uninstaller, crash handler, bootstrapper, SDK, or utility."""
    name_norm = normalize_game_title(name).lower()
    name_compact = _strip_for_match(name_norm)
    exe_name = Path(exe_path).name.lower() if exe_path else ""
    exe_stem = Path(exe_path).stem.lower() if exe_path else ""
    exe_compact = _strip_for_match(exe_stem)

    if (
        name_compact in UNKNOWN_EXACT_NAMES
        or exe_stem in UNKNOWN_EXACT_NAMES
        or exe_name in UNKNOWN_EXACT_NAMES
        or exe_compact in UNKNOWN_EXACT_NAMES
    ):
        return True, f"Matched known installer/uninstaller/utility identifier ({exe_name or name_norm})"

    # Reject setup/uninstall/update executables even when inside a game folder
    if exe_stem in {"setup", "install", "uninstall", "update", "updater", "patch"} or exe_stem.startswith("unins0"):
        return True, f"Installer/uninstaller executable excluded ({exe_name})"

    for pat in UNKNOWN_PATTERNS:
        if pat in name_norm or pat in exe_name:
            return True, f"Matched non-game utility pattern '{pat}'"

    if exe_path:
        parts = {p.lower() for p in Path(exe_path).parts}
        if parts & {
            "crashreporter",
            "crashpad",
            "_commonredist",
            "commonredist",
            "vcredist",
            "dxredist",
            "easyanticheat",
            "battleye",
            "md5",
            "redist",
        }:
            return True, "Executable resides inside a redistributable/crash-reporter/verifier subdirectory"

    return False, ""


def inspect_installation_evidence(install_path: Optional[str], exe_path: Optional[str] = None) -> Dict[str, Any]:
    """
    Inspect installation directory for configuration files, uninstallers, and repack markers.
    Never executes binaries or reads unrelated system files.
    """
    evidence: Dict[str, Any] = {
        "config_files": [],
        "has_uninstaller": False,
        "has_steam_emu": False,
        "has_gog_info": False,
        "repack_hint": None,
    }
    if not install_path:
        return evidence

    root = Path(install_path)
    if not root.is_dir():
        return evidence

    try:
        entries = list(root.iterdir())
    except OSError:
        return evidence

    names_lower = {e.name.lower(): e.name for e in entries}
    evidence["has_uninstaller"] = any(
        n.startswith("unins0") or n in ("uninstall.exe", "unins000.dat")
        for n in names_lower
    )
    evidence["has_gog_info"] = any(n.startswith("goggame-") and n.endswith(".info") for n in names_lower)

    # Check common config / emulator markers (top-level + 1 level deep)
    config_markers = {
        "steam_emu.ini", "codex.ini", "flt.ini", "rld.ini", "ali213.ini",
        "steam_api64.dll", "steam_api.dll", "goldberg_emulator", "steam_settings",
        "quicksfv.exe", "verify bin files before installation.bat",
    }
    found_configs: List[str] = []
    for n_low, orig in names_lower.items():
        if n_low in config_markers or n_low.endswith(".ini") or n_low.startswith("fg-"):
            found_configs.append(orig)
            if n_low in ("steam_emu.ini", "codex.ini", "flt.ini", "rld.ini", "ali213.ini"):
                evidence["has_steam_emu"] = True

    # FitGirl / DODI evidence from directory metadata / uninstall markers (never from exe name alone)
    folder_str = str(root).lower()
    if (
        "fitgirl" in folder_str
        or "verify bin files before installation.bat" in names_lower
        or (root / "MD5" / "fitgirl.md5").exists()
        or any(n.startswith("fg-") and n.endswith(".bin") for n in names_lower)
    ):
        evidence["repack_hint"] = "FITGIRL"
    elif "dodi" in folder_str or any("dodi" in n for n in names_lower):
        evidence["repack_hint"] = "DODI"

    evidence["config_files"] = found_configs[:12]
    return evidence


def infer_installation_source(
    entry: Dict[str, Any],
    evidence: Optional[Dict[str, Any]] = None,
) -> Tuple[str, float, str]:
    """
    Infer installation_source from store metadata, registry publisher, and directory evidence.
    Never labels FITGIRL or DODI solely from an executable filename.
    """
    explicit_src = str(entry.get("installation_source") or "").strip().upper()
    if explicit_src in VALID_INSTALLATION_SOURCES and explicit_src != "UNKNOWN":
        return explicit_src, 0.98, "Explicit installation source"

    if entry.get("is_emulated") or str(entry.get("type") or "").upper() in ("EMULATED", "EMULATION"):
        return "EMULATOR", 0.96, "Emulated ROM entry"

    platform_low = str(entry.get("platform") or "").strip().lower()
    entry_source = str(entry.get("source") or "").strip().lower()
    if entry.get("steam_app_id") or (platform_low in PLATFORM_TO_SOURCE and entry_source not in ("deep_scan", "common_paths", "drive_scan")):
        src = PLATFORM_TO_SOURCE.get(platform_low, "STEAM" if entry.get("steam_app_id") else "STANDALONE")
        return src, 0.95, f"Verified {src} platform/manifest"

    if platform_low in PLATFORM_TO_SOURCE:
        return PLATFORM_TO_SOURCE[platform_low], 0.9, f"Platform path matched {platform_low}"

    # Check Windows Uninstall Registry publisher/metadata if present
    uninstall_pub = str(entry.get("uninstall_publisher") or entry.get("publisher") or "").lower()
    uninstall_name = str(entry.get("uninstall_display_name") or "").lower()
    if "fitgirl" in uninstall_pub or "fitgirl" in uninstall_name:
        return "FITGIRL", 0.93, "Matched FitGirl Windows uninstall metadata"
    if "dodi" in uninstall_pub or "dodi" in uninstall_name:
        return "DODI", 0.93, "Matched DODI Windows uninstall metadata"

    ev = evidence or inspect_installation_evidence(entry.get("install_path"), entry.get("exe_path"))
    if ev.get("has_gog_info"):
        return "GOG", 0.94, "Detected goggame-*.info metadata"
    if ev.get("repack_hint") == "FITGIRL":
        return "FITGIRL", 0.9, "Detected FitGirl installation directory/verification markers"
    if ev.get("repack_hint") == "DODI":
        return "DODI", 0.9, "Detected DODI installation directory markers"

    if ev.get("has_uninstaller") or ev.get("has_steam_emu") or entry_source == "manual_user":
        return "STANDALONE", 0.85, "Standalone / DRM-free installation"

    return "STANDALONE", 0.7, "Local standalone installation"


def classify_candidate(entry: Dict[str, Any]) -> Dict[str, Any]:
    """
    Deterministically classify a scanned candidate into GAME, LAUNCHER, or UNKNOWN,
    including installation_source inference.
    """
    raw_name = normalize_game_title(str(entry.get("name") or entry.get("title") or ""))
    platform = str(entry.get("platform") or "Local").strip()
    platform_lower = platform.lower()
    exe_path = entry.get("exe_path")
    install_path = entry.get("install_path")
    exe_name = Path(exe_path).name.lower() if exe_path else ""
    entry_type = str(entry.get("type") or "").upper()
    entry_source = str(entry.get("source") or "").lower()
    genre = str(entry.get("genre") or "").strip()

    # 1. Explicit UNKNOWN / installer / uninstaller / crash-handler / bootstrapper check BEFORE launcher/game
    is_junk, junk_reason = is_unknown_utility(raw_name, exe_path, install_path)
    if is_junk:
        return {
            "classification": CLASSIFICATION_UNKNOWN,
            "normalized_name": raw_name or (Path(exe_path).stem if exe_path else "Unknown"),
            "genre": "Utility",
            "platform": platform,
            "installation_source": "UNKNOWN",
            "confidence": 0.98,
            "reason": junk_reason,
            "needs_ai": False,
            "source": "deterministic",
        }

    # 2. Launcher identification
    name_lower = raw_name.lower()
    launcher_match = KNOWN_LAUNCHERS.get(name_lower) or KNOWN_LAUNCHERS.get(exe_name)
    if entry_type == CLASSIFICATION_LAUNCHER or launcher_match:
        canonical_name, canonical_platform = launcher_match or (raw_name, platform)
        inst_src = PLATFORM_TO_SOURCE.get(canonical_platform.lower(), "STANDALONE")
        return {
            "classification": CLASSIFICATION_LAUNCHER,
            "normalized_name": canonical_name or raw_name,
            "genre": "PLATFORM",
            "platform": canonical_platform or platform,
            "installation_source": inst_src,
            "confidence": 0.98,
            "reason": "Matched known gaming platform launcher metadata/executable",
            "needs_ai": False,
            "source": "deterministic",
        }

    # 3. Emulated / ROM games
    if entry.get("is_emulated") or entry_type in ("EMULATED", "EMULATION") or entry_source in ("emulation", "rom_scanner"):
        return {
            "classification": CLASSIFICATION_GAME,
            "normalized_name": raw_name,
            "genre": genre or "Emulation",
            "platform": platform or "Emulated",
            "installation_source": "EMULATOR",
            "confidence": 0.96,
            "reason": "Verified emulated/ROM library entry",
            "needs_ai": False,
            "source": "deterministic",
        }

    # 4. Store-manifest or manual-user verified games
    has_store_id = bool(entry.get("steam_app_id")) or (
        platform_lower in TRUSTED_STORE_PLATFORMS
        and entry_source not in ("deep_scan", "common_paths", "drive_scan", "custom_path", "desktop", "start_menu")
    )
    if has_store_id or entry_source in TRUSTED_GAME_SOURCES:
        inst_src, _, _ = infer_installation_source(entry)
        return {
            "classification": CLASSIFICATION_GAME,
            "normalized_name": raw_name,
            "genre": genre or "Action",
            "platform": platform,
            "installation_source": inst_src,
            "confidence": 0.94,
            "reason": f"Verified {inst_src} game installation",
            "needs_ai": False,
            "source": "deterministic",
        }

    # 5. Unverified local / repack / standalone / deep-scan candidates
    evidence = inspect_installation_evidence(install_path, exe_path)
    inst_src, src_conf, src_reason = infer_installation_source(entry, evidence)
    has_gaming_features = any(f != "HDR" for f in (entry.get("features") or []))
    exe_size_mb = 0.0
    if exe_path and os.path.exists(exe_path):
        try:
            exe_size_mb = os.path.getsize(exe_path) / (1024 * 1024)
        except OSError:
            exe_size_mb = 0.0

    # Strong local/repack game evidence:
    # - >= 15 MB game executable (excludes small helpers/installers)
    # - OR detected engine/NVIDIA gaming features
    # - OR verified uninstall/repack/steam_emu evidence paired with a valid existing exe (>= 1 MB)
    has_installed_game_evidence = (
        has_gaming_features
        or exe_size_mb >= 15.0
        or (
            exe_size_mb >= 1.0
            and (
                evidence["has_uninstaller"]
                or evidence["has_steam_emu"]
                or evidence["has_gog_info"]
                or bool(entry.get("uninstall_display_name"))
            )
        )
    )

    if has_installed_game_evidence:
        return {
            "classification": CLASSIFICATION_GAME,
            "normalized_name": raw_name,
            "genre": genre or "Action",
            "platform": platform if platform != "Local" else ("GOG Galaxy" if inst_src == "GOG" else "Local"),
            "installation_source": inst_src,
            "confidence": max(0.82, src_conf) if (has_gaming_features or exe_size_mb >= 15.0) else 0.80,
            "reason": f"Installed game verified ({src_reason})",
            "needs_ai": False,
            "source": "deterministic",
            "evidence": evidence,
        }

    # Uncertain candidate eligible for LibraryAIClassifier
    if raw_name and len(raw_name) >= 2:
        return {
            "classification": CLASSIFICATION_UNKNOWN,
            "normalized_name": raw_name,
            "genre": genre or "Unknown",
            "platform": platform,
            "installation_source": inst_src if inst_src in ("FITGIRL", "DODI") else "UNKNOWN",
            "confidence": 0.45,
            "reason": "Uncertain local executable without store manifest or sufficient game binary signals",
            "needs_ai": True,
            "source": "deterministic",
            "evidence": evidence,
        }

    return {
        "classification": CLASSIFICATION_UNKNOWN,
        "normalized_name": raw_name or "Unknown",
        "genre": "Unknown",
        "platform": platform,
        "installation_source": "UNKNOWN",
        "confidence": 0.1,
        "reason": "Insufficient executable or metadata signals",
        "needs_ai": False,
        "source": "deterministic",
    }
