"""
Game library / scanning handlers.
Commands: get_cached_games, scan_games, launch_game, logout_user, delete_account
"""
import logging
import os
import sys
import threading
from pathlib import Path
from typing import Optional, Any, Dict, List

logger = logging.getLogger(__name__)

# Module-level thread-safe library session cache
# Imported and shared with main.py via the context dict passed to each handler.
# The lock is owned here so all game-related handlers share the same synchronisation.
import threading as _threading
_lib_lock = _threading.Lock()
_scan_spawn_lock = _threading.Lock()
_scan_is_background: bool = False


_node_service_instance = None
_node_daemon_started = False
_node_daemon_lock = _threading.Lock()


def _ensure_local_node_daemon(user_id_str: Optional[str] = None):
    """Spawns the local node daemon background thread for real-time heartbeat and Supabase presence."""
    global _node_daemon_started, _node_service_instance
    with _node_daemon_lock:
        if _node_service_instance and user_id_str:
            if _node_service_instance.cfg.clerk_id != user_id_str:
                _node_service_instance.cfg.clerk_id = user_id_str
                _node_service_instance.cfg.save()
                _threading.Thread(target=_node_service_instance.register, daemon=True).start()
        if _node_daemon_started:
            return
        _node_daemon_started = True

    def _run():
        global _node_service_instance
        try:
            candidates = [
                Path(getattr(sys, "_MEIPASS", "")) / "distributed_node",
                Path(sys.executable).parent / "_internal" / "distributed_node",
                Path(sys.executable).parent / "distributed_node",
                Path(__file__).resolve().parent.parent.parent / "distributed_node",
                Path(__file__).resolve().parent.parent / "distributed_node",
            ]
            node_dir = None
            for c in candidates:
                if c.exists() and (c / "node_service.py").exists():
                    node_dir = c
                    break

            if node_dir and str(node_dir) not in sys.path:
                sys.path.insert(0, str(node_dir))
                
            from node_service import LibraryNodeService, NodeConfig
            
            cfg = NodeConfig()
            if user_id_str:
                cfg.clerk_id = user_id_str
            svc = LibraryNodeService(cfg)
            _node_service_instance = svc
            svc.run()
        except Exception as exc:
            logger.warning("[NodeSync] Background node service notice: %s", exc)

    _threading.Thread(target=_run, name="AutonomousNodeDaemon", daemon=True).start()


def handle_register_local_node(payload: dict, pipeline, bridge, config) -> None:
    """Manually or automatically triggers local node registration and heartbeat daemon."""
    user_id = payload.get("userId") if payload else None
    user_id_str = str(user_id) if user_id else (getattr(pipeline, "active_user_id", None) if pipeline else None)
    _ensure_local_node_daemon(user_id_str)
    if _node_service_instance:
        if user_id_str:
            _node_service_instance.cfg.clerk_id = user_id_str
            _node_service_instance.cfg.save()
        _threading.Thread(target=_node_service_instance.register, daemon=True).start()
    if bridge:
        bridge.update_state({"node_registration_status": "registered"})
    handle_get_nodes(payload, pipeline, bridge, config)


def handle_get_nodes(payload: dict, pipeline, bridge, config) -> None:
    """Retrieve all fleet and local nodes for Node Manager."""
    user_id = payload.get("userId") if payload else None
    user_id_str = str(user_id) if user_id else (getattr(pipeline, "active_user_id", None) if pipeline else None)
    _ensure_local_node_daemon(user_id_str)

    nodes = []
    if _node_service_instance and hasattr(_node_service_instance, "get_node_info"):
        local_info = _node_service_instance.get_node_info()
        nodes.append(local_info)
    else:
        import socket
        from distributed_node.node_service import get_machine_node_id, _discover_all_scan_paths, _get_local_ip
        from distributed_node.storage_calculator import get_default_storage
        storage = get_default_storage()
        nodes.append({
            "node_id": get_machine_node_id(),
            "name": f"Host PC ({socket.gethostname()})",
            "hostname": socket.gethostname(),
            "ip_address": _get_local_ip(),
            "status": "online",
            "storage_used": storage.get("used", 0),
            "storage_total": storage.get("total", 0),
            "storage_free": storage.get("free", 0),
            "scan_paths": _discover_all_scan_paths(),
            "game_count": 0,
            "is_local": True,
        })

    if bridge:
        bridge.update_state({"nodes": nodes, "local_node": nodes[0] if nodes else None})


def handle_update_node_paths(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    """Add or remove scan paths for a node and trigger rescan."""
    paths = payload.get("scanPaths") or payload.get("scan_paths") or []
    if _node_service_instance:
        _node_service_instance.cfg.scan_paths = list(paths)
        _node_service_instance.cfg.save()
        _threading.Thread(target=_node_service_instance._run_scan, daemon=True).start()
    handle_get_nodes(payload, pipeline, bridge, config)


def handle_rename_node(payload: dict, pipeline, bridge, config) -> None:
    """Rename a local node."""
    name = (payload.get("name") or "").strip()
    if name and _node_service_instance:
        _node_service_instance.cfg.node_name = name
        _node_service_instance.cfg.save()
    handle_get_nodes(payload, pipeline, bridge, config)


def handle_trigger_node_scan(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    """Trigger an immediate full game library scan for the local node."""
    if _node_service_instance:
        _threading.Thread(target=_node_service_instance._run_scan, daemon=True).start()
    handle_scan_games(payload, pipeline, bridge, config, library_session)
    handle_get_nodes(payload, pipeline, bridge, config)



def handle_get_discover_games(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    """Fetch dynamically formatted discover items from database for Discover Games & Intel Hub."""
    try:
        from core.game_mode_resolver import game_mode_resolver
        user_id = payload.get("userId") if payload else None
        user_id_str = str(user_id) if user_id else (getattr(pipeline, "active_user_id", None) if pipeline else None)
        query = payload.get("query") if payload else None
        limit = int(payload.get("limit", 50)) if payload else 50

        games = game_mode_resolver.get_discoverable_games(query=query, limit=limit, user_id=user_id_str)
        if bridge:
            bridge.update_state({
                "discover_games_catalog": games,
                "discover_games_count": len(games),
            })
    except Exception as e:
        logger.error("Failed to fetch discover games: %s", e, exc_info=True)
        if bridge:
            bridge.update_state({"discover_games_catalog": [], "discover_games_error": str(e)})


def handle_get_cached_games(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    try:
        from system.game_scanner import GameScanner

        user_id = payload.get("userId") if payload else None
        user_id_str = str(user_id) if user_id else None
        force_refresh = bool(payload.get("forceRefresh")) if payload else False

        # Auto-start real-time node heartbeat & registration
        _ensure_local_node_daemon(user_id_str)

        # ── Session cache: avoid repeat Supabase round-trips ──────
        with _lib_lock:
            if not force_refresh and user_id_str and user_id_str in library_session:
                cached = library_session[user_id_str]
                logger.debug(
                    "Serving %d games from session cache for user %s (no DB hit)",
                    len(cached), user_id_str,
                )
            else:
                cached = None

        if cached is None:
            sc = GameScanner(config=config, user_id=user_id_str)
            cached = sc.load_cached_games()

            if user_id_str:
                with _lib_lock:
                    library_session[user_id_str] = cached
                logger.info(
                    "Loaded %d games from Supabase for user %s → cached in session",
                    len(cached), user_id_str,
                )

        # Dynamic filtering
        filters = payload.get("filters", {}) if payload else {}

        def apply_filters(games_list):
            if not filters:
                return games_list
            res = list(games_list)
            p_flt = filters.get("platform")
            if p_flt and p_flt != "All":
                res = [g for g in res if g.get("platform") == p_flt]
            g_flt = filters.get("genre")
            if g_flt and g_flt != "All":
                res = [g for g in res if g.get("genre", "").upper() == g_flt.upper()]
            f_flt = filters.get("feature")
            if f_flt and f_flt != "All":
                if f_flt.upper() == "LEGACY":
                    res = [
                        g for g in res
                        if any(f.upper() in ["LEGACY", "PHYSX", "ANSEL"] for f in g.get("features", []))
                        or ("REFLEX" in g.get("features", []) and "DLSS" not in g.get("features", []))
                    ]
                else:
                    res = [g for g in res if any(f.upper() == f_flt.upper() for f in g.get("features", []))]
            t_flt = filters.get("type")
            if t_flt and t_flt != "All":
                if p_flt and p_flt != "All":
                    res = [
                        g for g in res
                        if g.get("type", "").upper() == t_flt.upper()
                        or (g.get("type", "").upper() == "LAUNCHER" and g.get("platform") == p_flt)
                    ]
                else:
                    res = [g for g in res if g.get("type", "").upper() == t_flt.upper()]
            return res

        if force_refresh:
            with _scan_spawn_lock:
                if GameScanner.is_scanning():
                    logger.info("Force-refresh requested for user %s, but scan already in progress; skipping duplicate", user_id_str)
                    return
                logger.info("Force-refresh requested for user %s; running definitive scan", user_id_str)
                bridge.update_state({
                    "game_library": [],
                    "scan_state": {"progress": 0, "status": "Starting scan...", "is_running": True, "is_background": _scan_is_background},
                })

                def _do_force_refresh_scan():
                    global _scan_is_background
                    try:
                        sc = GameScanner(config=config, user_id=user_id_str)
                        def on_progress(pct, label):
                            bridge.update_state({"scan_state": {"progress": pct, "status": label, "is_running": True, "is_background": _scan_is_background}})

                        games = sc.scan_all(progress_callback=on_progress)
                        logger.info("Force-refresh scan complete: %d titles found for user %s", len(games), user_id_str)
                        with _lib_lock:
                            if user_id_str:
                                library_session[user_id_str] = games
                            library_session[f"{user_id_str or 'guest'}_scanned"] = True
                        if pipeline and hasattr(pipeline, "process_watcher") and pipeline.process_watcher:
                            pipeline.process_watcher.update_game_registry(games)
                        bridge.update_state({
                            "game_library": apply_filters(games),
                            "scan_state": {"progress": 100, "status": "Complete", "is_running": False, "is_background": _scan_is_background},
                        })
                        _scan_is_background = False
                    except Exception as e:
                        logger.error("Force-refresh scan failed for user %s: %s", user_id_str, e, exc_info=True)
                        bridge.update_state({
                            "game_library": [],
                            "scan_state": {"progress": 0, "status": "Error", "is_running": False, "is_background": _scan_is_background},
                        })
                        _scan_is_background = False

                threading.Thread(target=_do_force_refresh_scan, name="ForceRefreshGameScan", daemon=True).start()
            return

        has_real_games = bool(cached and any(
            g.get("type") in ("GAME", "game")
            or g.get("is_emulated")
            or (g.get("type") not in ("LAUNCHER", "SOFTWARE") and g.get("genre") != "PLATFORM")
            for g in cached
        ))

        scan_key = f"{user_id_str or 'guest'}_scanned"
        if not has_real_games:
            with _scan_spawn_lock:
                if GameScanner.is_scanning():
                    logger.info("Scan already in progress for user %s; skipping redundant auto-scan spawn", user_id_str)
                    bridge.update_state({
                        "game_library": apply_filters(cached or []),
                    })
                    return

                with _lib_lock:
                    already_scanned = library_session.get(scan_key, False)
                    if not already_scanned:
                        library_session[scan_key] = True

                if already_scanned:
                    logger.debug("Auto-scan already completed for user %s in this session with 0 real games; skipping re-scan", user_id_str)
                    bridge.update_state({
                        "game_library": apply_filters(cached or []),
                        "scan_state": {"progress": 100, "status": "Ready", "is_running": False, "is_background": _scan_is_background},
                    })
                    return

                logger.info(
                    "No real cached games found (%d launcher fallbacks loaded) — triggering auto-scan for user %s",
                    len(cached) if cached else 0, user_id_str
                )
                bridge.update_state({
                    "game_library": apply_filters(cached or []),
                    "scan_state": {"progress": 0, "status": "Discovering games...", "is_running": True, "is_background": _scan_is_background},
                })

                def _do_auto_scan():
                    global _scan_is_background
                    try:
                        sc = GameScanner(config=config, user_id=user_id_str)

                        def on_progress(pct, label):
                            bridge.update_state({"scan_state": {"progress": pct, "status": label, "is_running": True, "is_background": _scan_is_background}})

                        games = sc.scan_all(progress_callback=on_progress)
                        logger.info("Auto-scan complete: %d titles found for user %s", len(games), user_id_str)
                        with _lib_lock:
                            if user_id_str:
                                library_session[user_id_str] = games
                            library_session[scan_key] = True
                        if pipeline and hasattr(pipeline, "process_watcher") and pipeline.process_watcher:
                            pipeline.process_watcher.update_game_registry(games)
                        bridge.update_state({
                            "game_library": apply_filters(games),
                            "scan_state": {"progress": 100, "status": "Complete", "is_running": False, "is_background": _scan_is_background},
                        })
                        _scan_is_background = False
                    except Exception as e:
                        logger.error("Auto-scan failed for user %s: %s", user_id_str, e, exc_info=True)
                        bridge.update_state({
                            "game_library": apply_filters(cached or []),
                            "scan_state": {"progress": 0, "status": "Ready", "is_running": False, "is_background": _scan_is_background},
                        })
                        _scan_is_background = False

                threading.Thread(target=_do_auto_scan, name="AutoGameScan", daemon=True).start()
        else:
            bridge.update_state({
                "game_library": apply_filters(cached),
                "scan_state": {"progress": 100, "status": "Ready", "is_running": False, "is_background": _scan_is_background},
            })

            # Quietly scan in the background once per session to auto-detect additions/removals
            with _lib_lock:
                session_scanned = library_session.get(f"{user_id_str}_scanned", False)
                if not session_scanned:
                    library_session[f"{user_id_str}_scanned"] = True

                    def _do_quiet_background_scan():
                        try:
                            logger.info("Running quiet background scan to auto-sync library changes...")
                            sc = GameScanner(config=config, user_id=user_id_str)
                            games = sc.scan_all()
                            logger.info("Quiet background scan complete: %d titles found", len(games))
                            if user_id_str:
                                with _lib_lock:
                                    library_session[user_id_str] = games
                            if pipeline and hasattr(pipeline, "process_watcher") and pipeline.process_watcher:
                                pipeline.process_watcher.update_game_registry(games)
                            bridge.update_state({
                                "game_library": apply_filters(games),
                            })
                        except Exception as e:
                            logger.error("Quiet background scan failed: %s", e)

                    threading.Thread(target=_do_quiet_background_scan, name="QuietBackgroundGameScan", daemon=True).start()
    except Exception as e:
        logger.error("Failed to load cached games: %s", e, exc_info=True)
        bridge.update_state({"game_library": [], "scan_status": "error"})


def handle_set_scan_background(payload: dict, bridge) -> None:
    global _scan_is_background
    is_bg = payload.get("is_background", True) if payload else True
    _scan_is_background = is_bg
    logger.info("Scan background mode set to: %s", is_bg)
    from system.game_scanner import GameScanner
    prog, status = GameScanner.get_scan_progress() if hasattr(GameScanner, "get_scan_progress") else (0, "Scanning...")
    bridge.update_state({
        "scan_state": {
            "progress": prog,
            "status": status,
            "is_running": GameScanner.is_scanning(),
            "is_background": is_bg,
        }
    })


def handle_scan_games(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    global _scan_is_background
    user_id = payload.get("userId") if payload else None
    if payload and payload.get("is_background") is not None:
        _scan_is_background = bool(payload.get("is_background"))

    from system.game_scanner import GameScanner
    with _scan_spawn_lock:
        if GameScanner.is_scanning():
            logger.info("Game scan already in progress; skipping duplicate scan_games request")
            return

        def _do_scan():
            global _scan_is_background
            try:
                sc = GameScanner(config=config, user_id=user_id)
                bridge.update_state({
                    "game_library": [],
                    "scan_state": {"progress": 0, "status": "Starting scan...", "is_running": True, "is_background": _scan_is_background},
                })

                def on_progress(pct, label):
                    bridge.update_state({
                        "scan_state": {
                            "progress": pct,
                            "status": label,
                            "is_running": True,
                            "is_background": _scan_is_background,
                        }
                    })

                games = sc.scan_all(progress_callback=on_progress)
                logger.info("Game scan complete: %s titles found", len(games))

                with _lib_lock:
                    if user_id:
                        library_session[str(user_id)] = games
                    library_session[f"{str(user_id) if user_id else 'guest'}_scanned"] = True
                    if user_id:
                        logger.info("Session cache updated for user %s after full scan", user_id)

                if pipeline and hasattr(pipeline, "process_watcher") and pipeline.process_watcher:
                    pipeline.process_watcher.update_game_registry(games)

                bridge.update_state({
                    "game_library": games,
                    "scan_state": {"progress": 100, "status": "Complete", "is_running": False, "is_background": _scan_is_background},
                })
                _scan_is_background = False

                # Compact process memory after scan to free memory
                try:
                    from system.optimizer import Optimizer
                    Optimizer.trim_working_set_memory()
                except Exception:
                    pass
            except Exception as e:
                logger.error("Game scan failed: %s", e, exc_info=True)
                bridge.update_state({
                    "game_library": [],
                    "scan_state": {"progress": 0, "status": "Error", "is_running": False, "is_background": _scan_is_background},
                })
                _scan_is_background = False

        threading.Thread(target=_do_scan, name="GameScan", daemon=True).start()


def handle_launch_game(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    exe_path = payload.get("exe_path", "")
    if not exe_path:
        return
    # Strict validation of executable path / protocol
    exe_str = str(exe_path).strip()
    is_uri = any(exe_str.lower().startswith(p) for p in ("steam://", "com.epicgames.launcher://", "battlenet://", "ea://", "riotclient://"))
    
    if not is_uri:
        if not os.path.isabs(exe_str):
            logger.warning("Rejected non-absolute launch executable path: %s", exe_str)
            bridge.update_state({"launch_status": {"success": False, "error": "Invalid launch path. Must be an absolute file path or valid game URI."}})
            return
        if sys.platform == "win32" and not exe_str.lower().endswith((".exe", ".bat", ".cmd", ".lnk")):
            logger.warning("Rejected non-executable launch path: %s", exe_str)
            bridge.update_state({"launch_status": {"success": False, "error": "Target file is not a supported executable format."}})
            return
        if not os.path.exists(exe_str):
            logger.warning("Launch path does not exist on disk: %s", exe_str)
            bridge.update_state({"launch_status": {"success": False, "error": "The specified executable was not found on this system."}})
            return

    args = payload.get("args") or []
    logger.info("Launching game/launcher via Python backend: %s (args: %s)", exe_str, args)
    try:
        import subprocess
        if args and isinstance(args, list):
            cmd = [exe_str] + [str(a) for a in args]
            logger.info("Spawning process with arguments: %s", cmd)
            subprocess.Popen(cmd)
        elif sys.platform == "win32":
            os.startfile(exe_str)  # type: ignore[attr-defined]
        else:
            subprocess.Popen(["open"] if sys.platform == "darwin" else ["xdg-open", exe_str])
        
        # Flush working set RAM to give maximum system memory to the launched game
        try:
            from system.optimizer import Optimizer
            Optimizer.trim_working_set_memory()
        except Exception:
            pass

        bridge.update_state({"launch_status": {"success": True, "error": None}})
    except Exception as e:
        logger.error("Failed to launch via backend: %s", e, exc_info=True)
        bridge.update_state({"launch_status": {"success": False, "error": "Unable to launch executable. Please verify system permissions."}})


def _source_to_platform_label(inst_source: str, fallback: str = "Local") -> str:
    mapping = {
        "STEAM": "Steam",
        "EPIC": "Epic Games",
        "GOG": "GOG Galaxy",
        "XBOX": "Xbox",
        "EA": "EA Desktop",
        "UBISOFT": "Ubisoft Connect",
        "BATTLENET": "Battle.net",
        "ROCKSTAR": "Rockstar Games",
        "FITGIRL": "FitGirl Repack",
        "DODI": "DODI Repack",
        "STANDALONE": "Local",
        "EMULATOR": "Emulated",
    }
    return mapping.get((inst_source or "").upper(), fallback or "Local")


def handle_add_manual_game(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    """Validate and add a manually selected game (repack/standalone/store) to the Library."""
    try:
        from system.game_scanner import GameScanner
        from system.library_classifier import VALID_INSTALLATION_SOURCES, normalize_game_title
        from system.metadata_enrichment import MetadataEnrichmentService
        from system.artwork_resolver import resolve_artwork

        data = payload or {}
        exe_path = str(data.get("exe_path") or "").strip()
        install_path = str(data.get("install_path") or "").strip()
        title = normalize_game_title(str(data.get("title") or data.get("name") or "").strip())
        inst_source = str(data.get("installation_source") or "STANDALONE").strip().upper()
        if inst_source not in VALID_INSTALLATION_SOURCES or inst_source == "UNKNOWN":
            inst_source = "STANDALONE"
        genre = str(data.get("genre") or "").strip()
        custom_cover = str(data.get("cover_url") or "").strip()
        user_id = data.get("userId")
        user_id_str = str(user_id) if user_id else (getattr(pipeline, "active_user_id", None) if pipeline else None)

        if not exe_path or not os.path.isfile(exe_path) or not os.access(exe_path, os.R_OK):
            if bridge:
                bridge.update_state({
                    "manual_game_status": {
                        "success": False,
                        "error": "Selected executable does not exist or is not accessible.",
                    }
                })
            return

        if not install_path or not os.path.isdir(install_path):
            install_path = str(Path(exe_path).parent)

        if not title:
            title = normalize_game_title(Path(exe_path).stem) or Path(install_path).name

        platform_label = str(data.get("platform") or _source_to_platform_label(inst_source)).strip()
        game_id = f"manual_{abs(hash(os.path.normcase(exe_path))) % 10**10}"

        new_entry: Dict[str, Any] = {
            "id": game_id,
            "name": title,
            "platform": platform_label,
            "installation_source": inst_source,
            "install_path": install_path,
            "exe_path": exe_path,
            "type": "GAME",
            "classification": "GAME",
            "classification_confidence": 1.0,
            "classification_reason": "Manually added by user",
            "classification_source": "manual_user",
            "genre": genre or "Action",
            "features": [],
            "tags": ["MANUAL"],
            "source": "manual_user",
        }
        if custom_cover:
            new_entry["local_banner"] = custom_cover
            new_entry["cover_url"] = custom_cover

        meta_svc = MetadataEnrichmentService()
        enriched = meta_svc.enrich_game(new_entry, allow_network=True)
        if enriched:
            if not genre and enriched.get("genre"):
                new_entry["genre"] = enriched["genre"]
            for mf in ("developer", "publisher", "release_date", "summary", "igdb_id", "sgdb_id"):
                if enriched.get(mf):
                    new_entry[mf] = enriched[mf]

        if not custom_cover:
            art = resolve_artwork(new_entry, enriched)
            new_entry["cover_url"] = art.get("cover_url")
            new_entry["banner_url"] = art.get("banner_url")
            new_entry["artwork_source"] = art.get("artwork_source")

        scanner = GameScanner(config=config, user_id=user_id_str)
        existing = scanner.load_cached_games() or []
        norm_exe = os.path.normcase(os.path.abspath(exe_path))
        updated = [
            g for g in existing
            if os.path.normcase(os.path.abspath(str(g.get("exe_path") or ""))) != norm_exe
            and g.get("id") != game_id
        ]
        updated.append(new_entry)
        scanner.save_games_to_cache(updated)

        session_key = user_id_str or "guest"
        with _lib_lock:
            library_session[session_key] = updated

        if pipeline and hasattr(pipeline, "process_watcher") and pipeline.process_watcher:
            pipeline.process_watcher.update_game_registry(updated)

        if bridge:
            bridge.update_state({
                "game_library": updated,
                "manual_game_status": {"success": True, "game": new_entry, "error": None},
            })
    except Exception as exc:
        logger.error("Failed to add manual game: %s", exc, exc_info=True)
        if bridge:
            bridge.update_state({
                "manual_game_status": {"success": False, "error": "Failed to add manual game."}
            })


def handle_update_game_metadata(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    """Update title, genre, installation_source, paths, or custom artwork for an existing Library game."""
    try:
        from system.game_scanner import GameScanner
        from system.library_classifier import VALID_INSTALLATION_SOURCES, normalize_game_title

        data = payload or {}
        game_id = str(data.get("id") or "").strip()
        if not game_id:
            return

        user_id = data.get("userId")
        user_id_str = str(user_id) if user_id else (getattr(pipeline, "active_user_id", None) if pipeline else None)
        scanner = GameScanner(config=config, user_id=user_id_str)
        games = scanner.load_cached_games() or []

        target = next((g for g in games if str(g.get("id")) == game_id), None)
        if not target:
            if bridge:
                bridge.update_state({"manual_game_status": {"success": False, "error": "Game not found in library."}})
            return

        new_exe = str(data.get("exe_path") or "").strip()
        if new_exe:
            if not os.path.isfile(new_exe) or not os.access(new_exe, os.R_OK):
                if bridge:
                    bridge.update_state({"manual_game_status": {"success": False, "error": "Updated executable does not exist or is not accessible."}})
                return
            target["exe_path"] = new_exe

        new_install = str(data.get("install_path") or "").strip()
        if new_install and os.path.isdir(new_install):
            target["install_path"] = new_install

        if data.get("title") or data.get("name"):
            target["name"] = normalize_game_title(str(data.get("title") or data.get("name")))
        if data.get("genre"):
            target["genre"] = str(data["genre"]).strip()
        if data.get("installation_source"):
            src = str(data["installation_source"]).strip().upper()
            if src in VALID_INSTALLATION_SOURCES and src != "UNKNOWN":
                target["installation_source"] = src
                if not data.get("platform"):
                    target["platform"] = _source_to_platform_label(src, target.get("platform", "Local"))
        if data.get("platform"):
            target["platform"] = str(data["platform"]).strip()
        if "cover_url" in data and data.get("cover_url"):
            cover = str(data["cover_url"]).strip()
            target["local_banner"] = cover
            target["cover_url"] = cover
            target["artwork_source"] = "custom"

        scanner.save_games_to_cache(games)
        session_key = user_id_str or "guest"
        with _lib_lock:
            library_session[session_key] = games

        if bridge:
            bridge.update_state({
                "game_library": games,
                "manual_game_status": {"success": True, "game": target, "error": None},
            })
    except Exception as exc:
        logger.error("Failed to update game metadata: %s", exc, exc_info=True)
        if bridge:
            bridge.update_state({"manual_game_status": {"success": False, "error": "Failed to update game metadata."}})


def handle_logout_user(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    user_id = payload.get("userId") if payload else None
    user_id_str = str(user_id) if user_id else ""
    if user_id_str:
        with _lib_lock:
            library_session.pop(user_id_str, None)
        try:
            from services.runtime import get_services
            get_services(config).session_service.logout_user(user_id_str)
        except Exception as exc:
            logger.debug("Session revoke note on logout: %s", exc)
        if pipeline and getattr(pipeline, "active_user_id", None) == user_id_str:
            pipeline.active_user_id = None
        logger.info("Session cache and auth session cleared for user %s (logout)", user_id_str)
    if bridge:
        bridge.update_state({"game_library": [], "user_accounts": [], "active_user_id": None})


def handle_delete_account(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    import urllib.request
    import urllib.error

    user_id = payload.get("userId") if payload else None
    email = str(payload.get("email") or "").strip().lower() if payload else ""
    if not user_id:
        logger.warning("delete_account called with no userId — ignoring")
        return

    user_id_str = str(user_id).strip()
    if not user_id_str or len(user_id_str) > 128:
        logger.warning("Invalid userId for account deletion: %s", user_id_str)
        bridge.update_state({"account_delete_error": "Invalid account identifier provided."})
        return

    logger.info("Account deletion requested for user %s (email: %s)", user_id_str, email)
    try:
        from system.db_manager import get_db
        from pathlib import Path

        db = get_db()
        if db.available:
            db.delete_games(user_id_str)
            logger.info("Supabase games deleted for user %s", user_id_str)

        # Purge SQLite user accounts
        remaining_accounts = []
        try:
            from ai_brain.memory import GameMemory
            mem = GameMemory(config=config)
            mem.delete_user_accounts_for_user(user_id_str, email)
            remaining_accounts = mem.get_user_accounts()
            logger.info("Purged user accounts from SQLite for %s, remaining: %d", user_id_str, len(remaining_accounts))
        except Exception as me:
            logger.warning("Note during SQLite user account purge: %s", me)

        # Purge Supabase user accounts
        try:
            if db.available:
                db.remove_user_account(user_id_str)
                if email:
                    db.remove_user_account(email)
        except Exception as de:
            logger.warning("Note during Supabase user account purge: %s", de)

        safe_user_id = "".join(c for c in user_id_str if c.isalnum() or c in ("-", "_"))
        try:
            from core.config_loader import get_persistent_config_dir
            p_cache = Path(get_persistent_config_dir()) / f"games_db_{safe_user_id}.json"
            if p_cache.exists():
                p_cache.unlink()
                logger.info("Persistent JSON cache deleted: %s", p_cache.name)
        except Exception:
            pass
        json_cache = Path(__file__).parent.parent / "config" / f"games_db_{safe_user_id}.json"
        if json_cache.exists():
            json_cache.unlink()
            logger.info("Local JSON cache deleted: %s", json_cache.name)

        with _lib_lock:
            library_session.pop(user_id_str, None)

        clerk_secret = os.getenv("CLERK_SECRET_KEY") or os.getenv("VITE_CLERK_SECRET_KEY")
        if clerk_secret:
            logger.info("Deleting Clerk account for user %s on backend", user_id_str)
            clerk_url = f"https://api.clerk.com/v1/users/{user_id_str}"
            req = urllib.request.Request(
                clerk_url,
                method="DELETE",
                headers={
                    "Authorization": f"Bearer {clerk_secret}",
                    "Content-Type": "application/json",
                    "User-Agent": (
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                        "AppleWebKit/537.36 (KHTML, like Gecko) "
                        "Chrome/91.0.4472.124 Safari/537.36"
                    ),
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=10) as response:
                    res_body = response.read().decode("utf-8")
                    logger.info("Clerk account deleted successfully: %s", res_body)
            except urllib.error.HTTPError as he:
                err_body = he.read().decode("utf-8")
                logger.error("Clerk API HTTP Error: %s - %s", he.code, err_body)
                raise Exception(f"Clerk user deletion failed: {he.code}")
            except Exception as ce:
                logger.error("Clerk API connection failed: %s", ce, exc_info=True)
                raise Exception("Clerk service communication failure")
        else:
            logger.warning("CLERK_SECRET_KEY not configured in environment.")

        logger.info("Account data fully purged for user %s", user_id_str)
        bridge.update_state({
            "game_library": [],
            "account_deleted": True,
            "user_accounts": remaining_accounts,
            "active_user_id": None
        })

    except Exception as e:
        logger.error("Failed to delete account data for user %s: %s", user_id_str, e, exc_info=True)
        bridge.update_state({"account_deleted": False, "account_delete_error": "Account deletion could not be completed. Please contact support."})


# ── Emulation & ROM Management Handlers ────────────────────────────────────────

def handle_get_emulation_state(payload: dict, pipeline, bridge, config) -> None:
    """Dispatches full emulation engine status, detected emulators, and ROM paths to bridge."""
    try:
        from system.emulator_scanner import EmulatorScanner
        from system.rom_scanner import ROMScanner

        emu_scanner = EmulatorScanner()
        emulators = emu_scanner.scan_emulators()

        rom_scanner = ROMScanner()
        rom_paths = rom_scanner.rom_paths
        emulated_games = rom_scanner.scan_all_roms()

        installed_count = sum(1 for e in emulators if e.get("is_installed"))

        state_payload = {
            "emulation_state": {
                "emulators": emulators,
                "installed_count": installed_count,
                "total_supported": len(emulators),
                "rom_paths": rom_paths,
                "emulated_games_count": len(emulated_games),
            },
            "emulated_games": emulated_games,
        }
        bridge.update_state(state_payload)
        logger.info("Emulation state pushed: %d emulators installed, %d ROMs found", installed_count, len(emulated_games))
    except Exception as e:
        logger.error("Failed to load emulation state: %s", e, exc_info=True)


def handle_configure_emulator(payload: dict, pipeline, bridge, config) -> None:
    """Saves user overrides for a specific emulator (custom exe path or enabled toggle)."""
    try:
        from system.emulator_scanner import EmulatorScanner
        emu_id = payload.get("emulator_id")
        if not emu_id:
            return
        custom_exe = payload.get("exe_path")
        enabled = payload.get("enabled")

        emu_scanner = EmulatorScanner()
        emu_scanner.save_override(emu_id, exe_path=custom_exe, enabled=enabled)

        # Refresh emulation state
        handle_get_emulation_state({}, pipeline, bridge, config)
    except Exception as e:
        logger.error("Failed to configure emulator: %s", e, exc_info=True)


def handle_set_rom_paths(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    """Updates configured ROM paths and immediately triggers a ROM discovery pass."""
    try:
        from system.rom_scanner import ROMScanner
        paths = payload.get("paths", [])
        rom_scanner = ROMScanner()
        saved = rom_scanner.save_rom_paths(paths)

        # Re-scan ROMs and merge into game library
        handle_scan_roms(payload, pipeline, bridge, config, library_session)
    except Exception as e:
        logger.error("Failed to set ROM paths: %s", e, exc_info=True)


def handle_scan_roms(payload: dict, pipeline, bridge, config, library_session: dict) -> None:
    """Performs a scan of all ROM directories and merges emulated titles into game_library."""
    try:
        from system.emulator_scanner import EmulatorScanner
        from system.rom_scanner import ROMScanner

        rom_scanner = ROMScanner()
        emulated_games = rom_scanner.scan_all_roms()

        # Update bridge with emulated games list
        emu_scanner = EmulatorScanner()
        emulators = emu_scanner.scan_emulators()
        installed_count = sum(1 for e in emulators if e.get("is_installed"))

        bridge.update_state({
            "emulation_state": {
                "emulators": emulators,
                "installed_count": installed_count,
                "total_supported": len(emulators),
                "rom_paths": rom_scanner.rom_paths,
                "emulated_games_count": len(emulated_games),
            },
            "emulated_games": emulated_games,
        })

        # Merge emulated games into current game_library
        user_id = payload.get("userId") if payload else None
        if not user_id and pipeline and getattr(pipeline, "active_user_id", None):
            user_id = pipeline.active_user_id
        user_id_str = str(user_id) if user_id else "guest"

        with _lib_lock:
            existing = list(library_session.get(user_id_str, []))
            # Remove existing emulated games from library to prevent duplicates
            cleaned = [g for g in existing if not g.get("is_emulated")]
            merged = cleaned + emulated_games
            library_session[user_id_str] = merged
            if user_id_str != "guest":
                guest_existing = list(library_session.get("guest", []))
                guest_cleaned = [g for g in guest_existing if not g.get("is_emulated")]
                library_session["guest"] = guest_cleaned + emulated_games

        bridge.update_state({"game_library": merged})
        logger.info("ROM scan complete: merged %d emulated games into library", len(emulated_games))
    except Exception as e:
        logger.error("Failed to scan ROMs: %s", e, exc_info=True)


# ── Wine & Proton Compatibility Handlers ───────────────────────────────────────

def handle_get_wine_state(payload: dict, pipeline, bridge, config) -> None:
    """Dispatches Wine/Proton runner status and per-game prefix configs to the bridge."""
    try:
        from system.wine_proton_manager import wine_proton_manager
        state = wine_proton_manager.get_state()
        bridge.update_state({"wine_proton_state": state})
        logger.info(
            "Wine & Proton state pushed: %d/%d runners installed, %d game configs",
            state["installed_count"], state["total_supported"], len(state["game_configs"]),
        )
    except Exception as e:
        logger.error("Failed to load Wine/Proton state: %s", e, exc_info=True)
        bridge.update_state({"wine_proton_error": "Unable to load Wine & Proton state."})


def handle_configure_wine_runner(payload: dict, pipeline, bridge, config) -> None:
    """Saves custom executable path or enabled toggle for a Wine/Proton runner."""
    try:
        from system.wine_proton_manager import wine_proton_manager
        runner_id = payload.get("runner_id")
        if not runner_id:
            return
        wine_proton_manager.save_runner_override(
            runner_id=str(runner_id),
            exe_path=payload.get("exe_path"),
            enabled=payload.get("enabled"),
        )
        handle_get_wine_state({}, pipeline, bridge, config)
    except ValueError as ve:
        bridge.update_state({"wine_proton_error": str(ve)})
    except Exception as e:
        logger.error("Failed to configure Wine/Proton runner: %s", e, exc_info=True)
        bridge.update_state({"wine_proton_error": "Unable to save runner configuration."})


def handle_configure_wine_game(payload: dict, pipeline, bridge, config) -> None:
    """Saves per-game runner, DXVK/VKD3D, sync, DLL override, and launch arg settings."""
    try:
        from system.wine_proton_manager import wine_proton_manager
        game_title = str(payload.get("game_title") or "").strip()
        if not game_title:
            bridge.update_state({"wine_proton_error": "Game title is required."})
            return
        updated = wine_proton_manager.set_game_config(
            game_title=game_title,
            runner_id=payload.get("runner_id"),
            exe_path=payload.get("exe_path"),
            dxvk_enabled=payload.get("dxvk_enabled"),
            vkd3d_enabled=payload.get("vkd3d_enabled"),
            dxvk_async=payload.get("dxvk_async"),
            esync=payload.get("esync"),
            fsync=payload.get("fsync"),
            nvapi=payload.get("nvapi"),
            dll_overrides=payload.get("dll_overrides"),
            launch_args=payload.get("launch_args"),
        )
        bridge.update_state({
            "wine_proton_state": wine_proton_manager.get_state(),
            "wine_game_updated": updated,
            "wine_proton_error": None,
        })
    except ValueError as ve:
        bridge.update_state({"wine_proton_error": str(ve)})
    except Exception as e:
        logger.error("Failed to configure Wine game: %s", e, exc_info=True)
        bridge.update_state({"wine_proton_error": "Unable to save game compatibility settings."})


def handle_create_wine_prefix(payload: dict, pipeline, bridge, config) -> None:
    """Creates an isolated WINEPREFIX directory for a game."""
    try:
        from system.wine_proton_manager import wine_proton_manager
        game_title = str(payload.get("game_title") or "").strip()
        if not game_title:
            return
        result = wine_proton_manager.ensure_prefix(game_title)
        bridge.update_state({
            "wine_proton_state": wine_proton_manager.get_state(),
            "wine_prefix_created": result,
            "wine_proton_error": None,
        })
    except Exception as e:
        logger.error("Failed to create Wine prefix: %s", e, exc_info=True)
        bridge.update_state({"wine_proton_error": "Unable to create isolated Wine prefix directory."})


def handle_launch_wine_game(payload: dict, pipeline, bridge, config) -> None:
    """Launches a Windows game via its configured Wine/Proton runner and prefix."""
    try:
        from system.wine_proton_manager import wine_proton_manager
        game_title = str(payload.get("game_title") or "").strip()
        exe_path = payload.get("exe_path")
        if not game_title:
            bridge.update_state({"wine_launch_status": {"success": False, "error": "Game title is required."}})
            return
        result = wine_proton_manager.launch_game(game_title, exe_path=str(exe_path) if exe_path else None)
        bridge.update_state({
            "wine_launch_status": result,
            "wine_proton_state": wine_proton_manager.get_state(),
        })
    except Exception as e:
        logger.error("Failed to launch Wine/Proton game: %s", e, exc_info=True)
        bridge.update_state({"wine_launch_status": {"success": False, "error": "Unable to launch game via Wine/Proton."}})


def handle_diagnose_wine_log(payload: dict, pipeline, bridge, config) -> None:
    """Scans a game's Wine/Proton launch log for missing runtimes and graphics errors."""
    try:
        from system.wine_proton_manager import wine_proton_manager
        game_title = str(payload.get("game_title") or "").strip()
        if not game_title:
            return
        report = wine_proton_manager.diagnose_game_log(game_title)
        bridge.update_state({"wine_diagnostic_report": report})
    except Exception as e:
        logger.error("Failed to diagnose Wine log: %s", e, exc_info=True)
        bridge.update_state({"wine_proton_error": "Unable to scan launch log."})


def handle_delete_wine_game(payload: dict, pipeline, bridge, config) -> None:
    """Removes a saved per-game Wine/Proton compatibility profile."""
    try:
        from system.wine_proton_manager import wine_proton_manager
        game_title = str(payload.get("game_title") or "").strip()
        if not game_title:
            return
        wine_proton_manager.delete_game_config(game_title)
        bridge.update_state({
            "wine_proton_state": wine_proton_manager.get_state(),
            "wine_proton_error": None,
        })
    except Exception as e:
        logger.error("Failed to delete Wine game config: %s", e, exc_info=True)
        bridge.update_state({"wine_proton_error": "Unable to remove game compatibility profile."})


def handle_get_gaming_news(payload: dict, pipeline, bridge, config) -> None:
    """Fetches real-time live gaming news dispatches from top RSS feeds and synchronizes with bridge."""
    import time
    force_refresh = bool(payload.get("forceRefresh", False)) if payload else False

    def _fetch():
        try:
            from system.gaming_news import get_gaming_news
            items = get_gaming_news(force_refresh=force_refresh)
            if bridge:
                bridge.update_state({
                    "gaming_news": items,
                    "gaming_news_updated_at": time.time(),
                })
        except Exception as exc:
            logger.warning("[GamingNews] Failed to fetch news in handler: %s", exc)

    threading.Thread(target=_fetch, name="FetchGamingNewsThread", daemon=True).start()

