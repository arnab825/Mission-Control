import sys
import os
import time
import winreg
import json
import logging
import subprocess
import threading
from pathlib import Path
from typing import Callable, Optional

def _run_hidden_powershell(ps_command: str, timeout: float = 15.0) -> subprocess.CompletedProcess:
    """Execute PowerShell command without flashing any terminal or console window on Windows."""
    creationflags = 0
    si = None
    if sys.platform == "win32":
        creationflags = 0x08000000  # CREATE_NO_WINDOW
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        si.wShowWindow = 0  # SW_HIDE
    args = ["powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps_command]
    return subprocess.run(
        args,
        capture_output=True,
        text=True,
        timeout=timeout,
        startupinfo=si,
        creationflags=creationflags,
        shell=False
    )

logger = logging.getLogger(__name__)

try:
    from system.db_manager import get_db
    _DB_MANAGER_AVAILABLE = True
except ImportError:
    try:
        from .db_manager import get_db
        _DB_MANAGER_AVAILABLE = True
    except ImportError:
        try:
            # Fallback for direct script execution
            import sys
            import os
            sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
            from system.db_manager import get_db
            _DB_MANAGER_AVAILABLE = True
        except Exception:
            _DB_MANAGER_AVAILABLE = False

try:
    from system.manifest_parsers import parse_steam_acf, parse_steam_vdf_libraries, parse_epic_item, parse_gog_info
except ImportError:
    try:
        from .manifest_parsers import parse_steam_acf, parse_steam_vdf_libraries, parse_epic_item, parse_gog_info
    except ImportError:
        parse_steam_acf = parse_steam_vdf_libraries = parse_epic_item = parse_gog_info = None

try:
    from system.library_classifier import (
        classify_candidate,
        CLASSIFICATION_GAME,
        CLASSIFICATION_LAUNCHER,
        CLASSIFICATION_UNKNOWN,
    )
    from system.library_ai import LibraryAIClassifier
    from system.metadata_enrichment import MetadataEnrichmentService
    from system.artwork_resolver import resolve_artwork
except ImportError:
    from .library_classifier import (
        classify_candidate,
        CLASSIFICATION_GAME,
        CLASSIFICATION_LAUNCHER,
        CLASSIFICATION_UNKNOWN,
    )
    from .library_ai import LibraryAIClassifier
    from .metadata_enrichment import MetadataEnrichmentService
    from .artwork_resolver import resolve_artwork

try:
    from core.config_loader import get_persistent_config_dir
except ImportError:
    try:
        from ..core.config_loader import get_persistent_config_dir
    except ImportError:
        def get_persistent_config_dir() -> str:
            if os.name == "nt":
                appdata = os.environ.get("APPDATA") or os.path.expanduser("~")
                return os.path.join(appdata, "MissionControl", "config")
            return os.path.expanduser("~/.config/missioncontrol/config")

class GameScanner:
    """
    Scans and detects installed games from various platforms.
    """
    _active_scan_lock = threading.Lock()
    _is_scanning_now = False
    _progress_listeners: list = []
    _listeners_lock = threading.Lock()
    _scan_completed_event = threading.Event()
    _last_scanned_games: list = []
    _current_progress: int = 0
    _current_status: str = "Ready"

    @classmethod
    def is_scanning(cls) -> bool:
        return cls._is_scanning_now

    @classmethod
    def get_scan_progress(cls) -> tuple:
        return cls._current_progress, cls._current_status

    @classmethod
    def _broadcast_progress(cls, pct: int, label: str):
        cls._current_progress = pct
        cls._current_status = label
        with cls._listeners_lock:
            listeners = list(cls._progress_listeners)
        for listener in listeners:
            try:
                listener(pct, label)
            except Exception as e:
                logger.debug("Error in scan progress listener: %s", e)

    def __init__(self, config=None, user_id=None):
        self.config = config or {}
        self.games = []
        self.user_id = str(user_id) if user_id else None
        # Local JSON fallback cache (used when Supabase is unavailable)
        if user_id:
            safe_user_id = "".join(c for c in str(user_id) if c.isalnum() or c in ("-", "_"))
            filename = f"games_db_{safe_user_id}.json" if safe_user_id else "games_db.json"
        else:
            filename = "games_db.json"
        app_data_path = self.config.get("system", {}).get("app_data_path")
        if app_data_path:
            base_dir = Path(app_data_path)
            if base_dir.name != "config":
                base_dir = base_dir / "config"
        else:
            base_dir = Path(get_persistent_config_dir())
            
        self.cache_file = base_dir / filename
        try:
            self._ensure_cache_dir()
        except (PermissionError, OSError):
            base_dir = Path(__file__).parent.parent / "config"
            self.cache_file = base_dir / filename
            try:
                self._ensure_cache_dir()
            except Exception:
                pass

        self._migrate_legacy_cache(filename)
        
        self.crack_groups = {
            "flt", "rune", "codex", "ali213", "tenoke", "goldberg", 
            "epicfiles", "steamfiles", "onlinefix", "online fix", 
            "crack", "skidrow", "reloaded", "fitgirl", "dodi", 
            "update", "updates", "razor1911", "emp", "empress", 
            "crackfix", "nodvd", "no-dvd", "gog",
            # spaced variants (for folder names like "Epic Files", "Steam Files")
            "epic files", "steam files", "online fix", "no dvd",
        }

        # Subdirectories commonly found inside game folders that are NOT the game root
        self.generic_subfolders = {
            "bin", "binaries", "x64", "x86", "win64", "win32", "win_x64", "win_x86",
            "retail", "shipping", "release", "debug", "client", "game", "gamedata",
            "engine", "redmod", "r6", "tools", "data", "content",
            "build", "plugins", "mods", "support", "redist", "commonredist",
            "installers", "_installer", "_commonredist", "thirdparty", "directx",
            "easyanticheat", "battleye", "crashreporter", "crashpad", "dotnet",
            "vcredist", "dxredist", "prerequisites", "temp", "tmp", "x64_dx12",
            "bonus", "bonus content", "extras", "soundtrack", "soundtracks", "mini soundtrack", "ost",
            "artwork", "artbook", "digital artwork", "digital artwork & mini soundtrack",
            "digital artwork and mini soundtrack"
        }

        # Parent directory names that represent top-level library / system folders (boundaries for game root detection)
        self.library_root_names = {
            "games", "my games", "steamlibrary", "steamapps", "common", 
            "epic games", "epicgames", "ubisoft", "ubisoft games", "ubisoft game launcher", 
            "origin games", "ea games", "electronic arts", "riot games", "riotgames", 
            "battle.net", "blizzard", "activision", "gog games", "gog.com", "xboxgames", 
            "microsoft games", "amazon games", "amazongames", "itch.io", "itch", 
            "humble bundle", "humblebundle", "rockstar games", "rockstargames", 
            "bethesda", "bethesda.net", "square enix", "squareenix", "2k games", "2kgames", 
            "capcom", "sega", "bandai namco", "konami", "koei tecmo", "sony", 
            "playstation studios", "program files", "program files (x86)", 
            "programdata", "users", "public", "appdata", "local", "roaming", "desktop", "downloads"
        }
        
        # Keywords for auxiliary executables to exclude or heavily down-rank
        self.auxiliary_exe_keywords = [
            "unins", "uninstall", "crash", "report", "helper", "setup", "install", 
            "config", "patch", "trial", "demo", "benchmark", "redmod", "creationkit", 
            "modorganizer", "editor", "sdk", "support", "redist", "vcredist", "dxsetup", 
            "oalinst", "physx", "easyanticheat", "battleye", "crashpad", "werfault", 
            "unitycrashhandler", "crashreportclient", "redcrashreporter", "cleanup", 
            "diagnostics", "launcher_helper", "register", "repair", "eula",
            "soundtrack", "artbook", "artwork"
        ]
        
        # Extended list of keywords to filter out non-game applications
        self.junk_keywords = [
            "redistributable", "microsoft visual c++", "directx", "vulkan rt",
            "steamworks common", "steamworks", "steam works", "steamapps", "steamlibrary",
            "identityprovider", "tcui", "gamingoverlay",
            "speechtotext", "callableui", "gamebar", "system", "mongodb",
            "eclipse", "sdk", "jdk", "uninstaller", "driver", "setup", "update",
            "error reporter", "crash reporter", "unitycrashhandler", "unity crash handler",
            "bootstrappackagedgame", "imgtec", "crashpad", "werfault", "crashreportclient",
            "disk cleanup", "usb recovery", 
            "remote desktop", "feedback hub", "voice access", "troubleshoot", 
            "manual", "documentation", "eula", "redist", "support tool", 
            "diagnostic", "telemetry", "license", "read me", "help", "about",
            "unwise", "install", "config", "tool", "editor", "benchmark",
            "dedicated server", "dedicated_server", "server_launcher",
            "battleye", "easyanticheat", "punkbuster", "guardian", "vanguard", "eac",
            "social club", "socialclub", "rockstar games social club", "rockstar launcher",
            # Developer & Scripting tools
            "idle (python", "idle", "python 3", "python 2", "python.exe", "pythonw.exe", "powershell",
            "visual studio", "vscode", "pycharm", "intellij", "clion", "webstorm", "node.js",
            "github desktop", "git bash", "docker desktop", "postman", "anaconda", "miniconda",
            # Media players & Windows UWP system tools
            "zunevideo", "zunemusic", "zune", "movies & tv", "films & tv", "windows media player",
            "groove music", "calculator", "camera", "paint", "notepad", "vlc media player",
            "obs studio", "streamlabs", "discord", "spotify", "google chrome", "mozilla firefox",
            "microsoft edge", "brave", "blender", "unity hub", "unreal engine",
            # Hardware & Tuning utilities
            "msi afterburner", "rivatuner", "geforce experience", "nvidia app",
            "armoury crate", "alienware command center", "awcc", "logitech g hub", "razer synapse",
            # Bonus Content, Soundtracks, Artbooks, and Extras
            "soundtrack", "mini soundtrack", "digital artwork", "artbook",
            "bonus content", "bonus app", "original soundtrack", "interactive artwork"
        ]
        
        self.launcher_whitelist = [
            "steam", "epic games launcher", "epic games", "ea", "ea app", 
            "origin", "ubisoft connect", "ubisoft", "connect", 
            "battle.net", "riot games", "rockstar games", "rockstar", 
            "xbox", "xbox app", "gog galaxy", "amazon games", "itch.io", "humble",
            "heronite", "heroic"
        ]
        
        self._validation_cache = {}
        self.unknown_entries = []
        self._library_ai = LibraryAIClassifier()
        self._metadata_service = MetadataEnrichmentService()

    def _is_game_valid_and_installed(self, g: dict) -> bool:
        """Verify that a game entry is a valid game and actually exists on disk (not uninstalled/corrupted)."""
        if not isinstance(g, dict) or not g.get("name"):
            return False
            
        name = g.get("name", "").strip()
        install_path = g.get("install_path")
        exe_path = g.get("exe_path")
        
        cache_key = f"{name}_{install_path}_{exe_path}"
        if hasattr(self, '_validation_cache') and cache_key in self._validation_cache:
            return self._validation_cache[cache_key]

        name_lower = name.lower()
        platform = g.get("platform", "")
        
        # 0. Container and system directories are NEVER games
        if name_lower in ["steamapps", "steamlibrary", "common", "my games", "games"]:
            if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
            return False

        # 1. Allow Whitelisted Platform Launchers (e.g. Steam, Epic, Xbox)
        is_launcher = (g.get("type") == "LAUNCHER") or any(wl == name_lower for wl in self.launcher_whitelist) or (name == platform)
        if is_launcher:
            exe = g.get("exe_path")
            if exe and not exe.startswith("shell:") and not exe.endswith(":") and not os.path.exists(exe):
                if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
                return False
            if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = True
            return True

        # Emulated / ROM game validation (validate ROM path exists on disk)
        if g.get("is_emulated"):
            rom = g.get("rom_path")
            if rom and os.path.exists(rom):
                if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = True
                return True
            discs = g.get("discs") or []
            if any(d.get("path") and os.path.exists(d["path"]) for d in discs):
                if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = True
                return True
            if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
            return False

        # Check against library root folder names (e.g. "epic games", "ubisoft games", "program files")
        if name_lower in self.library_root_names:
            if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
            return False

        # 2. Check Universal Non-Game & Junk Filter
        path_lower = str(install_path or exe_path or "").lower()
        bonus_markers = ["soundtrack", "mini soundtrack", "digital artwork", "artbook", "bonus content"]
        if any(marker in path_lower for marker in bonus_markers):
            if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
            return False
        if any(junk in name_lower for junk in self.junk_keywords):
            if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
            return False

        # 3. Handle UWP / Xbox games
        if platform == "Xbox":
            if any(x in name_lower for x in ["zune", "media", "calculator", "camera", "maps", "weather", "phone", "terminal"]):
                if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
                return False
            if install_path and not os.path.exists(install_path):
                if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
                return False
            if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = True
            return True

        # 4. Verify Local / Steam / Epic / Ubisoft / EA / GOG / Rockstar installation on disk
        install_path = g.get("install_path")
        exe_path = g.get("exe_path")

        if install_path and install_path != "Shortcut":
            if not os.path.exists(install_path):
                if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
                return False  # Install directory deleted -> Uninstalled!

            # Check if directory is empty or has zero executable binaries
            try:
                p = Path(install_path)
                if p.is_dir():
                    has_exe = False
                    if exe_path and os.path.exists(exe_path):
                        has_exe = True
                    else:
                        for entry in p.glob("*.exe"):
                            has_exe = True
                            break
                        if not has_exe:
                            for entry in p.glob("*/*.exe"):
                                has_exe = True
                                break
                    if not has_exe:
                        if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
                        return False  # Empty directory without executables -> Uninstalled remnant!
            except Exception:
                pass

        if exe_path and not exe_path.startswith("shell:") and not exe_path.endswith(":"):
            if not os.path.exists(exe_path):
                if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = False
                return False
        
        if hasattr(self, '_validation_cache'): self._validation_cache[cache_key] = True
        return True

    def _get_exe_product_name(self, exe_path: str) -> Optional[str]:
        """Extract official game title dynamically from Windows executable PE resource metadata.
        Works universally for 100,000+ titles without needing any hardcoded lists.
        """
        if not exe_path or not os.path.exists(exe_path):
            return None
        try:
            import ctypes
            from ctypes import wintypes

            version_dll = ctypes.windll.version
            size = version_dll.GetFileVersionInfoSizeW(str(exe_path), None)
            if not size:
                return None

            res = ctypes.create_string_buffer(size)
            if not version_dll.GetFileVersionInfoW(str(exe_path), 0, size, res):
                return None

            # Look up translation table or common English language code
            translations = ["\\StringFileInfo\\040904b0\\", "\\StringFileInfo\\000004b0\\", "\\StringFileInfo\\040904e4\\"]
            for trans in translations:
                for prop in ["FileDescription", "ProductName"]:
                    sub_block = f"{trans}{prop}"
                    ptr = wintypes.LPVOID()
                    val_len = wintypes.UINT()
                    if version_dll.VerQueryValueW(res, sub_block, ctypes.byref(ptr), ctypes.byref(val_len)) and val_len.value > 1:
                        val = ctypes.wstring_at(ptr)
                        if val and val.strip():
                            clean = val.strip()
                            # Ensure it's not a generic engine wrapper string
                            if clean.lower() not in ["game", "launcher", "application", "setup", "bootstrapper", "win64"]:
                                return clean
        except Exception:
            pass
        return None

    def _resolve_game_root(self, path: Path) -> Path:
        """
        Dynamically ascends the directory hierarchy to resolve the true canonical Game Root.
        Works across any game engine (REDengine, Unreal Engine, Unity, Decima, Source 2, Frostbite)
        by walking up past any architecture, engine, binary, or tool subfolders (e.g. bin/x64,
        redmod/bin, Engine/Binaries/Win64, Project/Binaries/Win64) without crossing library boundaries.
        """
        if not path:
            return path
        
        # If passed a file, start from its directory
        curr = path if path.is_dir() else path.parent
        
        # Walk up while current folder name is a known generic/internal subfolder or crack group
        while curr.parent != curr:
            curr_name_lower = curr.name.lower().strip()
            parent_name_lower = curr.parent.name.lower().strip()
            
            # Stop if current folder is a library root or parent is drive root
            if curr_name_lower in self.library_root_names or curr.parent.parent == curr:
                break
                
            # If parent is a library root, stop ascending unless current is an obvious generic/architecture folder
            if parent_name_lower in self.library_root_names:
                if curr_name_lower not in ["bin", "binaries", "x64", "win64", "win32", "x86", "release", "shipping", "retail", "redmod", "game", "tools"]:
                    break

            # 1. Direct generic subfolder or crack group match
            is_subfolder = (
                curr_name_lower in self.generic_subfolders
                or curr_name_lower in self.crack_groups
                or any(curr_name_lower == g for g in self.generic_subfolders)
                or curr_name_lower.startswith("bin")
                or curr_name_lower.startswith("redmod")
                or (curr_name_lower.startswith("_") and curr_name_lower not in ["_games"])
            )
            
            # 2. Unreal Engine Project / Engine module detection (e.g. <GameRoot>/b1/Binaries or <GameRoot>/Engine/Binaries)
            if not is_subfolder:
                has_engine_sibling = (curr.parent / "Engine").is_dir() or (curr.parent / "engine").is_dir()
                has_binaries_child = (curr / "Binaries").is_dir() or (curr / "binaries").is_dir()
                if (has_engine_sibling or has_binaries_child) and parent_name_lower not in self.library_root_names:
                    is_subfolder = True

            if is_subfolder:
                curr = curr.parent
            else:
                break
                
        return curr

    @staticmethod
    def _is_non_game_exe_name(exe_name: str) -> bool:
        """Return True for uninstallers, redistributables, and crash reporters that should never be picked as game exes."""
        n = exe_name.lower()
        return (
            n.startswith(("unins", "vc_redist", "vcredist", "dxwebsetup", "crashreport", "crs-handler", "crs-uploader", "crs-video"))
            or n in {"setup.exe", "install.exe", "quicksfv.exe", "ue4prereqsetup_x64.exe", "ueprereqsetup_x64.exe"}
        )

    def _collect_game_executables(self, folder: Path, max_depth: int = 5) -> list[Path]:
        """
        Recursively discover all launchable game executables within a directory tree up to max_depth.
        Skips crack folders, installers, crash tools, and known non-game directories.
        """
        if not folder or not folder.exists() or not folder.is_dir():
            return []

        exes = []
        skip_folder_names = set(self.crack_groups)
        skip_folder_names.update({
            "node_modules", ".git", ".vscode", "temp", "tmp", "logs", 
            "shadercache", "directx", "vcredist", "_commonredist", "support", 
            "installers", "$recycle.bin", "system volume information",
            "assets", "content", "sound", "sounds", "audio", "music", "textures", "texture",
            "media", "data", "movies", "videos", "localization", "loc", "maps", "levels", "dlc",
            "soundtrack", "soundtracks", "mini soundtrack", "ost", "artwork", "artbook",
            "digital artwork", "digital artwork & mini soundtrack", "digital artwork and mini soundtrack",
            "bonus", "bonus content", "extras"
        })

        def walk(curr_dir: Path, depth: int):
            if depth > max_depth:
                return
            try:
                for entry in os.scandir(curr_dir):
                    if entry.is_dir(follow_symlinks=False):
                        entry_lower = entry.name.lower()
                        if entry_lower not in skip_folder_names and not entry.name.startswith(("$", ".")):
                            walk(Path(entry.path), depth + 1)
                    elif entry.is_file(follow_symlinks=False):
                        if entry.name.lower().endswith(".exe") and not self._is_non_game_exe_name(entry.name):
                            try:
                                if entry.stat().st_size >= 1024 * 1024:  # 1MB threshold
                                    exes.append(Path(entry.path))
                            except (OSError, IOError):
                                pass
            except (PermissionError, OSError):
                pass

        walk(folder, 0)
        return exes

    def _select_best_exe(self, exes, game_name=""):
        """Select the best executable for starting the game, preferring main game binaries over tools/launchers."""
        if not exes:
            return None
        
        exes_paths = [Path(e) for e in exes if e and Path(e).exists()]
        if not exes_paths:
            return None

        game_name_lower = game_name.lower().strip()
        
        # 1. SPECIAL CASE OVERRIDES:
        if "grand theft auto" in game_name_lower or "gta" in game_name_lower:
            for p in exes_paths:
                if p.name.lower() == "playgtav.exe":
                    return str(p)
        elif "need for speed" in game_name_lower or "nfs" in game_name_lower or "heat" in game_name_lower:
            for p in exes_paths:
                p_name = p.name.lower()
                if p_name in ["nfsheat.exe", "nfs.exe", "needforspeed.exe"] or (p_name.startswith("nfs") and "trial" not in p_name and "demo" not in p_name):
                    return str(p)

        # 2. Filter out crack group executables, installers, uninstallers, crash handlers, and pure auxiliary binaries
        excluded_stems = {
            "setup", "install", "installer", "uninstall", "uninstaller",
            "unins000", "unins001", "update", "updater", "patch", "quicksfv",
            "bootstrappackagedgame", "crashreportclient", "crashpad_handler",
            "unitycrashhandler", "unitycrashhandler64", "unitycrashhandler32",
            "werfault", "redcrashreporter",
        }
        filtered_exes = []
        for p in exes_paths:
            name_no_ext = p.stem.lower()
            if (
                name_no_ext in excluded_stems
                or name_no_ext.startswith(("unins0", "unitycrashhandler", "steam_api", "steamclient"))
                or name_no_ext in self.crack_groups
            ):
                continue
            in_crack_dir = any(part.lower() in self.crack_groups for part in p.parts[:-1])
            if in_crack_dir:
                continue
            filtered_exes.append(p)
            
        if not filtered_exes:
            filtered_exes = exes_paths
            
        # 3. Dynamic Scoring of Executables
        clean_game_name = "".join(filter(str.isalnum, game_name_lower))
        
        def score_exe(p: Path) -> float:
            score = 0.0
            p_name_lower = p.name.lower()
            p_stem_lower = p.stem.lower()
            p_parts_lower = [part.lower() for part in p.parts[:-1]]
            
            # Check auxiliary penalty in name or any parent directory
            is_auxiliary = any(k in p_name_lower for k in self.auxiliary_exe_keywords)
            in_aux_dir = any(any(k in part for k in ["redmod", "crashreport", "tools", "support", "redist", "easyanticheat", "battleye", "engine", "plugins"]) for part in p_parts_lower)
            
            if is_auxiliary:
                score -= 150.0
            if in_aux_dir:
                score -= 60.0
                
            # Check size
            try:
                size_mb = p.stat().st_size / (1024 * 1024)
            except Exception:
                size_mb = 0
                
            if size_mb < 1.0:
                score -= 50.0  # Under 1MB is likely a small utility or helper
            else:
                score += min(size_mb, 50.0)  # Up to 50 points for larger binary size
                
            # Unreal Engine Shipping binaries
            if "shipping" in p_stem_lower:
                score += 45.0
                
            # Name matching
            clean_stem = "".join(filter(str.isalnum, p_stem_lower))
            if clean_game_name and (clean_stem == clean_game_name or clean_stem in clean_game_name or clean_game_name in clean_stem):
                score += 60.0
                
            # PE Product Name match
            try:
                pe_name = self._get_exe_product_name(str(p))
                if pe_name:
                    clean_pe = "".join(filter(str.isalnum, pe_name.lower()))
                    if clean_game_name and (clean_pe == clean_game_name or clean_pe in clean_game_name or clean_game_name in clean_pe):
                        score += 80.0
            except Exception:
                pass
                
            # Launcher keywords (positive for wrapper/play executables unless penalized by auxiliary)
            if any(k in p_name_lower for k in ["play", "launch", "start"]):
                if not is_auxiliary and not in_aux_dir:
                    score += 20.0
                    
            return score

        scored_exes = sorted(filtered_exes, key=score_exe, reverse=True)
        return str(scored_exes[0])

    def _ensure_cache_dir(self):
        """Ensure the config directory exists."""
        self.cache_file.parent.mkdir(parents=True, exist_ok=True)

    def _migrate_legacy_cache(self, filename: str):
        """Migrate cached game databases from install directory to persistent AppData.

        Ensures user game libraries survive NSIS installer upgrades which wipe the
        installation directory but leave %APPDATA% untouched.
        """
        try:
            legacy_dir = Path(__file__).parent.parent / "config"
            if not legacy_dir.exists() or legacy_dir.resolve() == self.cache_file.parent.resolve():
                return

            import shutil

            # 1. Migrate target user cache if not present in persistent storage
            legacy_file = legacy_dir / filename
            if legacy_file.exists() and not self.cache_file.exists():
                try:
                    shutil.copy2(legacy_file, self.cache_file)
                    logger.info("Migrated legacy game cache %s to persistent AppData: %s", legacy_file.name, self.cache_file)
                except Exception as exc:
                    logger.debug("Failed migrating %s: %s", filename, exc)

            # 2. Migrate master games_db.json if not present in persistent storage
            persistent_master = self.cache_file.parent / "games_db.json"
            legacy_master = legacy_dir / "games_db.json"
            if legacy_master.exists() and not persistent_master.exists():
                try:
                    shutil.copy2(legacy_master, persistent_master)
                    logger.info("Migrated legacy master games_db.json to persistent AppData")
                except Exception as exc:
                    logger.debug("Failed migrating master games_db.json: %s", exc)

            # 3. Migrate any other user caches
            for legacy_other in legacy_dir.glob("games_db_*.json"):
                target_dest = self.cache_file.parent / legacy_other.name
                if not target_dest.exists():
                    try:
                        shutil.copy2(legacy_other, target_dest)
                        logger.info("Migrated legacy user cache %s to persistent AppData", legacy_other.name)
                    except Exception:
                        pass
        except Exception as exc:
            logger.debug("Legacy cache migration check note: %s", exc)

    def load_cached_games(self):
        """Return cached results for instant startup (Local-First Architecture).

        Priority order:
        1. Local JSON cache / Local SQLite DB (Instant <1ms read)
        2. Cloud Supabase DB / Distributed Server (Fallback if first run or sync in background)
        """
        games = []

        # --- 1. Local JSON cache (Instant NVMe read) ---
        if self.cache_file.exists():
            try:
                if self.cache_file.stat().st_size == 0:
                    self.cache_file.unlink(missing_ok=True)
                else:
                    with open(self.cache_file, "r", encoding="utf-8") as f:
                        cached_json = json.load(f)
                        if isinstance(cached_json, list) and len(cached_json) > 0:
                            games = cached_json
                            logger.debug("Loaded %d games instantly from local JSON cache", len(games))
            except Exception as exc:
                logger.debug("Local JSON cache read error: %s", exc)
                try:
                    self.cache_file.unlink(missing_ok=True)
                except Exception:
                    pass

        # Fallback to master/machine games_db.json if user cache is empty/missing
        if not games:
            master_cache = self.cache_file.parent / "games_db.json"
            if master_cache.exists() and master_cache != self.cache_file:
                try:
                    with open(master_cache, "r", encoding="utf-8") as f:
                        cached_json = json.load(f)
                        if isinstance(cached_json, list) and len(cached_json) > 0:
                            games = cached_json
                            logger.info("Loaded %d games from master machine cache for user %s", len(games), self.user_id)
                            # Seed user cache file so it stays populated
                            try:
                                with open(self.cache_file, "w", encoding="utf-8") as uf:
                                    json.dump(games, uf, indent=2)
                            except Exception:
                                pass
                except Exception as exc:
                    logger.debug("Master JSON cache read error: %s", exc)

        # Fallback to any existing games_db_*.json in the config directory (most recently modified)
        if not games and self.cache_file.parent.exists():
            try:
                candidate_files = sorted(
                    self.cache_file.parent.glob("games_db_*.json"),
                    key=lambda p: p.stat().st_mtime,
                    reverse=True
                )
                for cand in candidate_files:
                    if cand == self.cache_file:
                        continue
                    try:
                        with open(cand, "r", encoding="utf-8") as cf:
                            cand_json = json.load(cf)
                            if isinstance(cand_json, list) and len(cand_json) > 0:
                                games = cand_json
                                logger.info("Loaded %d games from sibling cache (%s) for user %s", len(games), cand.name, self.user_id)
                                # Seed master and current cache files
                                try:
                                    master_cache = self.cache_file.parent / "games_db.json"
                                    with open(master_cache, "w", encoding="utf-8") as mf:
                                        json.dump(games, mf, indent=2)
                                    with open(self.cache_file, "w", encoding="utf-8") as uf:
                                        json.dump(games, uf, indent=2)
                                except Exception:
                                    pass
                                break
                    except Exception:
                        continue
            except Exception as exc:
                logger.debug("Sibling JSON cache search note: %s", exc)

        # Fallback to legacy install directory cache if persistent storage is empty
        if not games:
            try:
                legacy_dir = Path(__file__).parent.parent / "config"
                if legacy_dir.exists() and legacy_dir.resolve() != self.cache_file.parent.resolve():
                    legacy_file = legacy_dir / self.cache_file.name
                    if not legacy_file.exists():
                        legacy_file = legacy_dir / "games_db.json"
                    if legacy_file.exists():
                        with open(legacy_file, "r", encoding="utf-8") as lf:
                            leg_json = json.load(lf)
                            if isinstance(leg_json, list) and len(leg_json) > 0:
                                games = leg_json
                                logger.info("Loaded %d games from legacy install directory for user %s", len(games), self.user_id)
            except Exception as exc:
                logger.debug("Legacy install cache read note: %s", exc)

        # --- 2. Try Local SQLite cache (if JSON was empty) ---
        if not games:
            try:
                try:
                    from ai_brain.memory import GameMemory
                except ImportError:
                    from Gaming.backend.ai_brain.memory import GameMemory
                mem = GameMemory(config=self.config)
                res = mem.load_local_games(self.user_id)
                if res:
                    logger.info("Loaded %d games from local SQLite cache for user %s", len(res), self.user_id)
                    games = res
                    # Re-seed JSON cache from SQLite
                    try:
                        master_cache = self.cache_file.parent / "games_db.json"
                        with open(master_cache, "w", encoding="utf-8") as mf:
                            json.dump(games, mf, indent=2)
                        with open(self.cache_file, "w", encoding="utf-8") as uf:
                            json.dump(games, uf, indent=2)
                    except Exception:
                        pass
            except Exception as exc:
                logger.debug("Local SQLite load note: %s", exc)

        # --- 3. If local cache existed, trigger a non-blocking background cloud sync ---
        if games and _DB_MANAGER_AVAILABLE and self.user_id:
            def _async_cloud_refresh():
                try:
                    db = get_db()
                    if db.available:
                        cloud_res = db.load_games(self.user_id)
                        if cloud_res and len(cloud_res) != len(games):
                            logger.info("[BackgroundSync] Synced %d games from Supabase", len(cloud_res))
                except Exception:
                    pass
            threading.Thread(target=_async_cloud_refresh, name="BackgroundCloudGameSync", daemon=True).start()

        # --- 4. Fallback: If NO local games exist at all (first run ever), query Cloud DB with strict fast timeout ---
        if not games:
            if _DB_MANAGER_AVAILABLE and self.user_id:
                try:
                    db = get_db()
                    if db.available:
                        res = db.load_games(self.user_id)
                        if res:
                            logger.info("Loaded %d games from Supabase for user %s", len(res), self.user_id)
                            games = res
                except Exception as exc:
                    logger.warning("Supabase load failed: %s", exc)

            if not games and self.user_id:
                for library_server_url in [
                    "https://mission-control-wz0l.onrender.com",
                    "https://mission-control-service-g7hfgye5hcamc9f2.centralindia-01.azurewebsites.net",
                    "https://mission-control-server-okj7.onrender.com",
                ]:
                    try:
                        import urllib.request
                        url = f"{library_server_url}/api/games?clerk_id={urllib.parse.quote(self.user_id)}&limit=100"
                        req = urllib.request.Request(url, headers={"User-Agent": "MissionControl-Backend/1.0"})
                        with urllib.request.urlopen(req, timeout=2.5) as resp:
                            data = json.loads(resp.read().decode("utf-8"))
                            if data and "games" in data:
                                mapped_games = []
                                for g in data["games"]:
                                    inst_list = g.get("installations", [])
                                    primary_inst = inst_list[0] if inst_list else {}
                                    mapped_games.append({
                                        "id": g["id"],
                                        "name": g.get("name") or g.get("title", ""),
                                        "title": g.get("title") or g.get("name", ""),
                                        "platform": primary_inst.get("store", "distributed"),
                                        "exe_path": primary_inst.get("exe_path", "") or primary_inst.get("exePath", ""),
                                        "install_path": primary_inst.get("install_path", "") or primary_inst.get("installPath", ""),
                                        "install_dir": primary_inst.get("install_path", "") or primary_inst.get("installPath", ""),
                                        "source": primary_inst.get("store", "distributed"),
                                        "size_bytes": primary_inst.get("size_bytes", 0) or primary_inst.get("sizeBytes", 0),
                                        "version": primary_inst.get("version", ""),
                                        "last_played": 0,
                                        "play_time_mins": 0,
                                        "cover_url": g.get("cover_url", ""),
                                        "icon": g.get("cover_url", ""),
                                        "icon_url": g.get("cover_url", ""),
                                        "node_id": primary_inst.get("node_id", "") or primary_inst.get("nodeId", ""),
                                        "installations": inst_list
                                    })
                                if mapped_games:
                                    logger.info("Loaded %d games from Distributed Library Server (%s) for user %s", len(mapped_games), library_server_url, self.user_id)
                                    games = mapped_games
                                    break
                    except Exception as exc:
                        logger.debug("Library server connection to %s failed: %s", library_server_url, exc)

        # Clean trademark symbols, spaces, normalize names, and purge uninstalled/junk games
        if games:
            cleaned_games = []
            for g in games:
                if not isinstance(g, dict) or not (g.get("name") or g.get("title")):
                    continue
                name = g.get("name") or g.get("title", "")
                for symbol in ["™", "®", "\u2122", "\u00ae", "\x99"]:
                    name = name.replace(symbol, "")
                name = name.replace("–", "-").replace("—", "-").replace("\x96", "-").replace("\u2013", "-").replace("\u2014", "-")
                name = " ".join(name.split())
                
                # Dynamically resolve official commercial title from executable binary metadata
                if len(name) < 6 or name.lower() in ["game", "play", "launcher", "shipping", "ue4", "sp23", "cod23", "start"]:
                    exe_meta = self._get_exe_product_name(g.get("exe_path"))
                    if exe_meta:
                        name = exe_meta
                g["name"] = name

                # Validate and resolve local_banner generically
                if g.get("local_banner"):
                    banner_str = str(g["local_banner"]).strip()
                    if banner_str.lower() in ["null", "none", ""]:
                        g["local_banner"] = None
                    elif not banner_str.startswith("http") and not os.path.exists(banner_str):
                        g["local_banner"] = None

                # Dynamically resolve missing or stale game icons from extracted icon repository
                has_valid_icon = False
                if g.get("icon"):
                    icon_str = str(g["icon"]).strip()
                    if icon_str.startswith("http") or (icon_str.lower() not in ["null", "none", ""] and os.path.exists(icon_str)):
                        has_valid_icon = True

                if not has_valid_icon:
                    icons_dir = Path(__file__).parent.parent / "data" / "icons"
                    game_id = g.get("id") or ""
                    safe_id = "".join(c for c in game_id if c.isalnum() or c in ("_", "-")).rstrip()
                    name_clean = "".join(c for c in g.get("name", "") if c.isalnum())
                    candidates = []
                    if safe_id:
                        candidates.append(icons_dir / f"{safe_id}.png")
                    if name_clean:
                        candidates.append(icons_dir / f"{name_clean}.png")
                        candidates.append(icons_dir / f"C_{name_clean}.png")
                        # Also check GTA V / 5 abbreviations
                        gta_variant = name_clean.replace("GrandTheftAuto", "GTA").replace("5", "V")
                        if gta_variant != name_clean:
                            candidates.append(icons_dir / f"{gta_variant}.png")
                            candidates.append(icons_dir / f"C_{gta_variant}.png")
                        # Also check Resident Evil Requiem / RE9 variants
                        name_clean_lower = name_clean.lower()
                        if any(kw in name_clean_lower for kw in ["residentevilrequiem", "residentevil9", "biohazardrequiem", "re9", "requiem"]):
                            candidates.append(icons_dir / "C_ResidentEvilRequiem.png")
                            candidates.append(icons_dir / "ResidentEvilRequiem.png")
                    if g.get("exe_path"):
                        exe_stem = Path(g["exe_path"]).stem
                        candidates.append(icons_dir / f"{exe_stem}.png")
                        candidates.append(icons_dir / f"C_{exe_stem}.png")
                        exe_clean = "".join(c for c in exe_stem if c.isalnum())
                        if exe_clean != exe_stem:
                            candidates.append(icons_dir / f"{exe_clean}.png")
                            candidates.append(icons_dir / f"C_{exe_clean}.png")
                        if any(kw in exe_clean.lower() for kw in ["requiem", "re9", "residentevil9"]):
                            candidates.append(icons_dir / "C_ResidentEvilRequiem.png")

                    for cand in candidates:
                        if cand.exists():
                            g["icon"] = str(cand)
                            break

                # Enforce platform launcher typing and genre for whitelisted ecosystem launchers
                name_clean = g.get("name", "").strip().lower()
                if (
                    any(wl == name_clean for wl in self.launcher_whitelist)
                    or name_clean in ["heronite", "heroic"]
                    or g.get("id") == "heronite_launcher"
                    or (g.get("platform", "").lower() in ["heronite", "heroic"] and (name_clean in ["heronite", "heroic"] or g.get("type") == "LAUNCHER"))
                ):
                    g["type"] = "LAUNCHER"
                    g["genre"] = "PLATFORM"
                    g["features"] = []
                    if not g.get("tags"):
                        g["tags"] = ["SYSTEM"]

                # Validate whether game is still installed and is not software junk
                if self._is_game_valid_and_installed(g):
                    cleaned_games.append(g)

            # Deduplicate games across platforms (e.g. Steam + Heronite) and merge installations
            deduped = {}
            for g in cleaned_games:
                is_launcher = (g.get("type") == "LAUNCHER") or (g.get("genre") == "PLATFORM") or any(wl == g.get("name", "").strip().lower() for wl in self.launcher_whitelist)
                norm_title = "".join(c for c in (g.get("name") or "").lower() if c.isalnum())
                key = f"launcher_{norm_title}" if is_launcher else f"game_{norm_title}"
                if key not in deduped:
                    deduped[key] = g
                else:
                    existing = deduped[key]
                    if g.get("features"):
                        existing_feats = set(existing.get("features") or [])
                        new_feats = set(g.get("features") or [])
                        existing["features"] = sorted(list(existing_feats | new_feats))

                    existing_inst = existing.get("installations") or []
                    if not existing_inst and existing.get("platform"):
                        existing_inst = [{
                            "store": existing.get("platform"),
                            "exe_path": existing.get("exe_path", ""),
                            "install_path": existing.get("install_path", "")
                        }]
                    new_inst = g.get("installations") or []
                    if not new_inst and g.get("platform"):
                        new_inst = [{
                            "store": g.get("platform"),
                            "exe_path": g.get("exe_path", ""),
                            "install_path": g.get("install_path", "")
                        }]
                    merged_inst = list(existing_inst)
                    for ni in new_inst:
                        if not any(ei.get("store") == ni.get("store") and ei.get("exe_path") == ni.get("exe_path") for ei in merged_inst):
                            merged_inst.append(ni)
                    existing["installations"] = merged_inst

                    if g.get("platform") == "Steam" and existing.get("platform") != "Steam":
                        for k in ["name", "platform", "id", "local_banner", "icon"]:
                            if g.get(k):
                                existing[k] = g[k]
                    elif g.get("exe_path") and not existing.get("exe_path"):
                        existing["exe_path"] = g["exe_path"]
                        existing["install_path"] = g.get("install_path") or existing.get("install_path")

            games = list(deduped.values())

        return games

    def save_games_to_cache(self, games):
        """Persist results to Supabase (primary), local SQLite (backup/E2EE), and JSON (legacy fallback)."""
        # --- 1. Save to Supabase ---
        if _DB_MANAGER_AVAILABLE and self.user_id:
            try:
                db = get_db()
                if db.available:
                    db.save_games(games, self.user_id)
            except Exception as exc:
                logger.warning("Supabase save failed, continuing with SQLite fallback: %s", exc)

        # --- 2. Always write to local SQLite cache (with E2EE capability) ---
        try:
            try:
                from ai_brain.memory import GameMemory
            except ImportError:
                from Gaming.backend.ai_brain.memory import GameMemory
            mem = GameMemory(config=self.config)
            target_user = self.user_id or "guest"
            mem.save_local_games(target_user, games)
        except Exception as exc:
            logger.warning("Local SQLite save failed: %s", exc)

        # --- 3. Write persistent local JSON cache (atomic write) ---
        try:
            self._ensure_cache_dir()
            tmp_cache = self.cache_file.with_suffix(".tmp")
            with open(tmp_cache, "w", encoding="utf-8") as f:
                json.dump(games, f, indent=2)
            tmp_cache.replace(self.cache_file)

            # Always maintain machine-level master cache games_db.json
            master_cache = self.cache_file.parent / "games_db.json"
            if self.cache_file != master_cache:
                tmp_master = master_cache.with_suffix(".tmp")
                with open(tmp_master, "w", encoding="utf-8") as mf:
                    json.dump(games, mf, indent=2)
                tmp_master.replace(master_cache)

            # Preserve UNKNOWN entries separately for future rescanning/reclassification
            if getattr(self, "unknown_entries", None):
                unknown_file = self.cache_file.parent / "unknown_games.json"
                tmp_unk = unknown_file.with_suffix(".tmp")
                with open(tmp_unk, "w", encoding="utf-8") as uf:
                    json.dump(self.unknown_entries, uf, indent=2)
                tmp_unk.replace(unknown_file)
        except (PermissionError, OSError) as perm_exc:
            logger.debug("Persistent storage write failed (%s); writing to local config directory", perm_exc)
            try:
                local_dir = Path(__file__).parent.parent / "config"
                local_dir.mkdir(parents=True, exist_ok=True)
                local_cache = local_dir / self.cache_file.name
                tmp_local = local_cache.with_suffix(".tmp")
                with open(tmp_local, "w", encoding="utf-8") as f:
                    json.dump(games, f, indent=2)
                tmp_local.replace(local_cache)
            except Exception as exc:
                logger.debug("Failed to write local JSON cache fallback: %s", exc)
        except Exception as exc:
            logger.debug("Failed to write JSON cache atomically: %s", exc)

    def _detect_features(self, game_path):
        """Check for NVIDIA technologies and HDR in the game files."""
        features = []
        try:
            path = Path(game_path)
            if not path.exists(): return features

            path_str = str(path).lower()
            if any(wl in path_str for wl in self.launcher_whitelist) or any(wl in path.name.lower() for wl in self.launcher_whitelist):
                return []

            dlss_found = False
            fg_found = False
            pt_found = False
            reflex_found = False
            rt_found = False
            physx_found = False
            ansel_found = False
            hdr_files_found = False
            is_frostbite = False
            exes_to_scan = []

            # We limit traversal depth to prevent scanning deep data subfolders (e.g. assets)
            # Increased max_depth to 5 to reach Engine/Binaries/ThirdParty/NVIDIA/ folders
            max_depth = 5
            dirs_visited = 0
            max_dirs = 250
            skip_feature_dirs = {
                "assets", "content", "media", "sound", "textures", "resources", "data",
                "movies", "videos", "audio", "music", "localization", "locales",
                "shaders", "paks", "dlc", "mods", "workshop", "screenshots",
                "logs", "saves", "cache", "temp", "node_modules", ".git",
                "redist", "_commonredist", "directx", "vcredist", "support",
            }
            
            def scan_dir(dir_path, depth):
                nonlocal dlss_found, fg_found, pt_found, reflex_found, rt_found, physx_found, ansel_found, hdr_files_found, is_frostbite, dirs_visited
                if depth > max_depth or dirs_visited >= max_dirs:
                    return
                dirs_visited += 1
                try:
                    for entry in os.scandir(dir_path):
                        if entry.is_dir(follow_symlinks=False):
                            name_lower = entry.name.lower()
                            if name_lower not in skip_feature_dirs:
                                scan_dir(entry.path, depth + 1)
                        elif entry.is_file(follow_symlinks=False):
                            name_lower = entry.name.lower()
                            
                            # Frostbite Engine detection (EA games natively support HDR)
                            if name_lower.endswith(".cas") or name_lower.endswith(".sb") or name_lower == "initfs_win32":
                                is_frostbite = True
                                
                            # 1. DLSS & Frame Gen & Path Tracing
                            if name_lower == "nvngx_dlss.dll":
                                dlss_found = True
                            elif name_lower == "nvngx_dlssg.dll":
                                dlss_found = True
                                fg_found = True
                            elif name_lower == "nvngx_dlssrr.dll":
                                dlss_found = True
                                rt_found = True
                                pt_found = True
                            # 2. Reflex
                            elif name_lower == "nvlowlatency.dll" or name_lower == "sl.interposer.dll":
                                reflex_found = True
                            # 3. Ray Tracing / RTX
                            elif (name_lower.startswith("d3d12raytracing") or (name_lower.startswith("rtx_") and name_lower.endswith(".dll")) or ("dxr" in name_lower and not any(x in name_lower for x in ["redist", "setup", "install", "dist"]))) and name_lower.endswith(".dll"):
                                rt_found = True
                            # 4. PhysX
                            elif name_lower.startswith("physx"):
                                physx_found = True
                            # 5. Ansel
                            elif name_lower.startswith("anselsdk"):
                                ansel_found = True
                            # 6. HDR asset fallback check
                            elif "hdr" in name_lower and not any(x in name_lower for x in ["crash", "report", "unins"]):
                                hdr_files_found = True
                            # 7. Exes
                            elif name_lower.endswith(".exe"):
                                try:
                                    if entry.stat().st_size > 1024 * 1024:
                                        exes_to_scan.append(entry.path)
                                except Exception:
                                    pass
                except Exception:
                    pass

            scan_dir(game_path, 0)

            if dlss_found: features.append("DLSS")
            if fg_found: features.append("FRAME_GEN")
            if pt_found: features.append("PATH_TRACING")
            if reflex_found: features.append("REFLEX")
            if rt_found: features.append("RTX")
            if physx_found: features.append("PHYSX")
            if ansel_found: features.append("ANSEL")
            
            # Legacy technology is Reflex, PhysX, or Ansel in games without DLSS/RTX
            if (reflex_found or physx_found or ansel_found) and not (dlss_found or rt_found):
                features.append("LEGACY")

            # 6. Dynamic HDR Support Check
            hdr_supported = False
            if hdr_files_found or is_frostbite:
                hdr_supported = True
            else:
                hdr_signatures = [
                    "CheckColorSpaceSupport",
                    "SetColorSpace1",
                    "DXGI_COLOR_SPACE_RGB_",
                    "DXGI_COLOR_SPACE_YCBCR_",
                    "HDR10",
                    "scRGB",
                    "SetHDRMetaData",
                    "ST2084",
                    "VK_COLOR_SPACE_HDR10_",
                    "VK_COLOR_SPACE_EXTENDED_SRGB_LINEAR_EXT",
                    "VK_COLOR_SPACE_HDR10_ST2084_EXT",
                    "VK_EXT_hdr_metadata"
                ]

                # MSVC encodes wide character strings as UTF-16 (little-endian)
                # Compile both UTF-8 and UTF-16LE versions to guarantee matching
                byte_signatures = []
                for sig in hdr_signatures:
                    byte_signatures.append(sig.encode('utf-8'))
                    byte_signatures.append(sig.encode('utf-16le'))
                    byte_signatures.append(sig.lower().encode('utf-8'))
                    byte_signatures.append(sig.lower().encode('utf-16le'))

                # Sort exes by size so we scan the main binaries first
                try:
                    exes_to_scan.sort(key=lambda p: os.path.getsize(p), reverse=True)
                except Exception:
                    pass

                # Fast pass: only scan the single largest primary executable and cap read to 1MB
                for exe_path in exes_to_scan[:1]:
                    try:
                        with open(exe_path, "rb") as f:
                            data = f.read(1024 * 1024)
                            if any(sig in data for sig in byte_signatures):
                                hdr_supported = True
                                break
                    except Exception:
                        pass

            if hdr_supported:
                features.append("HDR")
        except Exception: pass
        return features

    def _is_large_exe(self, exe_path, min_bytes=1024*1024):
        """Check if an executable is a real binary (not a 0-byte stub or icon helper).
        Threshold set to 1MB to fully support lightweight indie games, pixel-art titles, 
        GameMaker/Godot/Love2D projects, and retro games.
        """
        try:
            if exe_path and Path(exe_path).exists():
                size = Path(exe_path).stat().st_size
                return size >= min_bytes
        except Exception:
            pass
        return False

    def _is_in_common_game_dir(self, install_path):
        """Check if the install path resides in a known game directory."""
        if not install_path:
            return False
        path_lower = str(install_path).lower()
        common_markers = [
            "steamapps", "steamlibrary", "epic games", 
            "program files\\steam", "program files (x86)\\steam",
            "program files\\epic games", "program files (x86)\\epic games",
            "ubisoft", "battle.net", "battlenet", "ea desktop",
            "origin", "rockstar games", "amazon games",
            "\\games\\", "\\gog games\\", "\\itch\\", "\\humble games\\"
        ]
    def _get_default_library_paths(self) -> list[str]:
        """
        Dynamically discover and aggregate all standard game library paths across all local drives
        including Steam libraries, Epic Games, Ubisoft, GOG Galaxy, EA Desktop, Battle.net,
        Xbox Games, and common custom game folders.
        """
        discovered = set()
        
        # 1. Fixed & available drives across system
        import psutil
        import string
        drives = set()
        try:
            for p in psutil.disk_partitions(all=True):
                if p.mountpoint:
                    drives.add(p.mountpoint)
        except Exception:
            pass
        if sys.platform == "win32":
            for d in string.ascii_uppercase:
                drv = f"{d}:\\"
                if os.path.exists(drv):
                    drives.add(drv)
        if not drives:
            drives = {"C:\\", "D:\\", "E:\\", "F:\\"}

        # 2. Steam Library Folders (from registry, HKCR protocol, shortcuts, and libraryfolders.vdf)
        try:
            steam_dirs = set()
            if sys.platform == "win32":
                # Check HKCR steam:// protocol
                try:
                    for subkey in [r"steam\shell\open\command", r"Steam\shell\open\command"]:
                        try:
                            with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, subkey, 0, winreg.KEY_READ) as k:
                                raw_cmd, _ = winreg.QueryValueEx(k, "")
                                if raw_cmd:
                                    import re
                                    m = re.search(r'"?([^"]+steam\.exe)"?', str(raw_cmd), re.IGNORECASE)
                                    p = m.group(1) if m else str(raw_cmd).split()[0].strip('"')
                                    if os.path.exists(p):
                                        steam_dirs.add(str(Path(p).parent))
                                        break
                        except Exception:
                            continue
                except Exception:
                    pass

                # Check HKCU / HKLM registry
                for root, key_path, val_name in [
                    (winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
                    (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
                    (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath"),
                ]:
                    try:
                        with winreg.OpenKey(root, key_path, 0, winreg.KEY_READ) as key:
                            val, _ = winreg.QueryValueEx(key, val_name)
                            if val and os.path.exists(str(val)):
                                steam_dirs.add(str(val).replace("/", os.sep))
                                break
                    except Exception:
                        continue

            for sdir in steam_dirs:
                sp = Path(sdir)
                if sp.exists():
                    discovered.add(str(sp / "steamapps" / "common"))
                    for vdf_cand in [sp / "steamapps" / "libraryfolders.vdf", sp / "config" / "libraryfolders.vdf"]:
                        if vdf_cand.exists():
                            import re
                            try:
                                with open(vdf_cand, "r", encoding="utf-8", errors="ignore") as f:
                                    for match in re.finditer(r'"path"\s+"([^"]+)"', f.read()):
                                        p = Path(match.group(1).replace("\\\\", "\\")) / "steamapps" / "common"
                                        if p.exists():
                                            discovered.add(str(p))
                            except Exception:
                                pass
        except Exception:
            pass

        # 3. Known standard directories per drive
        standard_dirs = [
            "Games", "SteamLibrary\\steamapps\\common", "SteamLibrary",
            "Epic Games", "Ubisoft\\Ubisoft Game Launcher\\games",
            "Ubisoft Games", "GOG Games", "GOG Galaxy\\Games",
            "EA Games", "Origin Games", "Electronic Arts",
            "Battle.net", "Riot Games", "XboxGames",
            "Program Files\\Epic Games", "Program Files (x86)\\Steam\\steamapps\\common",
            "Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games",
            "Program Files (x86)\\GOG Galaxy\\Games", "Program Files\\EA Games"
        ]
        
        for drive in drives:
            drive_path = Path(drive)
            for s in standard_dirs:
                cand = drive_path / s
                if cand.exists() and cand.is_dir():
                    discovered.add(str(cand))

        # 4. User Public / AppData game paths
        public_games = Path("C:\\Users\\Public\\Games")
        if public_games.exists():
            discovered.add(str(public_games))

        # 5. User custom scan dirs
        custom_dirs = self.config.get("scanner", {}).get("custom_scan_dirs", [])
        for cd in custom_dirs:
            if cd and Path(cd).exists():
                discovered.add(str(Path(cd)))

        return sorted(list(discovered))

    def scan_all(self, progress_callback: Optional[Callable[[int, str], None]] = None):
        """Perform a full scan of all supported platforms with singleton lock protection and multiplexed listeners."""
        with GameScanner._listeners_lock:
            already_running = GameScanner._is_scanning_now
            if progress_callback:
                GameScanner._progress_listeners.append(progress_callback)
                if already_running:
                    try:
                        progress_callback(GameScanner._current_progress, GameScanner._current_status)
                    except Exception:
                        pass

        if already_running:
            logger.info("[GameScanner] Scan already in progress. Multiplexing listener and awaiting active scan completion.")
            finished = GameScanner._scan_completed_event.wait(timeout=120.0)
            if not finished:
                logger.warning("[GameScanner] Active scan wait timed out after 120s.")
            return GameScanner._last_scanned_games or self.load_cached_games()

        if not GameScanner._active_scan_lock.acquire(blocking=False):
            with GameScanner._listeners_lock:
                if progress_callback and progress_callback not in GameScanner._progress_listeners:
                    GameScanner._progress_listeners.append(progress_callback)
                    try:
                        progress_callback(GameScanner._current_progress, GameScanner._current_status)
                    except Exception:
                        pass
            GameScanner._scan_completed_event.wait(timeout=120.0)
            return GameScanner._last_scanned_games or self.load_cached_games()

        GameScanner._is_scanning_now = True
        GameScanner._scan_completed_event.clear()
        GameScanner._current_progress = 0
        GameScanner._current_status = "Starting scan..."
        GameScanner._broadcast_progress(0, "Starting scan...")
        try:
            games = self._execute_scan(GameScanner._broadcast_progress)
            GameScanner._last_scanned_games = games
            GameScanner._current_progress = 100
            GameScanner._current_status = "Complete"
            GameScanner._broadcast_progress(100, "Complete")
            return games
        finally:
            GameScanner._is_scanning_now = False
            GameScanner._scan_completed_event.set()
            with GameScanner._listeners_lock:
                GameScanner._progress_listeners.clear()
            try:
                GameScanner._active_scan_lock.release()
            except RuntimeError:
                pass

    def _execute_scan(self, progress_callback: Optional[Callable[[int, str], None]] = None):
        self.games = []
        scan_steps = [
            ("Steam", self._scan_steam),
            ("Epic Games", self._scan_epic),
            ("Ubisoft", self._scan_ubisoft),
            ("Riot", self._scan_riot),
            ("GOG", self._scan_gog),
            ("Xbox", self._scan_xbox),
            ("Battle.net", self._scan_battlenet),
            ("EA Desktop", self._scan_ea_desktop),
            ("Rockstar", self._scan_rockstar),
            ("Amazon", self._scan_amazon),
            ("Itch.io", self._scan_itch),
            ("Humble Bundle", self._scan_humble),
            ("Heronite", self._scan_heronite),
            ("Start Menu", self._scan_start_menu),
            ("Launcher Fallbacks", self._scan_launchers_fallback),
            ("Uninstall Registry", self._scan_uninstall_registry),
            ("Desktop shortcuts", self._scan_desktop),
            ("Common game folders", self._scan_common_paths),
            ("Drive libraries", self._scan_drives),
            ("Custom directories", self._scan_custom_paths),
            ("Emulators & ROMs", self._scan_emulation),
            ("Deep recursive scan", lambda: self._scan_deep_recursive(max_depth=5)),
        ]

        total_steps = len(scan_steps) + 1
        for index, (label, step) in enumerate(scan_steps):
            if callable(progress_callback):
                pct = max(5, int(((index + 1) / (total_steps + 1)) * 90))
                progress_callback(pct, f"Scanning {label}...")
            try:
                step()
            except Exception as step_err:
                logger.warning("[GameScanner] Error scanning %s: %s", label, step_err)

        # Post-process: Detect features & Filter Junk
        if callable(progress_callback):
            progress_callback(95, "Filtering duplicates and detecting features...")

        unique_games = {}
        path_to_name = {}
        self.unknown_entries = []
        for g in self.games:
            if "name" in g and g["name"]:
                name = g["name"]
                for symbol in ["™", "®", "\u2122", "\u00ae", "\x99"]:
                    name = name.replace(symbol, "")
                name = name.replace("–", "-").replace("—", "-").replace("\x96", "-").replace("\u2013", "-").replace("\u2014", "-")
                g["name"] = " ".join(name.split())

                name_lower_clean = g["name"].lower().strip()
                is_generic = (
                    name_lower_clean in self.generic_subfolders
                    or name_lower_clean in self.crack_groups
                    or any(name_lower_clean == sub for sub in self.generic_subfolders)
                    or name_lower_clean in ["game", "play", "launcher", "shipping", "ue4", "ue5", "sp23", "cod23", "start", "client", "main", "windows"]
                )
                
                # Dynamically resolve official commercial title from executable binary metadata
                if is_generic:
                    exe_meta = self._get_exe_product_name(g.get("exe_path"))
                    if exe_meta:
                        g["name"] = exe_meta
                        name_lower_clean = g["name"].lower().strip()

                # Regex to strip crack groups from the end of a game name (e.g., "Ghost of Tsushima - FLT" -> "Ghost of Tsushima")
                import re
                crack_pattern = re.compile(r'[\s\-_]+(?:' + '|'.join(self.crack_groups) + r')\b', re.IGNORECASE)
                cleaned_name = crack_pattern.sub('', g["name"]).strip(' -_()[]')
                if cleaned_name:
                    g["name"] = cleaned_name
                
                name_lower = g["name"].lower()
                name_nospace = name_lower.replace(" ", "")
                
                # If the name is STILL generic (e.g. "bin", "redmod", "x64") or a crack group name, rescue it via _resolve_game_root
                if name_lower in self.crack_groups or name_nospace in self.crack_groups or name_lower in self.generic_subfolders:
                    target_path = Path(g.get("install_path") or g.get("exe_path") or "")
                    if target_path.exists():
                        resolved_root = self._resolve_game_root(target_path)
                        if resolved_root and resolved_root.name and resolved_root.name.lower() not in self.library_root_names:
                            g["name"] = resolved_root.name
                            g["install_path"] = str(resolved_root)
                            name_lower = g["name"].lower()
                        else:
                            continue # Could not rescue
                    else:
                        continue # Drop it

            # Strict installation and non-game validity verification
            if not self._is_game_valid_and_installed(g):
                continue
            
            # If the platform is "Local", try to detect if it actually belongs to a launcher based on its path
            if g.get("platform") == "Local":
                path_to_check = str(g.get("install_path") or g.get("exe_path") or "").lower()
                if path_to_check:
                    if "steamapps" in path_to_check or "steamlibrary" in path_to_check or "program files\\steam" in path_to_check or "program files (x86)\\steam" in path_to_check:
                        g["platform"] = "Steam"
                    elif "epic games" in path_to_check or "program files\\epic games" in path_to_check or "program files (x86)\\epic games" in path_to_check:
                        g["platform"] = "Epic Games"
                    elif "ubisoft" in path_to_check:
                        g["platform"] = "Ubisoft Connect"
                    elif "battle.net" in path_to_check or "battlenet" in path_to_check:
                        g["platform"] = "Battle.net"
                    elif "ea desktop" in path_to_check or "origin" in path_to_check:
                        g["platform"] = "EA Desktop"
                    elif "rockstar games" in path_to_check:
                        g["platform"] = "Rockstar Games"
                    elif "amazon games" in path_to_check:
                        g["platform"] = "Amazon Games"
                    elif "gog games" in path_to_check:
                        g["platform"] = "GOG Galaxy"
                    elif "itch" in path_to_check:
                        g["platform"] = "Itch.io"
                    elif "humble games" in path_to_check:
                        g["platform"] = "Humble Bundle"

            # Feature Detection - do this early for Local entries
            if "install_path" in g and g["install_path"]:
                g["features"] = self._detect_features(g["install_path"])
            else:
                g["features"] = []

            # Deterministic Classification -> Library AI for Uncertain Candidates -> Metadata & Artwork
            cls_result = classify_candidate(g)
            if cls_result.get("needs_ai") and self._library_ai is not None:
                ai_candidate = {
                    **g,
                    "evidence": cls_result.get("evidence") or {},
                    "installation_source": cls_result.get("installation_source", "UNKNOWN"),
                    "exe_product_name": self._get_exe_product_name(g.get("exe_path")) or "",
                }
                ai_result = self._library_ai.classify_uncertain(ai_candidate)
                if ai_result:
                    cls_result = {**ai_result, "needs_ai": False}

            classification = cls_result["classification"]
            g["classification"] = classification
            g["classification_confidence"] = cls_result.get("confidence", 0.0)
            g["classification_reason"] = cls_result.get("reason", "")
            g["classification_source"] = cls_result.get("source", "deterministic")
            g["installation_source"] = cls_result.get("installation_source") or g.get("installation_source") or "STANDALONE"

            if classification == CLASSIFICATION_UNKNOWN:
                # Preserve UNKNOWN record for future rescanning/reclassification; exclude from default Library
                self.unknown_entries.append(dict(g))
                continue

            if classification == CLASSIFICATION_LAUNCHER:
                g["type"] = "LAUNCHER"
                g["genre"] = "PLATFORM"
                g["features"] = []
                g["name"] = cls_result.get("normalized_name") or g["name"]
                g["platform"] = cls_result.get("platform") or g.get("platform", "Local")
                art = resolve_artwork(g)
                g["cover_url"] = art.get("cover_url")
                g["banner_url"] = art.get("banner_url")
                g["artwork_source"] = art.get("artwork_source")
            else:
                g["type"] = g.get("type") or "GAME"
                if cls_result.get("normalized_name"):
                    g["name"] = cls_result["normalized_name"]
                if not g.get("genre") and cls_result.get("genre"):
                    g["genre"] = cls_result["genre"]

                enriched = self._metadata_service.enrich_game(g, allow_network=True)
                if enriched:
                    if not g.get("genre") or g.get("genre") in ("N/A", "Unknown"):
                        if enriched.get("genre"):
                            g["genre"] = enriched["genre"]
                    for meta_field in ("developer", "publisher", "release_date", "summary", "igdb_id", "sgdb_id"):
                        if not g.get(meta_field) and enriched.get(meta_field):
                            g[meta_field] = enriched[meta_field]

                art = resolve_artwork(g, enriched)
                if art.get("cover_url") and not g.get("cover_url"):
                    g["cover_url"] = art["cover_url"]
                if art.get("banner_url") and not g.get("banner_url"):
                    g["banner_url"] = art["banner_url"]
                g["artwork_source"] = art.get("artwork_source")
            
            # Name Cleanup (e.g. "Arnab - Chrome" -> "Chrome")
            if " - " in g["name"] and g["platform"] == "Local":
                parts = g["name"].split(" - ")
                if len(parts) > 1:
                    g["name"] = parts[-1] # Take the app name part
            
            # Advanced Name Normalization for Duplicate Detection
            # This handles cases like "Epic Games" vs "Epic Games Launcher" vs "EpicGames"
            import re
            name_lower = g.get("name", "").lower().strip()
            is_whitelisted = any(wl == name_lower for wl in self.launcher_whitelist)
            
            # Whitelisted launcher entries bypass word-stripping normalization initially to prevent
            # "Ubisoft Connect" / "GOG Galaxy" / "EA Desktop" from colliding with each other
            # (all would reduce to "ubisoft", "gog", "ea" respectively and overwrite one another).
            # However, we perform a controlled strip on launcher-specific keywords to ensure variations like
            # "Epic Games" vs "Epic Games Launcher" deduplicate cleanly.
            if is_whitelisted:
                clean_name = "".join(filter(str.isalnum, name_lower)).lower()
                clean_name = clean_name.replace("launcher", "").replace("app", "").replace("desktop", "").replace("connect", "").replace("games", "")
            else:
                norm_name = re.sub(r'\[.*?\]', '', name_lower)
                norm_name = re.sub(r'\(.*?\)', '', norm_name)
                # Alias normalization: resolve common title acronyms to canonical full names
                norm_name = re.sub(r'\bgtav\b|\bgta\s*v\b|\bgta\s*5\b', 'grand theft auto v', norm_name)
                norm_name = re.sub(r'\bgtaiv\b|\bgta\s*iv\b|\bgta\s*4\b', 'grand theft auto iv', norm_name)
                norm_name = re.sub(r'\brdr2\b|\bred\s*dead\s*2\b', 'red dead redemption 2', norm_name)
                norm_name = re.sub(r'\bnfs\b', 'need for speed', norm_name)
                norm_name = norm_name.replace("launcher", "").replace("app", "").replace("desktop", "").replace("connect", "").replace("games", "").strip()
                clean_name = "".join(filter(str.isalnum, norm_name)).lower()

            
            # If the name becomes empty after normalization (unlikely for real games), use full clean name
            if not clean_name:
                clean_name = "".join(filter(str.isalnum, g["name"])).lower()

            # Resolve canonical path key for install directory to eliminate duplicates across different scan methods
            # Scope by launcher vs game so a sideloaded game pointing to a launcher exe (e.g. Heronite -> steam.exe)
            # never collides with or overwrites the platform launcher entry itself.
            is_launcher_entry = (
                g.get("type") == "LAUNCHER"
                or g.get("genre") == "PLATFORM"
                or is_whitelisted
            )
            path_key = None
            raw_p = g.get("install_path") or (str(Path(g["exe_path"]).parent) if g.get("exe_path") else None)
            if raw_p and raw_p != "Shortcut":
                try:
                    resolved_p = str(Path(raw_p).resolve()).lower().rstrip("\\/")
                    # Ignore root drives and library containers
                    if not any(resolved_p.endswith(f":\\{d}".lower()) or resolved_p == f"{d}:".lower() for d in "cdefghijklmnopqrstuvwxyz"):
                        if Path(resolved_p).name.lower() not in self.library_root_names:
                            path_key = f"{'launcher' if is_launcher_entry else 'game'}:{resolved_p}"
                except Exception:
                    path_key = None

            # Check if this exact installation directory was already registered under a slightly different name
            target_key = f"{'launcher' if is_launcher_entry else 'game'}_{clean_name}"
            if path_key and path_key in path_to_name:
                target_key = path_to_name[path_key]

            if target_key not in unique_games:
                unique_games[target_key] = g
                if path_key:
                    path_to_name[path_key] = target_key
            else:
                # Prefer launcher-derived entries over Local duplicates
                existing = unique_games[target_key]
                
                # Merge missing metadata keys between duplicate entries (preserve paths, banners, icons)
                for key in ["exe_path", "install_path", "icon", "local_banner"]:
                    if not existing.get(key) and g.get(key):
                        existing[key] = g[key]
                    elif not g.get(key) and existing.get(key):
                        g[key] = existing[key]

                # Merge discovered features
                if g.get("features"):
                    existing_feats = set(existing.get("features") or [])
                    new_feats = set(g.get("features") or [])
                    existing["features"] = sorted(list(existing_feats | new_feats))

                platforms_to_prefer = (
                    "Steam", "Epic Games", "GOG Galaxy", 
                    "Battle.net", "Ubisoft Connect", "Riot Games",
                    "EA Desktop", "Origin", "Rockstar Games", "Xbox"
                )
                if g["platform"] in platforms_to_prefer and existing["platform"] == "Local":
                    unique_games[target_key] = g
                elif g["platform"] == "Steam" and existing["platform"] != "Steam":
                    unique_games[target_key] = g
                elif g.get("exe_path") and not existing.get("exe_path"):
                    unique_games[target_key] = g
                elif len(g["name"]) > len(existing["name"]) and not (existing.get("exe_path") and not g.get("exe_path")):
                    # Prefer standard full title (e.g. "Grand Theft Auto V Enhanced" over "GTAV Enhanced")
                    unique_games[target_key] = g
                elif g["platform"] == "Local" and existing["platform"] == "Local":
                    # Prefer the entry with a shorter name to drop verbose suffixes like [FitGirl Repack]
                    if len(g["name"]) < len(existing["name"]):
                        unique_games[target_key] = g
                if path_key:
                    path_to_name[path_key] = target_key
        
        self.games = list(unique_games.values())
        
        # Post-scan enrichment: Classify games using AI if possible
        if callable(progress_callback):
            progress_callback(95, "Enriching library with AI classification...")
        self.enrich_with_ai()

        # Filter out non-gaming software classified by AI
        self.games = [g for g in self.games if g.get("type") != "SOFTWARE"]

        # Final pass: Ensure strictly ONE launcher entry per platform
        launcher_platforms = ["Steam", "Epic Games", "EA Desktop", "Origin", "Ubisoft Connect", "Battle.net", "GOG Galaxy", "Rockstar Games", "Xbox", "Heronite", "Heroic", "Amazon Games", "Itch.io", "Humble Bundle"]
        seen_launchers = set()
        final_games = []
        
        # Sort games to prefer entries with "Launcher" or exact platform name
        sorted_games = sorted(self.games, key=lambda g: ("Launcher" not in (g.get("name") or "") and g.get("name") != g.get("platform"), len(g.get("name") or "")))
        for g in sorted_games:
            name_lower = g.get("name", "").lower().strip()
            is_launcher = (
                (g.get("type") == "LAUNCHER")
                or any(wl == name_lower for wl in self.launcher_whitelist)
                or (g.get("name") == g.get("platform"))
                or (g.get("id") or "").endswith("_launcher")
            )
            
            if is_launcher and (g.get("platform") in launcher_platforms or any(wl == name_lower for wl in self.launcher_whitelist)):
                matched_plat = next((p for p in launcher_platforms if p.lower() == name_lower or p.lower() == g.get("platform", "").lower()), g.get("platform"))
                if matched_plat not in seen_launchers:
                    seen_launchers.add(matched_plat)
                    # Standardize display name to platform name
                    g["name"] = matched_plat
                    g["platform"] = matched_plat
                    g["type"] = "LAUNCHER"
                    g["genre"] = "PLATFORM"
                    g["features"] = []
                    if not g.get("tags"):
                        g["tags"] = ["SYSTEM"]
                    final_games.append(g)
            else:
                final_games.append(g)
        self.games = final_games
        # Enrich game features from PCGamingWiki (web-sourced, authoritative)
        if callable(progress_callback):
            progress_callback(96, "Fetching hardware features from PCGamingWiki...")
        self._enrich_with_pcgw()
        
        # Post-scan banner search and icon extraction for local / non-steam games
        if callable(progress_callback):
            progress_callback(97, "Searching artwork and extracting icons...")
            
        # Discover local artwork files and Steam App IDs in game folders
        self._scan_local_assets()

        # 1. Concurrent Steam banner searches
        banner_targets = []
        for g in self.games:
            is_launcher = g.get("type") == "LAUNCHER"
            has_valid_banner = False
            if g.get("local_banner") or (g.get("platform") == "Steam" and not is_launcher):
                has_valid_banner = True
            if not has_valid_banner and not is_launcher:
                banner_targets.append(g)

        if banner_targets:
            import concurrent.futures
            # Limit workers to 8 and cap total wait to 15s so slow/rate-limited network never stalls the scan
            executor = concurrent.futures.ThreadPoolExecutor(max_workers=8)
            try:
                future_to_game = {
                    executor.submit(self._search_steam_banner, g["name"]): g
                    for g in banner_targets
                }
                done, not_done = concurrent.futures.wait(future_to_game.keys(), timeout=15.0)
                for future in done:
                    g = future_to_game[future]
                    try:
                        banner_url = future.result()
                        if banner_url:
                            g["local_banner"] = banner_url
                    except Exception as e:
                        logger.error(f"Failed concurrent banner search for {g['name']}: {e}")
                if not_done:
                    logger.info("Steam banner search reached 15s cap (%d remaining skipped)", len(not_done))
            finally:
                executor.shutdown(wait=False, cancel_futures=True)

        # 2. Batch local icon extraction
        icons_to_extract = []
        for g in self.games:
            has_valid_icon = False
            if g.get("icon"):
                try:
                    if g["icon"].startswith("http"):
                        has_valid_icon = True
                    else:
                        icon_path = Path(g["icon"])
                        if icon_path.exists() and icon_path.suffix.lower() in [".png", ".jpg", ".jpeg", ".ico", ".svg"]:
                            has_valid_icon = True
                except Exception:
                    pass
            if not has_valid_icon and g.get("exe_path"):
                icons_to_extract.append(g)

        if icons_to_extract:
            self._extract_exe_icons_batch(icons_to_extract)

        self.save_games_to_cache(self.games)
        if callable(progress_callback):
            progress_callback(100, f"Found {len(self.games)} games")
        return self.games

    def _search_steam_banner(self, name: str) -> Optional[str]:
        """Search Steam Store API for a game's banner/header URL by its name with intelligent validation."""
        import requests
        import re
        
        try:
            # 1. Instant check against canonical top-tier games to guarantee 100% accurate pictures
            canonical_appids = {
                "cyberpunk 2077": "1091500",
                "black myth wukong": "2358720",
                "elden ring": "1245620",
                "baldurs gate 3": "1086940",
                "grand theft auto v": "271590",
                "gta 5": "271590",
                "gta v": "271590",
                "red dead redemption 2": "1174180",
                "rdr 2": "1174180",
                "the witcher 3": "292030",
                "witcher 3": "292030",
                "god of war": "1593500",
                "god of war ragnarok": "2322010",
                "resident evil 4": "2050650",
                "resident evil requiem": "3764200",
                "resident evil 9": "3764200",
                "re 9": "3764200",
                "re9": "3764200",
                "biohazard requiem": "3764200",
                "silent hill 2": "2124490",
                "ghost of tsushima": "2215430",
                "marvels spider man": "1817070",
                "spiderman": "1817070",
                "helldivers 2": "553850",
                "space marine 2": "2183900",
                "forza horizon 5": "1551360",
                "starfield": "1716740",
                "hogwarts legacy": "990080",
                "monster hunter wilds": "2246340",
                "monster hunter world": "582010",
                "final fantasy xvi": "2515020",
                "final fantasy vii remake": "1462040",
                "diablo iv": "2344520",
                "the last of us": "1888930",
                "stalker 2": "1643320",
                "doom eternal": "782330",
                "doom": "379720",
                "counter strike 2": "730",
                "rainbow six siege": "359550",
                "apex legends": "1172470",
                "destiny 2": "1085660",
                "warframe": "230410",
                "palworld": "1623730",
                "hades ii": "1145350",
                "hades": "1145360",
                "hollow knight": "367520",
                "balatro": "2379780",
                "satisfactory": "526870",
                "rust": "252490",
                "civilization vii": "2866320",
                "civilization vi": "289070",
            }

            norm_simple = re.sub(r'[^a-z0-9\s]', ' ', name.lower())
            norm_simple = re.sub(r'\s+', ' ', norm_simple).strip()

            for key, aid in canonical_appids.items():
                if key == norm_simple or norm_simple.startswith(key) or key in norm_simple:
                    if str(aid) == "3764200":
                        return "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3764200/ce5437442768e38eb575f205ab9397d0264017b0/header.jpg?t=1779840172"
                    return f"https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/{aid}/header.jpg"

            # Clean name for search (remove common suffixes and tags)
            clean_name = name
            clean_name = re.sub(r'\[.*?\]', '', clean_name)
            clean_name = re.sub(r' (DC|Director\'s Cut|Director|Enhanced|Remastered|Edition|GOTY|Complete|Collection|Digital|Version|Repack|Build|NoDVD).*', '', clean_name, flags=re.IGNORECASE)
            clean_name = re.sub(r'[™®©]', '', clean_name)
            clean_name = re.sub(r'\(.*\)', '', clean_name).strip()

            target_tokens = set([t for t in re.sub(r'[^a-z0-9\s]', ' ', clean_name.lower()).split() if len(t) > 1 and t not in ['the', 'a', 'an', 'and', 'of', 'for', 'in']])
            
            headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"}
            
            appid = None
            for query in [clean_name, name]:
                if not query:
                    continue
                search_url = f"https://store.steampowered.com/api/storesearch/?term={requests.utils.quote(query)}&l=english&cc=US"
                resp = requests.get(search_url, headers=headers, timeout=3)
                if resp.status_code == 200:
                    data = resp.json()
                    items = data.get("items", [])
                    if items:
                        # Filter out DLCs, soundtracks, and bonus items that pollute search results
                        best_item = None
                        best_score = -1

                        for item in items[:8]:
                            item_name = item.get("name", "")
                            item_lower = item_name.lower()
                            
                            # Reject obvious add-on media unless user specifically searched for it
                            if any(bad in item_lower for bad in ["soundtrack", " ost", "season pass", "artbook", "trailer", "bonus content", "dlc"]):
                                if not any(bad in name.lower() for bad in ["soundtrack", "ost", "season pass", "artbook", "dlc"]):
                                    continue

                            item_tokens = set([t for t in re.sub(r'[^a-z0-9\s]', ' ', item_lower).split() if len(t) > 1])
                            
                            # Calculate token overlap
                            overlap = len(target_tokens.intersection(item_tokens))
                            score = overlap * 10
                            
                            if item_lower == clean_name.lower():
                                score += 50
                            elif item_lower.startswith(clean_name.lower()):
                                score += 30
                            
                            if score > best_score:
                                best_score = score
                                best_item = item

                        if best_item and (best_score >= 10 or len(items) == 1):
                            appid = best_item["id"]
                            break
            
            if appid:
                if str(appid) == "3764200":
                    return "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3764200/ce5437442768e38eb575f205ab9397d0264017b0/header.jpg?t=1779840172"
                header_url = f"https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/{appid}/header.jpg"
                try:
                    head_res = requests.head(header_url, headers=headers, timeout=3, allow_redirects=True)
                    if head_res.status_code == 200:
                        return header_url
                except Exception:
                    pass
                # Modern hashed / newly published Steam games fallback via appdetails
                try:
                    app_res = requests.get(f"https://store.steampowered.com/api/appdetails?appids={appid}", headers=headers, timeout=4)
                    if app_res.status_code == 200:
                        app_data = app_res.json().get(str(appid), {}).get("data", {})
                        if app_data.get("header_image"):
                            return app_data["header_image"]
                except Exception:
                    pass
                return header_url
        except Exception as e:
            logger.error(f"Failed to search Steam banner for {name}: {e}")
            
        return None

    def _extract_exe_icon(self, exe_path: str, game_id: str) -> Optional[str]:
        """Extract the icon from an executable and save it as a PNG file."""
        if not exe_path or not os.path.exists(exe_path):
            return None
            
        try:
            icons_dir = Path(__file__).parent.parent / "data" / "icons"
            icons_dir.mkdir(parents=True, exist_ok=True)
            
            safe_id = "".join(c for c in game_id if c.isalnum() or c in ("_", "-")).rstrip()
            if not safe_id:
                safe_id = "unknown"
            
            icon_file = icons_dir / f"{safe_id}.png"
            
            # Overwrite legacy low-resolution icons (typically < 10KB)
            if icon_file.exists() and icon_file.stat().st_size > 10240:
                return str(icon_file)
                
            exe_posix = Path(exe_path).as_posix()
            icon_posix = Path(icon_file).as_posix()
            
            ps_cmd = f'''
            Add-Type -AssemblyName System.Drawing
            $Win32Code = @"
            using System;
            using System.Runtime.InteropServices;
            public class Win32Icon {{
                [DllImport("user32.dll", CharSet = CharSet.Unicode)]
                public static extern uint PrivateExtractIcons(
                    string lpszFile,
                    int nIconIndex,
                    int cxIcon,
                    int cyIcon,
                    IntPtr[] phicon,
                    int[] piconid,
                    uint nIcons,
                    uint flags
                );
                [DllImport("user32.dll")]
                public static extern int DestroyIcon(IntPtr hIcon);
            }}
"@
            if (-not ("Win32Icon" -as [type])) {{
                Add-Type -TypeDefinition $Win32Code
            }}
            try {{
                $phicon = New-Object IntPtr[] 1
                $piconid = New-Object int[] 1
                $extracted = [Win32Icon]::PrivateExtractIcons("{exe_posix}", 0, 256, 256, $phicon, $piconid, 1, 0)
                if ($extracted -ne 0 -and $phicon[0] -ne [IntPtr]::Zero) {{
                    $icon = [System.Drawing.Icon]::FromHandle($phicon[0])
                    $bitmap = $icon.ToBitmap()
                    $bitmap.Save("{icon_posix}", [System.Drawing.Imaging.ImageFormat]::Png)
                    $bitmap.Dispose()
                    $icon.Dispose()
                    [Win32Icon]::DestroyIcon($phicon[0]) | Out-Null
                    Write-Output "SUCCESS"
                }} else {{
                    # Fallback to standard ExtractAssociatedIcon
                    $icon = [System.Drawing.Icon]::ExtractAssociatedIcon("{exe_posix}")
                    $bitmap = $icon.ToBitmap()
                    $bitmap.Save("{icon_posix}", [System.Drawing.Imaging.ImageFormat]::Png)
                    $bitmap.Dispose()
                    $icon.Dispose()
                    Write-Output "SUCCESS"
                }}
            }} catch {{
                Write-Output "ERROR: $_"
            }}
            '''
            
            res = _run_hidden_powershell(ps_cmd, timeout=10.0)
            
            if res.returncode == 0 and "SUCCESS" in res.stdout:
                return str(icon_file)
        except Exception as e:
            logger.error(f"Failed to extract icon for {exe_path}: {e}")
            
        return None

    def _extract_exe_icons_batch(self, games_to_extract) -> None:
        """Extract icons for multiple games in a single PowerShell process to avoid startup overhead."""
        if not games_to_extract:
            return

        try:
            icons_dir = Path(__file__).parent.parent / "data" / "icons"
            icons_dir.mkdir(parents=True, exist_ok=True)

            extractions = []
            for g in games_to_extract:
                exe_path = g.get("exe_path")
                game_id = g.get("id")
                if not exe_path or not os.path.exists(exe_path):
                    continue
                    
                safe_id = "".join(c for c in game_id if c.isalnum() or c in ("_", "-")).rstrip()
                if not safe_id:
                    safe_id = "unknown"
                    
                icon_file = icons_dir / f"{safe_id}.png"
                # Overwrite legacy low-resolution icons (typically < 10KB)
                if icon_file.exists() and icon_file.stat().st_size > 10240:
                    g["icon"] = str(icon_file)
                    continue
                    
                extractions.append({
                    "game": g,
                    "exe_posix": Path(exe_path).as_posix(),
                    "icon_posix": Path(icon_file).as_posix(),
                    "icon_file_str": str(icon_file)
                })

            if not extractions:
                return

            logger.info(f"Extracting {len(extractions)} icons in a single PowerShell batch...")

            inputs = []
            for ext in extractions:
                inputs.append(f'$inputs += ,@("{ext["exe_posix"]}", "{ext["icon_posix"]}")')
                
            inputs_str = "\n".join(inputs)
            
            ps_cmd = f'''
            Add-Type -AssemblyName System.Drawing
            $Win32Code = @"
            using System;
            using System.Runtime.InteropServices;
            public class Win32Icon {{
                [DllImport("user32.dll", CharSet = CharSet.Unicode)]
                public static extern uint PrivateExtractIcons(
                    string lpszFile,
                    int nIconIndex,
                    int cxIcon,
                    int cyIcon,
                    IntPtr[] phicon,
                    int[] piconid,
                    uint nIcons,
                    uint flags
                );
                [DllImport("user32.dll")]
                public static extern int DestroyIcon(IntPtr hIcon);
            }}
"@
            if (-not ("Win32Icon" -as [type])) {{
                Add-Type -TypeDefinition $Win32Code
            }}
            $inputs = @()
            {inputs_str}
            foreach ($item in $inputs) {{
                $exe = $item[0]
                $icon_file = $item[1]
                try {{
                    if (Test-Path $exe) {{
                        $phicon = New-Object IntPtr[] 1
                        $piconid = New-Object int[] 1
                        $extracted = [Win32Icon]::PrivateExtractIcons($exe, 0, 256, 256, $phicon, $piconid, 1, 0)
                        if ($extracted -ne 0 -and $phicon[0] -ne [IntPtr]::Zero) {{
                            $icon = [System.Drawing.Icon]::FromHandle($phicon[0])
                            $bitmap = $icon.ToBitmap()
                            $bitmap.Save($icon_file, [System.Drawing.Imaging.ImageFormat]::Png)
                            $bitmap.Dispose()
                            $icon.Dispose()
                            [Win32Icon]::DestroyIcon($phicon[0]) | Out-Null
                            Write-Output "SUCCESS|$icon_file"
                        }} else {{
                            # Fallback
                            $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($exe)
                            $bitmap = $icon.ToBitmap()
                            $bitmap.Save($icon_file, [System.Drawing.Imaging.ImageFormat]::Png)
                            $bitmap.Dispose()
                            $icon.Dispose()
                            Write-Output "SUCCESS|$icon_file"
                        }}
                    }}
                }} catch {{
                    Write-Output "ERROR|$icon_file|$_"
                }}
            }}
            '''
            
            res = _run_hidden_powershell(ps_cmd, timeout=30.0)
            
            successful_paths = set()
            if res.returncode == 0:
                for line in res.stdout.strip().split("\n"):
                    if line.startswith("SUCCESS|"):
                        parts = line.split("|", 1)
                        if len(parts) > 1:
                            successful_paths.add(parts[1].strip().lower())
                            
            for ext in extractions:
                if ext["icon_posix"].lower() in successful_paths:
                    ext["game"]["icon"] = ext["icon_file_str"]
                elif Path(ext["icon_file_str"]).exists():
                    ext["game"]["icon"] = ext["icon_file_str"]
        except Exception as e:
            logger.error(f"Batch icon extraction failed: {e}", exc_info=True)

    def _scan_local_assets(self):
        """Search local game installation folders for artwork, icons, and steam_appid.txt metadata."""
        import re
        banner_cands = [
            "header.jpg", "header.png", "banner.jpg", "banner.png",
            "background.jpg", "background.png", "cover.jpg", "cover.png",
            "poster.jpg", "poster.png", "logo.png"
        ]
        for game in self.games:
            raw_path = game.get("install_path") or (str(Path(game["exe_path"]).parent) if game.get("exe_path") else None)
            if not raw_path:
                continue
            try:
                p = Path(raw_path)
                if not p.exists() or not p.is_dir():
                    continue

                # 1. Search for Steam App ID in steam_appid.txt or steam_settings/steam_appid.txt
                if not game.get("steam_app_id"):
                    appid_candidates = [
                        p / "steam_appid.txt",
                        p / "steam_settings" / "steam_appid.txt",
                        p.parent / "steam_appid.txt",
                        p.parent / "steam_settings" / "steam_appid.txt",
                    ]
                    for appid_file in appid_candidates:
                        if appid_file.is_file():
                            try:
                                content = appid_file.read_text(encoding="utf-8", errors="ignore").strip()
                                match = re.search(r"^\d+", content)
                                if match:
                                    game["steam_app_id"] = match.group(0)
                                    break
                            except Exception:
                                pass

                # 2. Search for direct local banner in the root installation folder
                if not game.get("local_banner"):
                    for cand in banner_cands:
                        cp = p / cand
                        if cp.is_file():
                            game["local_banner"] = str(cp)
                            break

                # 3. Fallback: Search immediate subdirectories for cover art (e.g. soundtrack, art folders)
                if not game.get("local_banner"):
                    try:
                        for sub in p.iterdir():
                            if sub.is_dir():
                                for cand in banner_cands:
                                    sub_cp = sub / cand
                                    if sub_cp.is_file():
                                        game["local_banner"] = str(sub_cp)
                                        break
                                if game.get("local_banner"):
                                    break
                    except Exception:
                        pass
            except Exception:
                pass

    def enrich_with_ai(self):
        """Use GameBrain to classify and tag discovered games."""
        import threading
        try:
            try:
                from ai_brain.decision_maker import GameBrain
            except ImportError:
                from Gaming.backend.ai_brain.decision_maker import GameBrain
            # We initialize a temporary brain for classification
            brain = GameBrain(config=self.config)
            
            # Load cache to avoid redundant AI queries
            cached_games = self.load_cached_games()
            cache_lookup = {}
            for cg in cached_games:
                if cg.get("name") and cg.get("type"):
                    name_lower = cg["name"].strip().lower()
                    cg_type = cg.get("type")
                    
                    # Bypass cached LAUNCHER classification if the name is not in the launcher whitelist (re-classify false-positives)
                    if cg_type == "LAUNCHER" and not any(wl == name_lower for wl in self.launcher_whitelist):
                        continue
                        
                    # Re-classify games that contain old graphics hardware features or have too many tags to align with the new tag policy
                    cg_tags = cg.get("tags", [])
                    forbidden_tags = {
                        "DLSS", "FRAME_GEN", "FRAME GEN", "REFLEX", "RAY_TRACING", "RAY TRACING",
                        "PATH_TRACING", "PATH TRACING", "PHYSX", "ANSEL", "HDR"
                    }
                    if len(cg_tags) > 3 or any(t.upper() in forbidden_tags for t in cg_tags) or (cg_type == "GAME" and not cg_tags):
                        continue
                        
                    cache_lookup[name_lower] = {
                        "type": cg_type,
                        "genre": cg.get("genre"),
                        "tags": cg_tags
                    }

            # Filter games that need classification
            uncategorized_games = []
            for game in self.games:
                name_lower = game["name"].strip().lower()
                is_whitelisted_launcher = (
                    any(wl == name_lower for wl in self.launcher_whitelist)
                    or name_lower in ["heronite", "heroic"]
                    or game.get("id") == "heronite_launcher"
                    or game.get("type") == "LAUNCHER"
                    or game.get("genre") == "PLATFORM"
                )
                if is_whitelisted_launcher:
                    game["type"] = "LAUNCHER"
                    game["genre"] = "PLATFORM"
                    game["features"] = []
                    game["tags"] = ["SYSTEM"]
                    continue

                if name_lower in cache_lookup:
                    game["type"] = cache_lookup[name_lower]["type"]
                    game["genre"] = cache_lookup[name_lower]["genre"]
                    game["tags"] = cache_lookup[name_lower]["tags"]
                else:
                    uncategorized_games.append(game)
            
            if uncategorized_games:
                logger.info(f"Enriching {len(uncategorized_games)} new games with AI classification...")
                import concurrent.futures
                
                # Classify uncategorized games in parallel (up to 8 threads)
                with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
                    future_to_game = {
                        executor.submit(brain.classify_game_title, game["name"]): game
                        for game in uncategorized_games
                    }
                    for future in concurrent.futures.as_completed(future_to_game):
                        game = future_to_game[future]
                        try:
                            classification = future.result()
                            if classification:
                                game["type"] = classification.get("type", "GAME")
                                game["genre"] = classification.get("genre", "CLASSIC")
                                game["tags"] = classification.get("tags", [])
                            else:
                                raise ValueError("Invalid classification result")
                        except Exception as e:
                            logger.error(f"Failed to classify {game['name']}: {e}")
                            # Fallback on classification error
                            game["type"] = "GAME"
                            game["genre"] = "CLASSIC"
                            game["tags"] = []
                
        except Exception as e:
            logger.error(f"AI enrichment failed: {e}. Using smart local fallback.")
            # Smart local fallback if AI fails
            import re
            launchers = ["launcher", "steam", "epic", "ea", "origin", "ubisoft", "connect", "battle.net", "riot", "rockstar", "xbox"]
            software_keywords = [
                "visual studio", "mysql", "workbench", "chrome", "firefox", "word", 
                "excel", "photoshop", "zoom", "slack", "teams", "discord", "spotify", 
                "vscode", "devenv", "docker", "postman", "git", "nodejs", "python",
                "intellij", "android studio", "acrobat", "office", "powerpoint", "outlook"
            ]
            software_pattern = r"\b(" + "|".join(re.escape(s) for s in software_keywords) + r")\b"
            launcher_pattern = r"\b(" + "|".join(re.escape(l) for l in launchers) + r")\b"
            
            for game in self.games:
                name_lower = game["name"].lower()
                if "type" not in game or game["type"] == "GAME":
                    if re.search(software_pattern, name_lower):
                        game["type"] = "SOFTWARE"
                        game["genre"] = "PRODUCTIVITY"
                        game["tags"] = []
                    elif name_lower in self.launcher_whitelist or name_lower in ["ea desktop", "epic games launcher", "epic games", "battle.net launcher", "ubisoft connect launcher", "rockstar games launcher"]:
                        game["type"] = "LAUNCHER"
                        game["genre"] = "PLATFORM"
                        game["tags"] = ["SYSTEM"]
                    else:
                        game["type"] = "GAME"
                        game["genre"] = "CLASSIC"
                        game["tags"] = []
                if "genre" not in game:
                    game["genre"] = "CLASSIC"

    def _enrich_with_pcgw(self):
        """Merge PCGamingWiki-sourced hardware features into each game's feature list.

        Queries PCGW for confirmed support of DLSS, Frame Gen, Ray Tracing,
        Path Tracing, NVIDIA Reflex, and HDR. Results are cached for 30 days
        so subsequent scans are instant. Runs in a ThreadPoolExecutor capped
        at 4 workers to respect PCGW's rate limits.
        """
        try:
            from system.pcgw_integration import fetch_pcgw_features
        except ImportError:
            try:
                from pcgw_integration import fetch_pcgw_features
            except ImportError:
                logger.warning("pcgw_integration module not found, skipping PCGW enrichment.")
                return

        import concurrent.futures

        # Only enrich actual games, not launchers or software
        game_targets = [
            g for g in self.games
            if g.get("type", "GAME") == "GAME"
            and g.get("genre") != "PLATFORM"
            and g.get("name", "").lower() not in self.launcher_whitelist
            and not (g.get("id") or "").endswith("_launcher")
        ]

        if not game_targets:
            return

        logger.info("Enriching %d games with PCGamingWiki hardware features...", len(game_targets))

        def _fetch_and_merge(game: dict):
            try:
                pcgw_features = fetch_pcgw_features(game["name"])
                if pcgw_features:
                    # Merge with locally-detected features (union, deduplicated)
                    existing = set(game.get("features") or [])
                    merged = sorted(existing | set(pcgw_features))
                    game["features"] = merged
            except Exception as e:
                logger.debug("PCGW enrichment failed for '%s': %s", game.get("name"), e)

        # Use 4 workers max — PCGW has a 0.5 req/s rate limit enforced in the module.
        # Cap total wait to 15s so uncached large libraries don't stall the scan UI.
        executor = concurrent.futures.ThreadPoolExecutor(max_workers=4)
        try:
            futures = [executor.submit(_fetch_and_merge, g) for g in game_targets]
            done, not_done = concurrent.futures.wait(futures, timeout=15.0)
            if not_done:
                logger.info("PCGamingWiki enrichment reached 15s cap (%d remaining skipped).", len(not_done))
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

        logger.info("PCGamingWiki enrichment complete.")

    def _scan_custom_paths(self):
        """Scan custom directories specified by the user in settings."""
        custom_dirs = self.config.get("scanner", {}).get("custom_scan_dirs", [])
        if not custom_dirs:
            return

        for dir_str in custom_dirs:
            if not dir_str:
                continue
            root_path = Path(dir_str)
            if not root_path.exists() or not root_path.is_dir():
                continue

            try:
                is_library_container = (
                    root_path.name.lower() in self.library_root_names
                    or any(sub.is_dir() and not sub.name.startswith(("$", ".")) for sub in root_path.iterdir() if sub.name.lower() not in self.generic_subfolders)
                )
                
                # Check if root_path itself is a single game
                has_direct_exe = any(
                    e.is_file() and e.name.lower().endswith(".exe") 
                    for e in os.scandir(root_path)
                )
                has_direct_game_sub = any(
                    (root_path / s).is_dir() for s in ["bin", "binaries", "r6"]
                )

                if (has_direct_exe or has_direct_game_sub) and root_path.name.lower() not in self.library_root_names:
                    # Single game directory
                    direct_exes = self._collect_game_executables(root_path, max_depth=5)
                    if direct_exes:
                        game_root = self._resolve_game_root(root_path)
                        best_exe = self._select_best_exe(direct_exes, game_root.name)
                        title = self._get_exe_product_name(best_exe) or game_root.name
                        self.games.append({
                            "name": title,
                            "platform": "Local",
                            "id": f"custom_{game_root.name}",
                            "install_path": str(game_root),
                            "exe_path": best_exe,
                            "source": "custom_path"
                        })
                else:
                    # Library container containing subdirectories
                    for game_dir in root_path.iterdir():
                        if game_dir.is_dir():
                            if game_dir.name.startswith(("$", ".")) or game_dir.name.lower() in self.crack_groups or any(junk in game_dir.name.lower() for junk in self.junk_keywords):
                                continue
                            sub_exes = self._collect_game_executables(game_dir, max_depth=5)
                            if sub_exes:
                                game_root = self._resolve_game_root(game_dir)
                                best_exe = self._select_best_exe(sub_exes, game_root.name)
                                title = self._get_exe_product_name(best_exe) or game_root.name
                                self.games.append({
                                    "name": title,
                                    "platform": "Local",
                                    "id": f"custom_{game_root.name}",
                                    "install_path": str(game_root),
                                    "exe_path": best_exe,
                                    "source": "custom_path"
                                })
            except Exception as e:
                logger.error(f"Error scanning custom path {dir_str}: {e}")

    def _scan_emulation(self):
        """Scans configured ROM directories for emulated games and pairs with emulators."""
        try:
            from system.rom_scanner import ROMScanner
            scanner = ROMScanner()
            roms = scanner.scan_all_roms()
            for r in roms:
                self.games.append(r)
            if roms:
                logger.info("[GameScanner] Scanned %d emulated games across ROM directories", len(roms))
        except Exception as e:
            logger.debug("[GameScanner] Emulation scan note: %s", e)

    def _scan_drives(self):
        """Scan all local fixed drives for 'Games' or 'SteamLibrary' folders."""
        import psutil
        try:
            drives = [p.mountpoint for p in psutil.disk_partitions() if 'fixed' in p.opts or 'cdrom' not in p.opts]
        except Exception:
            drives = [f"{d}:\\" for d in "CDEFG" if os.path.exists(f"{d}:\\")]
        common_dirs = ["Games", "SteamLibrary", "Epic Games", "Ubisoft Game Launcher"]
        
        for drive in drives:
            for d in common_dirs:
                try:
                    path = Path(drive) / d
                    if not (path.exists() and path.is_dir()):
                        continue
                    for sub in path.iterdir():
                        try:
                            if not sub.is_dir():
                                continue
                            if sub.name.startswith(("$", ".")) or sub.name.lower() in self.crack_groups or any(junk in sub.name.lower() for junk in self.junk_keywords):
                                continue
                            # If sub is "steamapps", drill down into "steamapps/common" to find actual games
                            if sub.name.lower() == "steamapps":
                                common_sub = sub / "common"
                                if common_sub.exists() and common_sub.is_dir():
                                    for steam_game_dir in common_sub.iterdir():
                                        try:
                                            if steam_game_dir.is_dir() and not steam_game_dir.name.startswith(("$", ".")) and steam_game_dir.name.lower() not in self.library_root_names and not any(junk in steam_game_dir.name.lower() for junk in self.junk_keywords):
                                                exes = self._collect_game_executables(steam_game_dir, max_depth=5)
                                                if exes:
                                                    game_root = self._resolve_game_root(steam_game_dir)
                                                    if game_root.name.lower() in self.library_root_names:
                                                        continue
                                                    best_exe = self._select_best_exe(exes, game_root.name)
                                                    title = self._get_exe_product_name(best_exe) or game_root.name
                                                    self.games.append({
                                                        "name": title,
                                                        "platform": "Steam",
                                                        "id": f"{drive}_{game_root.name}",
                                                        "install_path": str(game_root),
                                                        "exe_path": best_exe,
                                                        "source": "drive_scan"
                                                    })
                                        except (PermissionError, OSError):
                                            continue
                                continue
                            if sub.name.lower() in self.library_root_names:
                                continue

                            exes = self._collect_game_executables(sub, max_depth=5)
                            if exes:
                                game_root = self._resolve_game_root(sub)
                                if game_root.name.lower() in self.library_root_names:
                                    continue
                                best_exe = self._select_best_exe(exes, game_root.name)
                                title = self._get_exe_product_name(best_exe) or game_root.name
                                self.games.append({
                                    "name": title,
                                    "platform": "Local",
                                    "id": f"{drive}_{game_root.name}",
                                    "install_path": str(game_root),
                                    "exe_path": best_exe,
                                    "source": "drive_scan"
                                })
                        except (PermissionError, OSError):
                            continue
                except (PermissionError, OSError):
                    continue

    def _scan_steam(self):
        """Scan for Steam launcher and installed Steam games across all drives, registries, and shortcuts."""
        try:
            import string
            steam_path = None
            steam_exe = None

            # Helper to check if an exe candidate is a valid steam executable
            def _valid_steam_exe(cand) -> bool:
                if not cand:
                    return False
                try:
                    p = Path(cand)
                    return p.is_file() and p.name.lower() in ("steam.exe", "steam")
                except Exception:
                    return False

            # Helper to check if a directory contains steam.exe
            def _check_steam_dir(cand_dir) -> Optional[str]:
                if not cand_dir:
                    return None
                try:
                    d = Path(cand_dir)
                    if d.is_dir():
                        exe_cand = d / "steam.exe"
                        if exe_cand.is_file():
                            return str(exe_cand)
                        bin_cand = d / "steam.sh"
                        if bin_cand.is_file():
                            return str(bin_cand)
                except Exception:
                    pass
                return None

            # 1. Try Windows Registry (HKCR URL protocol, HKCU, HKLM 64/32-bit, and Uninstall entries)
            if sys.platform == "win32":
                # 1a. HKCR protocol handler - virtually ALWAYS registered regardless of drive or user
                try:
                    for subkey in [r"steam\shell\open\command", r"Steam\shell\open\command"]:
                        try:
                            with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, subkey, 0, winreg.KEY_READ) as k:
                                raw_cmd, _ = winreg.QueryValueEx(k, "")
                                if raw_cmd:
                                    import re
                                    m = re.search(r'"?([^"]+steam\.exe)"?', str(raw_cmd), re.IGNORECASE)
                                    parsed_cand = m.group(1) if m else str(raw_cmd).split()[0].strip('"')
                                    if _valid_steam_exe(parsed_cand):
                                        steam_exe = parsed_cand
                                        steam_path = str(Path(parsed_cand).parent)
                                        break
                        except Exception:
                            continue
                except Exception:
                    pass

                # 1b. Registry Valve\Steam and Uninstall entries across HKCU and HKLM
                if not steam_exe:
                    reg_checks = [
                        (winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath", 0),
                        (winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamExe", 0),
                        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath", winreg.KEY_WOW64_64KEY if hasattr(winreg, "KEY_WOW64_64KEY") else 0),
                        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath", winreg.KEY_WOW64_32KEY if hasattr(winreg, "KEY_WOW64_32KEY") else 0),
                        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath", 0),
                        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath", 0),
                        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Steam", "InstallLocation", winreg.KEY_WOW64_32KEY if hasattr(winreg, "KEY_WOW64_32KEY") else 0),
                        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Steam", "InstallLocation", 0),
                        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Steam", "InstallLocation", 0),
                    ]
                    for root, key_path, val_name, flags in reg_checks:
                        try:
                            access = winreg.KEY_QUERY_VALUE | (flags or 0)
                            with winreg.OpenKey(root, key_path, 0, access) as key:
                                val, _ = winreg.QueryValueEx(key, val_name)
                                if val:
                                    p_str = str(val).replace("/", os.sep)
                                    if _valid_steam_exe(p_str):
                                        steam_exe = p_str
                                        steam_path = str(Path(p_str).parent)
                                        break
                                    elif os.path.exists(p_str):
                                        c_exe = _check_steam_dir(p_str)
                                        if c_exe:
                                            steam_exe = c_exe
                                            steam_path = p_str
                                            break
                        except Exception:
                            continue

                # 1c. Windows Start Menu and Desktop shortcuts (.lnk target extraction)
                if not steam_exe:
                    shortcut_dirs = [
                        os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs"),
                        os.path.expandvars(r"%AppData%\Microsoft\Windows\Start Menu\Programs"),
                        os.path.expandvars(r"%Public%\Desktop"),
                        os.path.expandvars(r"%UserProfile%\Desktop"),
                    ]
                    for sdir in shortcut_dirs:
                        if not os.path.exists(sdir):
                            continue
                        for root, _, files in os.walk(sdir):
                            for fname in files:
                                if fname.lower().endswith(".lnk") and "steam" in fname.lower():
                                    lnk_path = os.path.join(root, fname)
                                    try:
                                        with open(lnk_path, "rb") as lf:
                                            raw_bytes = lf.read()
                                        import re
                                        for pattern in [rb'[A-Za-z]:\\[^:\*\?"<>\|\x00-\x1f]+\.exe', rb'(?:[A-Za-z]\x00:\x00\\(?:[^\x00\*\?"<>\|:]\x00)+\.exe)']:
                                            for match in re.finditer(pattern, raw_bytes, re.IGNORECASE):
                                                m_bytes = match.group(0)
                                                target = m_bytes.decode('utf-16le', errors='ignore') if b'\x00' in m_bytes else m_bytes.decode('latin1', errors='ignore')
                                                if _valid_steam_exe(target):
                                                    steam_exe = target
                                                    steam_path = str(Path(target).parent)
                                                    break
                                            if steam_exe:
                                                break
                                    except Exception:
                                        pass
                                if steam_exe:
                                    break
                            if steam_exe:
                                break
                        if steam_exe:
                            break

            # 2. Check running processes via psutil for live Steam instances
            if not steam_exe:
                try:
                    import psutil
                    for proc in psutil.process_iter(['name', 'exe']):
                        try:
                            p_name = (proc.info.get('name') or '').lower()
                            if p_name in ['steam.exe', 'steam']:
                                proc_exe = proc.info.get('exe')
                                if _valid_steam_exe(proc_exe):
                                    steam_exe = proc_exe
                                    steam_path = str(Path(proc_exe).parent)
                                    break
                        except (psutil.NoSuchProcess, psutil.AccessDenied):
                            continue
                except Exception:
                    pass

            # 3. Environment variables & PATH
            if not steam_exe:
                for env_var in ["STEAM_PATH", "STEAMDIR", "STEAM_DIR", "STEAMPATH"]:
                    val = os.getenv(env_var)
                    if val and os.path.exists(val):
                        c_exe = _check_steam_dir(val) or (_valid_steam_exe(val) and val)
                        if c_exe:
                            steam_exe = c_exe
                            steam_path = str(Path(c_exe).parent)
                            break
                if not steam_exe:
                    import shutil
                    which_steam = shutil.which("steam") or shutil.which("steam.exe")
                    if which_steam and _valid_steam_exe(which_steam):
                        steam_exe = which_steam
                        steam_path = str(Path(which_steam).parent)

            # 4. Comprehensive drive scan across all mounted & available drives
            if not steam_path or not steam_exe:
                discovered_drives = set()
                try:
                    import psutil
                    for p in psutil.disk_partitions(all=True):
                        if p.mountpoint:
                            discovered_drives.add(p.mountpoint)
                except Exception:
                    pass

                if sys.platform == "win32":
                    for d in string.ascii_uppercase:
                        drive_str = f"{d}:\\"
                        if os.path.exists(drive_str):
                            discovered_drives.add(drive_str)

                common_subdirs = [
                    "Steam",
                    "SteamLibrary",
                    "Program Files (x86)\\Steam",
                    "Program Files\\Steam",
                    "Games\\Steam",
                    "Games\\SteamLibrary",
                    "Gaming\\Steam",
                    "Valve\\Steam",
                    "Apps\\Steam",
                    "Software\\Steam",
                    "",
                ]

                for drive in sorted(list(discovered_drives)):
                    drive_p = Path(drive)
                    for sub in common_subdirs:
                        cand_dir = drive_p / sub if sub else drive_p
                        cand_exe = cand_dir / "steam.exe"
                        if _valid_steam_exe(cand_exe):
                            steam_exe = str(cand_exe)
                            steam_path = str(cand_dir)
                            break
                    if steam_exe:
                        break

            # 5. Linux / Steam Deck standard paths
            if not steam_path and sys.platform != "win32":
                home = Path.home()
                linux_candidates = [
                    home / ".local" / "share" / "Steam",
                    home / ".steam" / "steam",
                    home / ".steam" / "root",
                    home / ".var" / "app" / "com.valvesoftware.Steam" / ".local" / "share" / "Steam",
                    Path("/usr/lib/steam"),
                ]
                for lc in linux_candidates:
                    if lc.exists():
                        steam_path = str(lc)
                        cand_sh = lc / "steam.sh"
                        if cand_sh.exists():
                            steam_exe = str(cand_sh)
                        else:
                            for bin_name in ["/usr/bin/steam", "/usr/games/steam"]:
                                if os.path.exists(bin_name):
                                    steam_exe = bin_name
                                    break
                        break

            # Add Steam Launcher itself immediately if executable was resolved
            if steam_exe and os.path.exists(steam_exe):
                if not any(g.get("name") == "Steam" and g.get("type") == "LAUNCHER" for g in self.games):
                    self.games.append({
                        "name": "Steam",
                        "platform": "Steam",
                        "id": "steam_launcher",
                        "install_path": steam_path or str(Path(steam_exe).parent),
                        "exe_path": str(steam_exe),
                        "type": "LAUNCHER",
                        "genre": "PLATFORM",
                        "features": [],
                        "tags": ["SYSTEM"]
                    })

            # Collect all Steam library paths across all drives
            libraries = []

            # From primary steam_path libraryfolders.vdf
            if steam_path:
                steam_p = Path(steam_path.replace("/", os.sep))
                for vdf_cand in [
                    steam_p / "steamapps" / "libraryfolders.vdf",
                    steam_p / "config" / "libraryfolders.vdf",
                ]:
                    if vdf_cand.exists():
                        if parse_steam_vdf_libraries:
                            for p in parse_steam_vdf_libraries(vdf_cand):
                                if p not in libraries:
                                    libraries.append(p)
                        else:
                            try:
                                with open(vdf_cand, "r", encoding="utf-8", errors="ignore") as f:
                                    content = f.read()
                                import re
                                for p in re.findall(r'"path"\s+"([^"]+)"', content):
                                    norm_p = Path(p.replace("\\\\", "\\"))
                                    if norm_p.exists() and norm_p not in libraries:
                                        libraries.append(norm_p)
                            except Exception:
                                pass
                        break

                if steam_p not in libraries:
                    libraries.append(steam_p)

            # PLUS: Proactively scan all connected drives for Steam libraries
            # This ensures games on secondary drives are discovered even if libraryfolders.vdf is missing/outdated
            all_drives = set()
            try:
                import psutil
                for p in psutil.disk_partitions(all=True):
                    if p.mountpoint:
                        all_drives.add(p.mountpoint)
            except Exception:
                pass
            if sys.platform == "win32":
                for d in string.ascii_uppercase:
                    d_str = f"{d}:\\"
                    if os.path.exists(d_str):
                        all_drives.add(d_str)

            lib_candidates = [
                "SteamLibrary",
                "Steam",
                "Games\\SteamLibrary",
                "Games\\Steam",
                "Gaming\\Steam",
                "Program Files (x86)\\Steam",
                "Program Files\\Steam",
            ]
            for drv in all_drives:
                drv_path = Path(drv)
                for rel_lib in lib_candidates:
                    cand_lib = drv_path / rel_lib
                    if cand_lib.exists() and (cand_lib / "steamapps").is_dir():
                        if cand_lib not in libraries:
                            libraries.append(cand_lib)

            # Also check user configured paths
            if self.config and isinstance(self.config, dict):
                for custom_p in self.config.get("additional_library_paths", []):
                    try:
                        cp = Path(custom_p)
                        if cp.exists() and (cp / "steamapps").is_dir() and cp not in libraries:
                            libraries.append(cp)
                    except Exception:
                        pass

            # Now scan .acf files in all discovered libraries
            for lib_path in libraries:
                apps_path = lib_path / "steamapps"
                if not apps_path.exists():
                    continue

                for acf in apps_path.glob("appmanifest_*.acf"):
                    try:
                        parsed = parse_steam_acf(acf) if parse_steam_acf else None
                        if not parsed:
                            continue

                        game_name = parsed["name"]

                        # Normalize internal project codenames
                        if game_name.lower() in ["sp23", "cod23", "cod 2023"]:
                            game_name = "Call of Duty: Modern Warfare III"
                        elif game_name.lower() in ["sp22", "cod22", "cod 2022"]:
                            game_name = "Call of Duty: Modern Warfare II"
                        elif game_name.lower() in ["sp24", "cod24", "cod 2024"]:
                            game_name = "Call of Duty: Black Ops 6"

                        if any(junk in game_name.lower() for junk in self.junk_keywords):
                            continue

                        app_id = parsed["appid"]
                        install_dir = parsed["installdir"]
                        install_path = apps_path / "common" / install_dir

                        # VERIFICATION: If directory does not exist on disk, game is uninstalled!
                        if not install_path.exists():
                            continue

                        # Try to find the primary .exe for icon extraction (fast bounded scan)
                        resolved_exe = None
                        try:
                            exes = [Path(e.path) for e in os.scandir(install_path) if e.is_file() and e.name.lower().endswith(".exe")]
                            if not exes:
                                exes = self._collect_game_executables(install_path, max_depth=2)
                            if exes:
                                resolved_exe = self._select_best_exe(exes, game_name)
                        except Exception:
                            pass

                        # If no executable exists in install folder, it's an uninstalled remnant
                        if not resolved_exe and not [e for e in os.scandir(install_path) if e.is_file() and e.name.lower().endswith(".exe")]:
                            continue

                        icon_cand = None
                        if steam_path:
                            cache_icon = Path(steam_path) / "appcache" / "librarycache" / f"{app_id}_icon.jpg"
                            if cache_icon.exists():
                                icon_cand = str(cache_icon)

                        size_bytes = parsed.get("size_bytes", 0) or 0

                        # Avoid duplicate entries for the same app_id / install_path
                        if not any(g.get("id") == app_id and g.get("platform") == "Steam" for g in self.games):
                            self.games.append({
                                "name": game_name,
                                "platform": "Steam",
                                "id": app_id,
                                "install_path": str(install_path),
                                "exe_path": resolved_exe,
                                "size_bytes": size_bytes,
                                "icon": icon_cand
                            })
                    except Exception as e:
                        logger.error(f"Error parsing Steam acf {acf}: {e}")

        except Exception as e:
            logger.error(f"Steam scan failed: {e}")

    def _scan_epic(self):
        """Scan for Epic Games."""
        manifest_path = Path(os.environ.get("ProgramData", "C:\\ProgramData")) / "Epic" / "EpicGamesLauncher" / "Data" / "Manifests"
        if manifest_path.exists():
            for item in manifest_path.glob("*.item"):
                try:
                    parsed = parse_epic_item(item) if parse_epic_item else None
                    if parsed:
                        self.games.append({
                            "name": parsed.get("display_name"),
                            "platform": "Epic Games",
                            "id": parsed.get("app_name"),
                            "install_path": parsed.get("install_location"),
                            "exe_path": parsed.get("launch_executable"),
                        })
                    else:
                        with open(item, "r", encoding="utf-8") as f:
                            data = json.load(f)
                        
                        self.games.append({
                            "name": data.get("DisplayName"),
                            "platform": "Epic Games",
                            "id": data.get("AppName"),
                            "install_path": data.get("InstallLocation"),
                            "exe_path": data.get("LaunchExecutable"),
                        })
                except Exception as e:
                    logger.error(f"Error parsing Epic manifest {item}: {e}")
        
        # Add Epic Games Launcher itself if not present
        if not any(g.get("name") in ("Epic Games Launcher", "Epic Games") for g in self.games):
            launcher_exe = None
            # 1. Check HKCR com.epicgames.launcher protocol handler (covers per-user %LOCALAPPDATA% installs)
            if sys.platform == "win32":
                try:
                    import re
                    with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, r"com.epicgames.launcher\shell\open\command") as key:
                        raw_cmd, _ = winreg.QueryValueEx(key, "")
                        if raw_cmd:
                            m = re.search(r'"?([^"]+EpicGamesLauncher\.exe)"?', str(raw_cmd), re.IGNORECASE)
                            if m and Path(m.group(1)).exists():
                                launcher_exe = Path(m.group(1))
                except Exception:
                    pass

                # 2. Check HKLM Unreal Engine / EpicGames registry key
                if not launcher_exe:
                    try:
                        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\EpicGames\Unreal Engine") as key:
                            install_root, _ = winreg.QueryValueEx(key, "INSTALLATIONMSIDIR")
                            if install_root:
                                for arch in ("Win64", "Win32"):
                                    cand = Path(install_root) / "Launcher" / "Portal" / "Binaries" / arch / "EpicGamesLauncher.exe"
                                    if cand.exists():
                                        launcher_exe = cand
                                        break
                    except Exception:
                        pass

            if launcher_exe and launcher_exe.exists():
                self.games.append({
                    "name": "Epic Games Launcher",
                    "platform": "Epic Games",
                    "id": "epic_launcher",
                    "install_path": str(launcher_exe.parent),
                    "exe_path": str(launcher_exe),
                    "type": "LAUNCHER",
                    "genre": "PLATFORM",
                    "tags": ["SYSTEM"],
                })

    def _scan_ubisoft(self):
        """Scan for Ubisoft Connect games."""
        paths = [
            r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs",
            r"SOFTWARE\Ubisoft\Launcher\Installs"
        ]
        
        for key_path in paths:
            try:
                with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path) as key:
                    i = 0
                    while True:
                        try:
                            subkey_name = winreg.EnumKey(key, i)
                            with winreg.OpenKey(key, subkey_name) as subkey:
                                try:
                                    install_dir, _ = winreg.QueryValueEx(subkey, "InstallDir")
                                    if install_dir and os.path.exists(install_dir):
                                        # Attempt to find game name in registry or folder name
                                        game_name = f"Ubisoft Game {subkey_name}"
                                        try:
                                            # Some games have a 'name' or 'gameName' value
                                            game_name, _ = winreg.QueryValueEx(subkey, "Name")
                                        except Exception:
                                            game_name = Path(install_dir).name
                                        
                                        # Try to find the primary .exe for feature detection and icon extraction
                                        resolved_exe = None
                                        try:
                                            # Common subfolders for Ubisoft games
                                            subs = ["", "bin", "binaries", "binaries/Win64"]
                                            found_exes = []
                                            for sub in subs:
                                                p = Path(install_dir) / sub
                                                if p.exists():
                                                    found_exes.extend(list(p.glob("*.exe")))
                                            
                                            if found_exes:
                                                resolved_exe = self._select_best_exe(found_exes, game_name)
                                        except Exception: pass

                                        self.games.append({
                                            "name": game_name,
                                            "platform": "Ubisoft Connect",
                                            "id": subkey_name,
                                            "install_path": install_dir,
                                            "exe_path": resolved_exe
                                        })
                                except Exception: pass
                            i += 1
                        except OSError: break
            except Exception: continue
            
        # Add Ubisoft Connect Launcher itself
        try:
            for key_path in [r"SOFTWARE\WOW6432Node\Ubisoft\Launcher", r"SOFTWARE\Ubisoft\Launcher"]:
                try:
                    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path) as key:
                        install_dir, _ = winreg.QueryValueEx(key, "InstallDir")
                        launcher_exe = Path(install_dir) / "UbisoftConnect.exe"
                        if launcher_exe.exists():
                            self.games.append({
                                "name": "Ubisoft Connect",
                                "platform": "Ubisoft Connect",
                                "id": "ubisoft_launcher",
                                "install_path": str(install_dir),
                                "exe_path": str(launcher_exe)
                            })
                            break
                except Exception: continue
        except Exception: pass

    def _scan_riot(self):
        """Scan for Riot Games."""
        riot_path = Path(os.environ.get("ProgramData", "C:\\ProgramData")) / "Riot Games" / "Metadata"
        if not riot_path.exists():
            return

        for product in riot_path.iterdir():
            if product.is_dir():
                for version in product.iterdir():
                    if version.is_dir():
                        manifest = version / f"{product.name}.riotmetadata.json"
                        if manifest.exists():
                            try:
                                with open(manifest, "r", encoding="utf-8") as f:
                                    data = json.load(f)
                                
                                self.games.append({
                                    "name": data.get("product_name", product.name),
                                    "platform": "Riot Games",
                                    "id": product.name,
                                    "install_path": data.get("install_location")
                                })
                            except Exception:
                                pass

    def _scan_gog(self):
        """Scan for GOG Galaxy games."""
        try:
            key_path = r"SOFTWARE\WOW6432Node\GOG.com\Games"
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path) as key:
                i = 0
                while True:
                    try:
                        game_id = winreg.EnumKey(key, i)
                        with winreg.OpenKey(key, game_id) as subkey:
                            try:
                                name, _ = winreg.QueryValueEx(subkey, "gameName")
                                path, _ = winreg.QueryValueEx(subkey, "path")
                                self.games.append({
                                    "name": name,
                                    "platform": "GOG Galaxy",
                                    "id": game_id,
                                    "install_path": path
                                })
                            except Exception:
                                pass
                        i += 1
                    except OSError:
                        break
        except Exception:
            pass
            
        # Add GOG Galaxy Launcher itself
        if not any(g["name"] == "GOG Galaxy" for g in self.games):
            try:
                key_path = r"SOFTWARE\WOW6432Node\GOG.com\GalaxyClient\paths"
                with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path) as key:
                    client_dir, _ = winreg.QueryValueEx(key, "client")
                    launcher_exe = Path(client_dir) / "GalaxyClient.exe"
                    if launcher_exe.exists():
                        self.games.append({
                            "name": "GOG Galaxy",
                            "platform": "GOG Galaxy",
                            "id": "gog_launcher",
                            "install_path": str(client_dir),
                            "exe_path": str(launcher_exe)
                        })
            except Exception: pass

    def _scan_xbox(self):
        """Scan for Xbox / Microsoft Store games."""
        try:
            # Use PowerShell to get AppxPackages that are actually games or the Xbox app
            cmd = 'Get-AppxPackage | Where-Object {($_.SignatureKind -eq "Store") -and ($_.Name -match "Xbox|Game|GamingApp") -and ($_.Name -notmatch "Zune|Media|Music|Video|Calculator|Camera|Maps|Weather|Cortana|Phone|Feedback|GetHelp|Paint|Terminal|Speech|TCUI|Provider|Overlay|CallableUI")} | Select-Object Name, PackageFamilyName, InstallLocation | ConvertTo-Json'
            
            result = _run_hidden_powershell(cmd, timeout=15.0)
            if result.returncode == 0:
                data = json.loads(result.stdout)
                if not data: return
                if isinstance(data, dict):
                    data = [data]
                
                for pkg in data:
                    name = pkg.get("Name")
                    family = pkg.get("PackageFamilyName")
                    path = pkg.get("InstallLocation")
                    if path and os.path.exists(path):
                        # Filter out common non-game system components
                        system_apps = [
                            "XboxSpeechToText", "XboxTCUI", "XboxIdentityProvider", "XboxGamingOverlay",
                            "XboxGameCallableUI", "XboxGameOverlay", "ZuneVideo", "ZuneMusic", "WindowsTerminal"
                        ]
                        if any(sys_app.lower() in name.lower() for sys_app in system_apps):
                            continue
                            
                        # Clean up name: Microsoft.GamingApp_8wekyb3d8bbwe -> Xbox App
                        display_name = name
                        icon_path = None
                        if "GamingApp" in name or "XboxApp" in name: 
                            display_name = "Xbox App"
                            try:
                                possible_icons = list(Path(path).glob("**/Xbox_SysTrayLogo.ico"))
                                if possible_icons:
                                    icon_path = str(possible_icons[0])
                            except Exception: pass
                        elif name.startswith("Microsoft."):
                            display_name = name.split(".")[-1]
                            if "_" in display_name: display_name = display_name.split("_")[0]
                            
                        if not self._is_game_valid_and_installed({"name": display_name, "platform": "Xbox", "install_path": path}):
                            continue

                        # Resolve launchable executable path or protocol for UWP
                        exe_path = None
                        if display_name == "Xbox App":
                            exe_path = "xbox:"
                        elif family:
                            import xml.etree.ElementTree as ET
                            manifest_path = os.path.join(path, "AppxManifest.xml")
                            if os.path.exists(manifest_path):
                                try:
                                    tree = ET.parse(manifest_path)
                                    root = tree.getroot()
                                    ns = {"ns": root.tag.split("}")[0].strip("{")} if "}" in root.tag else {}
                                    app_elements = root.findall(".//ns:Application", ns) if ns else root.findall(".//Application")
                                    if app_elements:
                                        app_id = app_elements[0].get("Id")
                                        exe_path = f"shell:AppsFolder\\{family}!{app_id}"
                                except Exception:
                                    pass
                            if not exe_path:
                                exe_path = f"shell:AppsFolder\\{family}!App"
                                
                        self.games.append({
                            "name": display_name,
                            "platform": "Xbox",
                            "id": name,
                            "install_path": path,
                            "icon": icon_path,
                            "exe_path": exe_path,
                            "type": "LAUNCHER" if display_name == "Xbox App" else "GAME"
                        })
        except Exception:
            pass
    def _scan_battlenet(self):
        """Scan for Battle.net games."""
        try:
            key_path = r"SOFTWARE\WOW6432Node\Blizzard Entertainment\Battle.net\Installed"
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path) as key:
                i = 0
                while True:
                    try:
                        game_id = winreg.EnumKey(key, i)
                        with winreg.OpenKey(key, game_id) as subkey:
                            try:
                                path, _ = winreg.QueryValueEx(subkey, "InstallLocation")
                                # Map internal IDs to names if possible, or just use ID
                                names = {"Hero": "Heroes of the Storm", "Pro": "Overwatch", "S1": "StarCraft", "S2": "StarCraft II", "WTCG": "Hearthstone", "WoW": "World of Warcraft"}
                                self.games.append({
                                    "name": names.get(game_id, f"Blizzard Game {game_id}"),
                                    "platform": "Battle.net",
                                    "id": game_id,
                                    "install_path": path
                                })
                            except Exception:
                                pass
                        i += 1
                    except OSError:
                        break
        except Exception:
            pass
            
        # Add Battle.net Launcher itself
        if not any(g["name"] == "Battle.net" for g in self.games):
            try:
                key_path = r"Software\Blizzard Entertainment\Battle.net\Launcher"
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path) as key:
                    launcher_exe, _ = winreg.QueryValueEx(key, "Executable")
                    if os.path.exists(launcher_exe):
                        self.games.append({
                            "name": "Battle.net",
                            "platform": "Battle.net",
                            "id": "battlenet_launcher",
                            "install_path": str(Path(launcher_exe).parent),
                            "exe_path": str(launcher_exe)
                        })
            except Exception: pass

    def _scan_ea_desktop(self):
        """Scan for EA Desktop and legacy Origin games."""
        paths_to_check = [
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Electronic Arts\EA Desktop\InstalledGames"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Origin\Installed Games"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Electronic Arts\EA Core\Installed Games"),
            (winreg.HKEY_CURRENT_USER, r"Software\Electronic Arts\EA Desktop\InstalledGames")
        ]
        
        for hkey, key_path in paths_to_check:
            try:
                with winreg.OpenKey(hkey, key_path) as key:
                    i = 0
                    while True:
                        try:
                            game_id = winreg.EnumKey(key, i)
                            with winreg.OpenKey(key, game_id) as subkey:
                                try:
                                    # Try various possible value names for install path
                                    install_path = None
                                    for val_name in ["InstallLocation", "InstallFolder", "path"]:
                                        try:
                                            install_path, _ = winreg.QueryValueEx(subkey, val_name)
                                            if install_path: break
                                        except Exception: continue
                                    
                                    if install_path and os.path.exists(install_path):
                                        # Clean up ID for name if possible
                                        display_name = game_id.split('.')[-1] if '.' in game_id else game_id
                                        display_name = display_name.replace("OFR:", "").replace("Origin.", "")
                                        
                                        # Try to find the primary .exe in likely locations
                                        resolved_exe = None
                                        try:
                                            potential_paths = [
                                                Path(install_path),
                                                Path(install_path) / "bin",
                                                Path(install_path) / "Game",
                                                Path(install_path) / "Core",
                                                Path(install_path) / "Game" / "Bin64",
                                                Path(install_path) / "binaries" / "Win64"
                                            ]
                                            
                                            found_exes = []
                                            for p in potential_paths:
                                                if p.exists():
                                                    found_exes.extend(list(p.glob("*.exe")))
                                            
                                            if found_exes:
                                                resolved_exe = self._select_best_exe(found_exes, display_name)
                                        except Exception: pass

                                        self.games.append({
                                            "name": display_name,
                                            "platform": "EA Desktop",
                                            "id": game_id,
                                            "install_path": install_path,
                                            "exe_path": resolved_exe
                                        })
                                except Exception: pass
                            i += 1
                        except OSError: break
            except Exception: continue

        # Add EA Desktop Launcher itself
        try:
            key_path = r"SOFTWARE\Electronic Arts\EA Desktop"
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path) as key:
                install_dir, _ = winreg.QueryValueEx(key, "InstallDir")
                launcher_exe = Path(install_dir) / "EADesktop.exe"
                if launcher_exe.exists():
                    self.games.append({
                        "name": "EA Desktop",
                        "platform": "EA Desktop",
                        "id": "ea_launcher",
                        "install_path": str(install_dir),
                        "exe_path": str(launcher_exe)
                    })
        except Exception: pass

    def _scan_rockstar(self):
        """Scan for Rockstar Games installed via the Rockstar Games Launcher."""
        # Primary registry path (older launcher versions)
        registry_paths = [
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Rockstar Games\Launcher\InstalledGames"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Rockstar Games"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Rockstar Games"),
        ]

        for hkey, key_path in registry_paths:
            try:
                with winreg.OpenKey(hkey, key_path) as key:
                    i = 0
                    while True:
                        try:
                            game_id = winreg.EnumKey(key, i)
                            with winreg.OpenKey(key, game_id) as subkey:
                                try:
                                    path = None
                                    for val_name in ["InstallFolder", "InstallLocation", "GameFolder"]:
                                        try:
                                            path, _ = winreg.QueryValueEx(subkey, val_name)
                                            if path:
                                                break
                                        except Exception:
                                            continue

                                    if not path:
                                        i += 1
                                        continue

                                    # Only add if the install directory actually exists on disk
                                    if not os.path.isdir(path):
                                        logger.debug("Rockstar: skipping '%s' — path does not exist: %s", game_id, path)
                                        i += 1
                                        continue

                                    name = game_id.replace("_", " ").strip()
                                    # Standardize abbreviation names like GTAV Enhanced -> Grand Theft Auto V Enhanced
                                    if name.lower().startswith("gtav"):
                                        name = name.replace("GTAV", "Grand Theft Auto V").replace("gtav", "Grand Theft Auto V")

                                    # Skip launcher and service helper components
                                    if any(x in name.lower() for x in ["launcher", "social club", "socialclub", "service", "sdk"]):
                                        i += 1
                                        continue

                                    # Try to find the best exe
                                    resolved_exe = None
                                    try:
                                        exes = list(Path(path).glob("*.exe"))
                                        if exes:
                                            resolved_exe = self._select_best_exe(exes, name)
                                    except Exception:
                                        pass

                                    self.games.append({
                                        "name": name,
                                        "platform": "Rockstar Games",
                                        "id": game_id,
                                        "install_path": path,
                                        "exe_path": resolved_exe
                                    })
                                except Exception:
                                    pass
                            i += 1
                        except OSError:
                            break
            except Exception:
                pass

        # Also scan the Rockstar Games default install directory directly
        for program_files in [os.environ.get("ProgramFiles", ""), os.environ.get("ProgramFiles(x86)", "")]:
            if not program_files:
                continue
            rockstar_dir = Path(program_files) / "Rockstar Games"
            if rockstar_dir.is_dir():
                for game_dir in rockstar_dir.iterdir():
                    if not game_dir.is_dir():
                        continue
                    name = game_dir.name.strip()
                    if name.lower().startswith("gtav"):
                        name = name.replace("GTAV", "Grand Theft Auto V").replace("gtav", "Grand Theft Auto V")

                    if any(x in name.lower() for x in ["launcher", "social club", "socialclub", "service", "sdk"]):
                        continue
                    exes = list(game_dir.glob("*.exe"))
                    resolved_exe = self._select_best_exe(exes, name) if exes else None
                    self.games.append({
                        "name": name,
                        "platform": "Rockstar Games",
                        "id": f"rockstar_{name}",
                        "install_path": str(game_dir),
                        "exe_path": resolved_exe,
                        "source": "rockstar_dir_scan"
                    })

    def _scan_amazon(self):
        """Scan for Amazon Games."""
        try:
            local_appdata = os.environ.get("LOCALAPPDATA")
            if not local_appdata:
                return
            amazon_data = Path(local_appdata) / "Amazon Games" / "Data" / "Games"
            if amazon_data.exists():
                for game_dir in amazon_data.iterdir():
                    if game_dir.is_dir():
                        self.games.append({
                            "name": game_dir.name,
                            "platform": "Amazon Games",
                            "id": game_dir.name,
                            "install_path": str(game_dir)
                        })
        except Exception:
            pass
    def _scan_itch(self):
        """Scan for Itch.io games."""
        try:
            appdata = os.environ.get("APPDATA")
            if not appdata:
                return
            itch_apps = Path(appdata) / "itch" / "apps"
            if itch_apps.exists():
                for game_dir in itch_apps.iterdir():
                    if game_dir.is_dir():
                        self.games.append({
                            "name": game_dir.name,
                            "platform": "Itch.io",
                            "id": game_dir.name,
                            "install_path": str(game_dir)
                        })
        except Exception:
            pass
    def _scan_humble(self):
        """Scan for Humble Bundle games."""
        try:
            local_appdata = os.environ.get("LOCALAPPDATA")
            if not local_appdata:
                return
            humble_path = Path(local_appdata) / "HumbleApp" / "Games"
            if humble_path.exists():
                for game_dir in humble_path.iterdir():
                    if game_dir.is_dir():
                        self.games.append({
                            "name": game_dir.name,
                            "platform": "Humble Bundle",
                            "id": game_dir.name,
                            "install_path": str(game_dir)
                        })
        except Exception:
            pass

    def _scan_heronite(self):
        """Scan for Heronite launcher and games managed by Heronite."""
        try:
            logger.info("[GameScanner] Scanning Heronite launcher and managed libraries...")
            heronite_candidates = [
                os.path.expandvars(r"%LOCALAPPDATA%\Programs\Heronite\heronite-rs.exe"),
                os.path.expandvars(r"%LOCALAPPDATA%\Heronite\heronite-rs.exe"),
                os.path.expandvars(r"%PROGRAMFILES%\Heronite\heronite-rs.exe"),
                os.path.expandvars(r"%PROGRAMFILES(X86)%\Heronite\heronite-rs.exe"),
                r"D:\Users\DELL\AppData\Local\Programs\Heronite\heronite-rs.exe",
            ]
            user_profile = os.environ.get("USERPROFILE", "")
            if user_profile and len(user_profile) > 2:
                tail = user_profile[2:]
                for drive in ["C:", "D:", "E:"]:
                    cand = Path(f"{drive}{tail}\\AppData\\Local\\Programs\\Heronite\\heronite-rs.exe")
                    if str(cand) not in heronite_candidates:
                        heronite_candidates.append(str(cand))

            # Inspect Desktop shortcut target if present
            desktop = Path(user_profile) / "Desktop" if user_profile else None
            desktop_dirs = []
            for d in [desktop, Path("C:\\Users\\Public\\Desktop")]:
                if d:
                    try:
                        if d.is_dir():
                            desktop_dirs.append(d)
                    except Exception:
                        pass
            for dt in desktop_dirs:
                try:
                    lnk = dt / "Heronite.lnk"
                    if lnk.exists():
                        res = _run_hidden_powershell(f'(New-Object -ComObject WScript.Shell).CreateShortcut("{lnk}").TargetPath', timeout=5.0)
                        target = res.stdout.strip()
                        if target and os.path.exists(target) and target not in heronite_candidates:
                            heronite_candidates.insert(0, target)
                except Exception:
                    pass

            heronite_exe = None
            for cand_path in heronite_candidates:
                if cand_path and os.path.exists(cand_path):
                    heronite_exe = Path(cand_path)
                    break

            if heronite_exe:
                if not any(g.get("name") == "Heronite" or g.get("exe_path") == str(heronite_exe) for g in self.games):
                    self.games.append({
                        "name": "Heronite",
                        "platform": "Heronite",
                        "id": "heronite_launcher",
                        "install_path": str(heronite_exe.parent),
                        "exe_path": str(heronite_exe),
                        "type": "LAUNCHER",
                        "genre": "PLATFORM",
                        "tags": ["SYSTEM"],
                        "icon": "/launchers/heronite.png"
                    })
                    logger.info(f"[GameScanner] Discovered Heronite launcher at: {heronite_exe}")

            # Scan Heronite game libraries (sideload_apps, legendary, gog, nile)
            appdata_paths = []
            if os.environ.get("APPDATA"):
                appdata_paths.append(Path(os.environ["APPDATA"]))
            if user_profile and len(user_profile) > 2:
                tail = user_profile[2:]
                for drive in ["C:", "D:", "E:"]:
                    c_appdata = Path(f"{drive}{tail}\\AppData\\Roaming")
                    if c_appdata not in appdata_paths and c_appdata.exists():
                        appdata_paths.append(c_appdata)

            for appdata in appdata_paths:
                heronite_data = appdata / "heronite" / "data"
                if not heronite_data.exists():
                    continue

                # Sideload apps
                sideload_lib = heronite_data / "sideload_apps" / "library.json"
                if sideload_lib.exists():
                    try:
                        with open(sideload_lib, "r", encoding="utf-8") as f:
                            data = json.load(f)
                        games_list = data.get("games", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])
                        for g in games_list:
                            if not isinstance(g, dict):
                                continue
                            if g.get("is_installed"):
                                title = g.get("title") or g.get("app_name") or "Unknown"
                                install_info = g.get("install", {}) if isinstance(g.get("install"), dict) else {}
                                exe_path = install_info.get("executable") or ""
                                if exe_path and os.path.exists(exe_path):
                                    entry = {
                                        "name": title,
                                        "platform": "Heronite",
                                        "id": f"heronite_sideload_{g.get('app_name', title)}",
                                        "install_path": str(Path(exe_path).parent),
                                        "exe_path": exe_path,
                                        "type": "GAME",
                                        "cover": g.get("art_cover") or g.get("art_square") or None
                                    }
                                    if self._is_game_valid_and_installed(entry):
                                        self.games.append(entry)
                    except Exception as e:
                        logger.debug(f"[GameScanner] Error reading Heronite sideload library: {e}")

                # Nile (Amazon Games via Heronite)
                nile_installed = heronite_data / "nile_config" / "nile" / "installed.json"
                if nile_installed.exists():
                    try:
                        with open(nile_installed, "r", encoding="utf-8") as f:
                            nile_data = json.load(f)
                        items = nile_data if isinstance(nile_data, list) else (nile_data.values() if isinstance(nile_data, dict) else [])
                        for item in items:
                            if isinstance(item, dict):
                                title = item.get("title") or item.get("name")
                                install_path = item.get("install_path") or item.get("path")
                                exe = item.get("executable") or ""
                                if title and install_path and os.path.exists(install_path):
                                    entry = {
                                        "name": title,
                                        "platform": "Heronite",
                                        "id": f"heronite_nile_{item.get('id', title)}",
                                        "install_path": str(install_path),
                                        "exe_path": str(Path(install_path) / exe) if exe else str(install_path),
                                        "type": "GAME"
                                    }
                                    if self._is_game_valid_and_installed(entry):
                                        self.games.append(entry)
                    except Exception as e:
                        logger.debug(f"[GameScanner] Error reading Heronite Nile games: {e}")

                # Legendary (Epic Games via Heronite)
                legendary_installed = heronite_data / "legendaryConfig" / "legendary" / "installed.json"
                if legendary_installed.exists():
                    try:
                        with open(legendary_installed, "r", encoding="utf-8") as f:
                            leg_data = json.load(f)
                        if isinstance(leg_data, dict):
                            for app_name, app_info in leg_data.items():
                                if isinstance(app_info, dict):
                                    title = app_info.get("title", app_name)
                                    install_path = app_info.get("install_path")
                                    exe = app_info.get("executable")
                                    if install_path and os.path.exists(install_path):
                                        exe_path = str(Path(install_path) / exe) if exe else ""
                                        entry = {
                                            "name": title,
                                            "platform": "Heronite",
                                            "id": f"heronite_epic_{app_name}",
                                            "install_path": install_path,
                                            "exe_path": exe_path or install_path,
                                            "type": "GAME"
                                        }
                                        if self._is_game_valid_and_installed(entry):
                                            self.games.append(entry)
                    except Exception as e:
                        logger.debug(f"[GameScanner] Error reading Heronite Legendary games: {e}")

                # GOG store via Heronite
                gog_installed = heronite_data / "gog_store" / "installed.json"
                if gog_installed.exists():
                    try:
                        with open(gog_installed, "r", encoding="utf-8") as f:
                            gog_data = json.load(f)
                        items = gog_data if isinstance(gog_data, list) else (gog_data.values() if isinstance(gog_data, dict) else [])
                        for item in items:
                            if isinstance(item, dict):
                                title = item.get("title") or item.get("name")
                                install_path = item.get("install_path") or item.get("path")
                                if title and install_path and os.path.exists(install_path):
                                    entry = {
                                        "name": title,
                                        "platform": "Heronite",
                                        "id": f"heronite_gog_{item.get('id', title)}",
                                        "install_path": str(install_path),
                                        "exe_path": str(item.get("executable", install_path)),
                                        "type": "GAME"
                                    }
                                    if self._is_game_valid_and_installed(entry):
                                        self.games.append(entry)
                    except Exception as e:
                        logger.debug(f"[GameScanner] Error reading Heronite GOG games: {e}")
        except Exception as exc:
            logger.error(f"[GameScanner] Heronite scan failed: {exc}")

    def _scan_start_menu(self):
        """Scan Start Menu for games and launchers using a high-performance batched PowerShell query."""
        try:
            start_menu_paths = [
                Path(os.environ["ProgramData"]) / "Microsoft" / "Windows" / "Start Menu" / "Programs",
                Path(os.environ["USERPROFILE"]) / "AppData" / "Roaming" / "Microsoft" / "Windows" / "Start Menu" / "Programs"
            ]
            
            target_keywords = [
                "steam", "epic games", "ubisoft", "connect", "battle.net", 
                "riot games", "rockstar", "ea app", "origin", "gog galaxy", "xbox", "game"
            ]
            
            all_lnks = []
            for base_path in start_menu_paths:
                if not base_path.exists(): continue
                for lnk in base_path.rglob("*.lnk"):
                    name_lower = lnk.stem.lower()
                    if any(kw in name_lower for kw in target_keywords):
                        if not any(jk in name_lower for jk in self.junk_keywords):
                            all_lnks.append(str(lnk))
            
            if not all_lnks: return

            paths_json = json.dumps(all_lnks)
            ps_script = f'''
            $shell = New-Object -ComObject WScript.Shell
            $results = {paths_json} | ForEach-Object {{
                try {{
                    $s = $shell.CreateShortcut($_)
                    [PSCustomObject]@{{
                        LinkPath = $_
                        TargetPath = $s.TargetPath
                        Name = [System.IO.Path]::GetFileNameWithoutExtension($_)
                    }}
                }} catch {{}}
            }}
            $results | ConvertTo-Json
            '''
            
            res = _run_hidden_powershell(ps_script, timeout=15.0)
            if res.returncode == 0 and res.stdout.strip():
                data = json.loads(res.stdout)
                if isinstance(data, dict): data = [data]
                
                for item in data:
                    target = item.get("TargetPath", "").strip()
                    name = item.get("Name", "").strip()
                    if not name or not target: continue
                    
                    name_lower = name.lower()
                    target_lower = target.lower()
                    
                    if target_lower.endswith(".exe"):
                        if any(junk in name_lower or junk in target_lower for junk in self.junk_keywords):
                            continue

                        platform = None
                        if "steam" in name_lower: platform = "Steam"
                        elif "epic games" in name_lower: platform = "Epic Games"
                        elif "ea app" in name_lower or "origin" in name_lower or "ea desktop" in name_lower: 
                            platform = "EA Desktop"
                        elif "xbox" == name_lower or "xbox app" in name_lower: platform = "Xbox"
                        elif "ubisoft" in name_lower or "connect" in name_lower: platform = "Ubisoft Connect"
                        elif "riot" in name_lower: platform = "Riot Games"
                        elif "battle.net" in name_lower: platform = "Battle.net"
                        
                        entry = {
                            "name": name,
                            "platform": platform or "Local",
                            "id": name,
                            "install_path": str(Path(target).parent),
                            "exe_path": target
                        }
                        if self._is_game_valid_and_installed(entry):
                            self.games.append(entry)
        except Exception: pass

    def _scan_uninstall_registry(self):
        """Scan Windows 'Uninstall' registry keys for games from various publishers."""
        paths = [
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall")
        ]
        
        publishers_to_watch = {
            "Electronic Arts", "Ubisoft", "Blizzard", "Activision", "Rockstar", 
            "Bethesda", "Square Enix", "Capcom", "Bandai Namco", "SEGA", 
            "Paradox", "CD PROJEKT", "Riot Games", "NVIDIA"
        }

        for hkey, reg_path in paths:
            try:
                with winreg.OpenKey(hkey, reg_path) as key:
                    i = 0
                    while True:
                        try:
                            subkey_name = winreg.EnumKey(key, i)
                            with winreg.OpenKey(key, subkey_name) as subkey:
                                try:
                                    name, _ = winreg.QueryValueEx(subkey, "DisplayName")
                                    publisher, _ = winreg.QueryValueEx(subkey, "Publisher")
                                    install_path, _ = winreg.QueryValueEx(subkey, "InstallLocation")
                                    
                                    if not install_path or not os.path.exists(install_path):
                                        i += 1
                                        continue

                                    if any(pub in publisher for pub in publishers_to_watch):
                                        name_lower = name.lower()
                                        if any(kw in name_lower for kw in ["launcher", "connect", "redistributable", "runtime", "service"]):
                                            i += 1
                                            continue
                                        
                                        entry = {
                                            "name": name,
                                            "platform": "Rockstar Games" if any(p in publisher for p in ["Rockstar"]) else "Local",
                                            "id": subkey_name,
                                            "install_path": install_path,
                                            "exe_path": None
                                        }
                                        if self._is_game_valid_and_installed(entry):
                                            self.games.append(entry)
                                except Exception:
                                    pass
                            i += 1
                        except OSError:
                            break
            except Exception:
                pass

    def _scan_desktop(self):
        """Scan for game shortcuts on the desktop using batched shortcut resolution."""
        try:
            desktop = Path(os.environ["USERPROFILE"]) / "Desktop"
            public_desktop = Path(os.environ.get("PUBLIC", "C:\\Users\\Public")) / "Desktop"
            
            all_lnk_files = []
            for dt_path in [desktop, public_desktop]:
                try:
                    if not dt_path.is_dir():
                        continue
                    for lnk in dt_path.glob("*.lnk"):
                        name_lower = lnk.stem.lower()
                        if not any(junk in name_lower for junk in self.junk_keywords):
                            all_lnk_files.append(lnk)
                except Exception:
                    continue

            # Batch inspect .lnk targets via a single PowerShell execution
            if all_lnk_files:
                paths_json = json.dumps([str(p) for p in all_lnk_files])
                ps_script = f'''
                $shell = New-Object -ComObject WScript.Shell
                $results = {paths_json} | ForEach-Object {{
                    try {{
                        $s = $shell.CreateShortcut($_)
                        [PSCustomObject]@{{
                            LinkPath = $_
                            TargetPath = $s.TargetPath
                            IconLocation = $s.IconLocation
                            Name = [System.IO.Path]::GetFileNameWithoutExtension($_)
                        }}
                    }} catch {{}}
                }}
                $results | ConvertTo-Json
                '''
                try:
                    res = _run_hidden_powershell(ps_script, timeout=15.0)
                    if res.returncode == 0 and res.stdout.strip():
                        data = json.loads(res.stdout)
                        if isinstance(data, dict):
                            data = [data]
                        for item in data:
                            target = item.get("TargetPath", "").strip()
                            name = item.get("Name", "").strip()
                            icon_loc = item.get("IconLocation", "").strip()
                            if not target or not name:
                                continue
                            if target.lower().endswith(".exe") and os.path.exists(target):
                                target_lower = target.lower()
                                if any(junk in target_lower for junk in self.junk_keywords):
                                    continue
                                name_lower = name.lower()
                                is_launcher = (
                                    name_lower in [w.lower() for w in self.launcher_whitelist]
                                    or "heronite" in name_lower
                                    or "heroic" in name_lower
                                )
                                platform = "Local"
                                display_name = name
                                if "heronite" in name_lower:
                                    platform = "Heronite"
                                    display_name = "Heronite"
                                elif "heroic" in name_lower:
                                    platform = "Heroic"
                                    display_name = "Heroic"
                                elif is_launcher:
                                    platform = name

                                game_entry = {
                                    "name": display_name,
                                    "platform": platform,
                                    "id": f"heronite_launcher" if platform == "Heronite" else name,
                                    "install_path": str(Path(target).parent),
                                    "exe_path": target
                                }
                                if is_launcher:
                                    game_entry["type"] = "LAUNCHER"
                                    game_entry["genre"] = "PLATFORM"
                                    game_entry["tags"] = ["SYSTEM"]
                                    if platform == "Heronite":
                                        game_entry["icon"] = "/launchers/heronite.png"

                                if icon_loc and "," in icon_loc and "icon" not in game_entry:
                                    icon_path = icon_loc.split(",")[0].strip()
                                    if os.path.exists(icon_path):
                                        game_entry["icon"] = icon_path

                                if self._is_game_valid_and_installed(game_entry):
                                    self.games.append(game_entry)
                except Exception as e:
                    logger.debug("Desktop shortcut batch resolution notice: %s", e)

            # Handle .url files (Steam/Epic web shortcuts)
            for dt_path in [desktop, public_desktop]:
                try:
                    if not dt_path.is_dir():
                        continue
                    for url_file in dt_path.glob("*.url"):
                        try:
                            with open(url_file, "r", encoding="utf-8", errors="ignore") as f:
                                content = f.read()
                            
                            raw_stem = url_file.stem
                            for symbol in ["™", "®", "\u2122", "\u00ae", "\x99"]:
                                raw_stem = raw_stem.replace(symbol, "")
                            clean_stem = " ".join(raw_stem.split())
                            
                            if any(junk in clean_stem.lower() for junk in self.junk_keywords):
                                continue

                            import re
                            steam_match = re.search(r"steam://rungameid/(\d+)", content)
                            if steam_match:
                                appid = steam_match.group(1)
                                if any(g.get("id") == appid for g in self.games):
                                    continue
                                continue
                                
                            epic_match = re.search(r"com\.epicgames\.launcher://apps/([^?]+)", content)
                            if epic_match:
                                appid = epic_match.group(1)
                                if any(g.get("id") == appid for g in self.games):
                                    continue
                                continue
                        except Exception:
                            pass
                except Exception:
                    pass
        except Exception:
            pass

    def _scan_launchers_fallback(self):
        """Fallback scan for primary launchers across all drives, common paths, and Linux environments."""
        import psutil
        try:
            drives = [p.mountpoint for p in psutil.disk_partitions() if 'fixed' in p.opts or 'cdrom' not in p.opts]
        except Exception:
            drives = ["C:\\", "D:\\", "E:\\", "F:\\"]

        fallbacks = [
            ("EA Desktop", r"C:\Program Files\Electronic Arts\EA Desktop\EA Desktop\EADesktop.exe"),
            ("EA Desktop", r"C:\Program Files\Electronic Arts\EA Desktop\EA Desktop\EA Launcher.exe"),
            ("Ubisoft Connect", r"C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\UbisoftConnect.exe"),
            ("Epic Games", r"C:\Program Files (x86)\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe"),
            ("Epic Games", r"C:\Program Files (x86)\Epic Games\Launcher\Portal\Binaries\Win32\EpicGamesLauncher.exe"),
            ("Epic Games", r"C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe"),
            ("Epic Games", r"C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win32\EpicGamesLauncher.exe"),
            ("Epic Games", os.path.expandvars(r"%LOCALAPPDATA%\Epic Games\Launcher\EpicGamesLauncher.exe")),
            ("Epic Games", os.path.expandvars(r"%LOCALAPPDATA%\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe")),
            ("Battle.net", r"C:\Program Files (x86)\Battle.net\Battle.net.exe"),
            ("GOG Galaxy", r"C:\Program Files (x86)\GOG Galaxy\GalaxyClient.exe"),
            ("Rockstar Games", r"C:\Program Files\Rockstar Games\Launcher\Launcher.exe"),
            ("Heronite", os.path.expandvars(r"%LOCALAPPDATA%\Programs\Heronite\heronite-rs.exe")),
            ("Heroic", os.path.expandvars(r"%LOCALAPPDATA%\Programs\heroic\Heroic.exe")),
        ]

        # Multi-drive discovery for Steam and common launchers installed on secondary partitions (D:, E:, etc.)
        for drive in drives:
            d = Path(drive)
            fallbacks.extend([
                ("Steam", str(d / "Steam" / "steam.exe")),
                ("Steam", str(d / "Games" / "Steam" / "steam.exe")),
                ("Steam", str(d / "Program Files (x86)" / "Steam" / "steam.exe")),
                ("Steam", str(d / "Program Files" / "Steam" / "steam.exe")),
                ("Epic Games", str(d / "Epic Games" / "Launcher" / "Portal" / "Binaries" / "Win64" / "EpicGamesLauncher.exe")),
                ("GOG Galaxy", str(d / "GOG Galaxy" / "GalaxyClient.exe")),
                ("Battle.net", str(d / "Battle.net" / "Battle.net.exe")),
            ])

        # Linux / Steam Deck launchers fallback
        if sys.platform != "win32":
            home = Path.home()
            fallbacks.extend([
                ("Steam", "/usr/bin/steam"),
                ("Steam", "/usr/games/steam"),
                ("Steam", str(home / ".local" / "share" / "Steam" / "steam.sh")),
                ("Steam", str(home / ".steam" / "steam" / "steam.sh")),
                ("Heroic", str(home / ".local" / "bin" / "heroic")),
                ("Heroic", "/usr/bin/heroic"),
                ("Lutris", "/usr/bin/lutris"),
            ])
        
        for name, path_str in fallbacks:
            path = Path(path_str)
            if path.exists():
                # Avoid duplicates against existing launcher entries only
                if not any(
                    g.get("type") == "LAUNCHER"
                    and (g.get("name") == name or g.get("exe_path") == str(path))
                    for g in self.games
                ):
                    self.games.append({
                        "name": name,
                        "platform": name,
                        "id": f"fallback_{name.lower().replace(' ', '_')}",
                        "install_path": str(path.parent),
                        "exe_path": str(path),
                        "type": "LAUNCHER",
                        "genre": "PLATFORM",
                        "tags": ["SYSTEM"]
                    })

    def _scan_common_paths(self):
        """Deep scan all available drives for game libraries."""
        import psutil
        try:
            drives = [p.mountpoint for p in psutil.disk_partitions() if 'fixed' in p.opts or 'cdrom' not in p.opts]
        except Exception:
            drives = ["C:\\", "D:\\", "E:\\", "F:\\"]

        common_subfolders = [
            "Games", "SteamLibrary", "Epic Games", "Ubisoft Game Launcher", 
            "Origin Games", "EA Games", "Riot Games", "Battle.net", 
            "Program Files\\Games", "Program Files (x86)\\Games",
            "Program Files\\EA Games", "Program Files (x86)\\Origin Games",
            "Program Files\\Steam\\steamapps\\common", "Program Files (x86)\\Steam\\steamapps\\common",
            "XboxGames"
        ]
        
        for drive in drives:
            for sub in common_subfolders:
                try:
                    root_path = Path(drive) / sub
                    if not root_path.exists() or not root_path.is_dir():
                        continue
                except (PermissionError, OSError):
                    continue
                
                try:
                    for game_dir in root_path.iterdir():
                        if game_dir.is_dir():
                            if game_dir.name.startswith(("$", ".")) or game_dir.name.lower() in self.crack_groups or any(junk in game_dir.name.lower() for junk in self.junk_keywords):
                                continue
                            
                            # If game_dir is "steamapps", drill down into "steamapps/common"
                            if game_dir.name.lower() == "steamapps":
                                common_dir = game_dir / "common"
                                if common_dir.exists() and common_dir.is_dir():
                                    for actual_game_dir in common_dir.iterdir():
                                        if actual_game_dir.is_dir() and not actual_game_dir.name.startswith(("$", ".")) and actual_game_dir.name.lower() not in self.library_root_names and not any(junk in actual_game_dir.name.lower() for junk in self.junk_keywords):
                                            exes = self._collect_game_executables(actual_game_dir, max_depth=5)
                                            if exes:
                                                game_root = self._resolve_game_root(actual_game_dir)
                                                if game_root.name.lower() in self.library_root_names:
                                                    continue
                                                best_exe = self._select_best_exe(exes, game_root.name)
                                                title = self._get_exe_product_name(best_exe) or game_root.name
                                                self.games.append({
                                                    "name": title,
                                                    "platform": "Steam",
                                                    "id": f"{drive}_{game_root.name}",
                                                    "install_path": str(game_root),
                                                    "exe_path": best_exe,
                                                    "source": "common_paths"
                                                })
                                continue

                            if game_dir.name.lower() in self.library_root_names or game_dir.name.lower() in ["common", "steamlibrary"]:
                                continue
                                
                            exes = self._collect_game_executables(game_dir, max_depth=5)
                            if exes:
                                game_root = self._resolve_game_root(game_dir)
                                if game_root.name.lower() in self.library_root_names:
                                    continue
                                best_exe = self._select_best_exe(exes, game_root.name)
                                title = self._get_exe_product_name(best_exe) or game_root.name
                                
                                # Detect platform from directory name or path
                                platform = "Local"
                                dir_name_lower = game_root.name.lower()
                                sub_lower = sub.lower()
                                if "steam" in dir_name_lower or "steam" in sub_lower: platform = "Steam"
                                elif "epic" in dir_name_lower or "epic" in sub_lower: platform = "Epic Games"
                                elif "ubisoft" in dir_name_lower or "ubisoft" in sub_lower: platform = "Ubisoft Connect"
                                elif "ea games" in dir_name_lower or "origin" in dir_name_lower or "ea" in sub_lower or "origin" in sub_lower: platform = "EA Desktop"
                                elif "riot" in dir_name_lower or "riot" in sub_lower: platform = "Riot Games"
                                elif "battle.net" in dir_name_lower or "battle.net" in sub_lower: platform = "Battle.net"
                                elif "xbox" in dir_name_lower or "xbox" in sub_lower: platform = "Xbox"
                                
                                self.games.append({
                                    "name": title,
                                    "platform": platform,
                                    "id": f"{drive}_{game_root.name}",
                                    "install_path": str(game_root),
                                    "exe_path": best_exe,
                                    "source": "common_paths"
                                })
                except Exception:
                    continue

    def _scan_deep_recursive(self, max_depth=5):
        """
        Deep recursive scan of common game directories.
        This finds games buried deep in folder structures like:
        D:\\Games\\Ubisoft\\Far Cry 4\\bin\\FarCry4.exe
        D:\\Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe
        """
        import psutil
        
        skip_folders = {
            "windows", "program files", "program files (x86)", "programdata",
            "users", "$recycle.bin", "system volume information",
            "common files", "internet explorer", "windowsapps",
            "microsoft", "intel", "nvidia", "amd", "appdata",
            "documents and settings", "recovery", "msocache",
            "onlinefix", "online fix", "nodvd", "crack", "update", "updates", "skidrow",
            "soundtrack", "soundtracks", "mini soundtrack", "ost", "artwork", "artbook",
            "digital artwork", "digital artwork & mini soundtrack", "digital artwork and mini soundtrack",
            "bonus", "bonus content", "extras"
        }
        skip_folders.update(self.crack_groups)
        
        try:
            drives = [p.mountpoint for p in psutil.disk_partitions() 
                     if 'fixed' in p.opts or 'cdrom' not in p.opts]
        except Exception:
            drives = ["C:\\", "D:\\", "E:\\", "F:\\", "G:\\"]
        
        root_scan_targets = []
        for drive in drives:
            try:
                drive_path = Path(drive)
                if not drive_path.exists():
                    continue
            except (PermissionError, OSError):
                continue
                
            targets = [
                "Games", "Game", "My Games", 
                "SteamLibrary", "Steam Games",
                "Epic Games", "EpicGames",
                "Ubisoft", "Ubisoft Games",
                "Origin Games", "EA Games", "Electronic Arts",
                "Battle.net", "Blizzard", "Activision",
                "Riot Games", "RiotGames",
                "GOG Games", "GOG.com",
                "XboxGames", "Microsoft Games",
                "Amazon Games", "AmazonGames",
                "itch.io", "Itch",
                "Humble Bundle", "HumbleBundle",
                "Rockstar Games", "RockstarGames",
                "Bethesda", "Bethesda.net",
                "Square Enix", "SquareEnix",
                "2K Games", "2KGames",
                "Capcom", "Sega", "Bandai Namco",
                "Konami", "Koei Tecmo",
                "Program Files\\Games",
                "Program Files (x86)\\Games",
            ]
            
            for target in targets:
                try:
                    full_path = drive_path / target
                    if full_path.exists():
                        root_scan_targets.append(full_path)
                except (PermissionError, OSError):
                    continue
            
            try:
                public_games = Path("C:\\Users\\Public\\Games")
                if public_games.exists() and public_games not in root_scan_targets:
                    root_scan_targets.append(public_games)
            except (PermissionError, OSError):
                pass
            
            publishers = ["Sony", "PlayStation Studios", "Ubisoft", "Electronic Arts", "Activision", "Bethesda"]
            for pub in publishers:
                try:
                    pub_path = drive_path / pub
                    if pub_path.exists() and pub_path not in root_scan_targets:
                        root_scan_targets.append(pub_path)
                except (PermissionError, OSError):
                    continue
        
        for drive in drives:
            try:
                for item in Path(drive).iterdir():
                    if item.is_dir() and "game" in item.name.lower():
                        if item not in root_scan_targets:
                            root_scan_targets.append(item)
            except (PermissionError, OSError):
                continue
        
        # Aggregate executables by resolved canonical game root
        scanned_game_roots: dict[Path, list[Path]] = {}
        self._deep_scan_folder_count = 0
        self._deep_scan_max_folders = 600

        for root_path in root_scan_targets:
            try:
                if not root_path.exists():
                    continue
            except (PermissionError, OSError):
                continue
            if self._deep_scan_folder_count >= self._deep_scan_max_folders:
                logger.info(f"Deep scan folder cap reached ({self._deep_scan_max_folders}). Stopping.")
                break
            try:
                self._deep_scan_folder(root_path, max_depth, 0, skip_folders, scanned_game_roots)
            except (PermissionError, OSError):
                continue
                
        # Emit exactly one game entry per resolved game root
        for game_root, exes in scanned_game_roots.items():
            if not exes or game_root.name.lower() in self.library_root_names or game_root.name.lower() in ["steamapps", "steamlibrary", "common", "games", "my games"]:
                continue
            best_exe = self._select_best_exe(exes, game_root.name)
            title = self._get_exe_product_name(best_exe) or game_root.name
            
            self.games.append({
                "name": title,
                "platform": "Local",
                "id": f"deep_{game_root.name}",
                "install_path": str(game_root),
                "exe_path": best_exe,
                "features": [],
                "source": "deep_scan"
            })
            logger.debug(f"Deep scan resolved game: {title} at {game_root} ({best_exe})")

    def _deep_scan_folder(self, folder: Path, max_depth: int, current_depth: int, 
                          skip_folders: set, scanned_game_roots: dict[Path, list[Path]]):
        """Recursively scan a folder and aggregate executables by their resolved game root."""
        if current_depth >= max_depth:
            return
        if self._deep_scan_folder_count >= self._deep_scan_max_folders:
            return
        self._deep_scan_folder_count += 1
            
        folder_lower = folder.name.lower()
        if folder_lower in skip_folders or folder.name.startswith(("$", ".")):
            return
            
        try:
            exes = list(folder.glob("*.exe"))
            valid_exes = []
            for exe in exes:
                if self._is_non_game_exe_name(exe.name):
                    continue
                try:
                    if exe.stat().st_size >= 1024 * 1024:  # 1MB minimum
                        valid_exes.append(exe)
                except (OSError, IOError):
                    continue
            
            if valid_exes:
                game_root = self._resolve_game_root(folder)
                if game_root and game_root.name.lower() not in self.library_root_names:
                    scanned_game_roots.setdefault(game_root, []).extend(valid_exes)
                    
            if current_depth < max_depth - 1:
                for subfolder in folder.iterdir():
                    if subfolder.is_dir():
                        self._deep_scan_folder(
                            subfolder, max_depth, current_depth + 1,
                            skip_folders, scanned_game_roots
                        )
        except (PermissionError, OSError):
            return


if __name__ == "__main__":
    scanner = GameScanner()
    games = scanner.scan_all()
    for g in games:
        print(f"[{g['platform']}] {g['name']} -> {g['install_path']}")
