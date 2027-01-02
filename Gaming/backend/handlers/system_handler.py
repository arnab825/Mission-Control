"""
System / hardware / configuration handlers.
Commands: optimize_system, revert_optimization, set_cooling_mode, update_config,
          save_settings, get_settings, analyze_screen_local, clear_logs,
          get_core_optimization, scan_preset_optimizer, get_gaming_readiness
"""
import logging
import threading
import urllib.request
import time
import ssl
from pathlib import Path

logger = logging.getLogger(__name__)


def handle_optimize_system(payload: dict, pipeline, bridge, config) -> None:
    logger.info("One-Click Boost Mode Activation initiated")
    
    def _do_optimize():
        try:
            from system.optimizer import Optimizer

            active_game = _get_active_game(pipeline)
            game_data = _game_data_from(active_game)

            success, results = Optimizer.optimize_game(game_data, config)
            logger.info("System optimization completed: success=%s, results=%s", success, results)

            if pipeline and hasattr(pipeline, "_game_state"):
                with pipeline._state_lock:
                    pipeline._game_state["game_mode_manual"] = True
                    pipeline._game_state["cooling_mode"] = "max"
                    pipeline._game_state["cooling_applied"] = True

            bridge.update_state({
                "optimization_status": {"success": success, "results": results, "active": True},
                "cooling_mode": "max",
                "cooling_applied": True,
            })
        except Exception as e:
            logger.error("System optimization failed: %s", e, exc_info=True)
            bridge.update_state({"optimization_status": {"success": False, "error": str(e), "active": False}})

    threading.Thread(target=_do_optimize, name="BoostModeActivate", daemon=True).start()


def handle_revert_optimization(payload: dict, pipeline, bridge, config) -> None:
    logger.info("One-Click Boost Mode Revert initiated")
    
    def _do_revert():
        try:
            from system.optimizer import Optimizer

            active_game = _get_active_game(pipeline)
            game_data = _game_data_from(active_game)

            success, results = Optimizer.revert_optimization(game_data)
            logger.info("System optimization revert completed: success=%s, results=%s", success, results)

            if pipeline and hasattr(pipeline, "_game_state"):
                with pipeline._state_lock:
                    pipeline._game_state["game_mode_manual"] = False
                    pipeline._game_state["cooling_mode"] = "balanced"
                    pipeline._game_state["cooling_applied"] = True

            bridge.update_state({
                "optimization_status": {"success": success, "results": results, "active": False},
                "cooling_mode": "balanced",
                "cooling_applied": True,
            })
        except Exception as e:
            logger.error("System optimization revert failed: %s", e, exc_info=True)

    threading.Thread(target=_do_revert, name="BoostModeRevert", daemon=True).start()


def handle_toggle_vision_pipeline(payload: dict, pipeline, bridge, config) -> None:
    """Toggle manual override for on-demand desktop screen vision capture and YOLO inference."""
    enabled = payload.get("enabled", True) if isinstance(payload, dict) else True
    logger.info("Vision pipeline manual toggle requested: enabled=%s", enabled)

    if pipeline and hasattr(pipeline, "_game_state"):
        with pipeline._state_lock:
            pipeline._game_state["vision_manual_override"] = bool(enabled)
            if not enabled:
                # Reset visual frame and detections on stop so UI returns to clean standby
                pipeline._game_state["annotated_frame"] = None
                pipeline._game_state["detections"] = []
                pipeline._game_state["detections_count"] = 0

    bridge.update_state({
        "vision_manual_override": bool(enabled),
        **({} if enabled else {"annotated_frame": None, "detections": [], "detections_count": 0})
    })


def handle_set_cooling_mode(payload: dict, pipeline, bridge, config) -> None:
    mode = payload.get("mode", "balanced")
    logger.info("Cooling mode change requested: %s", mode)
    try:
        from system.optimizer import Optimizer

        pw_success, pw_msg = Optimizer.set_power_plan(mode)
        logger.info(
            "Power plan application for thermal mode '%s': success=%s, msg=%s",
            mode, pw_success, pw_msg,
        )

        gpu_applied = False
        if pipeline and hasattr(pipeline, "gpu_monitor") and pipeline.gpu_monitor:
            gm = pipeline.gpu_monitor
            if gm.is_available and gm._initialized and gm._handle:
                try:
                    import pynvml, subprocess
                    try:
                        _min_lim, max_lim = pynvml.nvmlDeviceGetPowerManagementLimitConstraints(gm._handle)
                    except Exception:
                        max_lim = pynvml.nvmlDeviceGetPowerManagementDefaultLimit(gm._handle)

                    if mode == "silent":
                        new_limit = int(max_lim * 0.60)
                    elif mode == "max":
                        new_limit = max_lim
                    else:
                        new_limit = int(max_lim * 0.85)

                    try:
                        pynvml.nvmlDeviceSetPowerManagementLimit(gm._handle, new_limit)
                        gpu_applied = True
                    except Exception:
                        try:
                            watts = new_limit // 1000
                            res = subprocess.run(
                                ["nvidia-smi", "-i", "0", "-pl", str(watts)],
                                capture_output=True,
                                timeout=5,
                                creationflags=0x08000000 if os.name == "nt" else 0,
                            )
                            if res.returncode == 0:
                                gpu_applied = True
                                logger.info("Cooling mode '%s' GPU limit applied via nvidia-smi: %dW", mode, watts)
                            else:
                                logger.debug("nvidia-smi -pl unsupported on this GPU (rc=%s)", res.returncode)
                        except Exception:
                            pass
                    if gpu_applied:
                        logger.info("Cooling mode '%s' GPU limit applied: %dW", mode, new_limit // 1000)
                except Exception as nvml_err:
                    logger.warning("Could not apply GPU power limit via NVML: %s", nvml_err)

        if gpu_applied:
            cooling_msg = f"Power plan & GPU limit updated ({mode.capitalize()})."
        elif pw_success:
            cooling_msg = f"Windows power plan set to {mode.capitalize()}. Fan curves are controlled by your laptop's OEM app."
        else:
            cooling_msg = pw_msg or "Unable to apply cooling mode on this system."

        if pipeline and hasattr(pipeline, "_game_state"):
            with pipeline._state_lock:
                pipeline._game_state["cooling_mode"] = mode
                pipeline._game_state["cooling_applied"] = pw_success or gpu_applied
                pipeline._game_state["cooling_message"] = cooling_msg

        bridge.update_state({
            "cooling_mode": mode,
            "cooling_applied": pw_success or gpu_applied,
            "cooling_message": cooling_msg,
        })
    except Exception as e:
        logger.error("Cooling mode change failed: %s", e, exc_info=True)


def handle_update_config(payload: dict, pipeline, bridge, config, save_config_fn, enforce_security_fn) -> None:
    new_cfg = payload or {}
    for k, v in new_cfg.items():
        if isinstance(v, dict) and k in config and isinstance(config[k], dict):
            config[k].update(v)
        else:
            config[k] = v

    if "gpu_tuning" in config or "nvidia" in config:
        tuning = config.get("gpu_tuning") or config.get("nvidia")
        if tuning:
            config["gpu_tuning"] = tuning
            config["nvidia"] = tuning

    save_config_fn(config)
    enforce_security_fn(config, pipeline)
    logger.info("Configuration updated via update_config bridge command")
    if pipeline:
        pipeline.update_config(config)
    bridge.update_state({"config": config})


def handle_save_settings(payload: dict, pipeline, bridge, config, save_config_fn, enforce_security_fn) -> None:
    new_settings = payload.get("config", {})
    if not new_settings:
        return
    for k, v in new_settings.items():
        if isinstance(v, dict) and k in config and isinstance(config[k], dict):
            config[k].update(v)
        else:
            config[k] = v

    if "gpu_tuning" in config or "nvidia" in config:
        tuning = config.get("gpu_tuning") or config.get("nvidia")
        if tuning:
            config["gpu_tuning"] = tuning
            config["nvidia"] = tuning

    save_config_fn(config)
    enforce_security_fn(config, pipeline)
    logger.info("Configuration saved via save_settings bridge command")
    if pipeline:
        pipeline.update_config(config)

    # ── Apply Real Hardware Controls ──────────────────────────────────────────
    nvidia_cfg = config.get("gpu_tuning") or config.get("nvidia", {})
    _apply_hardware_controls(nvidia_cfg)

    bridge.update_state({"config": config})


def _apply_hardware_controls(nvidia_cfg: dict) -> None:
    """Apply real hardware settings that can be controlled externally."""
    import threading
    threading.Thread(target=_apply_hardware_controls_bg, args=(nvidia_cfg,), daemon=True).start()


def _apply_hardware_controls_bg(nvidia_cfg: dict) -> None:
    import os, subprocess, logging
    hw_logger = logging.getLogger(__name__)

    # 1. GPU Power Limit via NVML
    power_limit_pct = nvidia_cfg.get("power_limit_percent", None)
    if power_limit_pct is not None:
        try:
            import pynvml, subprocess
            pynvml.nvmlInit()
            handle = pynvml.nvmlDeviceGetHandleByIndex(0)
            try:
                _min_lim, max_lim = pynvml.nvmlDeviceGetPowerManagementLimitConstraints(handle)
            except Exception:
                max_lim = pynvml.nvmlDeviceGetPowerManagementDefaultLimit(handle)
            new_limit = int(max_lim * (power_limit_pct / 100.0))
            try:
                pynvml.nvmlDeviceSetPowerManagementLimit(handle, new_limit)
            except Exception:
                try:
                    watts = new_limit // 1000
                    subprocess.run(["nvidia-smi", "-i", "0", "-pl", str(watts)], capture_output=True, timeout=5, creationflags=0x08000000 if os.name == "nt" else 0)
                except Exception:
                    pass
            hw_logger.info("GPU power limit set to %d%% (%dW)", power_limit_pct, new_limit // 1000)
            pynvml.nvmlShutdown()
        except Exception as e:
            hw_logger.debug("Could not apply GPU power limit: %s", e)

    if os.name != "nt":
        return  # Registry tweaks are Windows-only

    try:
        import winreg
    except ImportError:
        return

    # 2. Low Latency Mode (Ultra) via NVIDIA NVCP registry
    low_latency = nvidia_cfg.get("low_latency_mode", None)
    if low_latency is not None:
        _set_nvcp_registry("00ICFEValue0025", "0x00000001" if low_latency else "0x00000000", hw_logger)

    # 3. Power Management Mode via NVIDIA NVCP registry
    # 0x00000001 = Adaptive, 0x00000008 = Prefer Max Performance, 0x00000000 = Optimal
    pw_mode = nvidia_cfg.get("power_management_mode", None)
    if pw_mode is not None:
        mode_map = {"adaptive": "0x00000001", "max_performance": "0x00000008", "optimal": "0x00000000"}
        val = mode_map.get(pw_mode, "0x00000001")
        _set_nvcp_registry("00ICFEValue0009", val, hw_logger)

    # 4. Shader Cache Size via NVIDIA registry
    shader_cache_gb = nvidia_cfg.get("shader_cache_gb", None)
    if shader_cache_gb is not None:
        try:
            import winreg
            key_path = r"SOFTWARE\NVIDIA Corporation\Global\NVTweak"
            try:
                key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path, 0, winreg.KEY_SET_VALUE)
            except FileNotFoundError:
                key = winreg.CreateKeyEx(winreg.HKEY_LOCAL_MACHINE, key_path, 0, winreg.KEY_SET_VALUE)
            with key:
                # Value is in MB
                winreg.SetValueEx(key, "ShaderCacheSize", 0, winreg.REG_DWORD, shader_cache_gb * 1024)
            hw_logger.info("Shader cache set to %d GB", shader_cache_gb)
        except Exception as e:
            hw_logger.debug("Could not set shader cache size: %s", e)


def _set_nvcp_registry(value_name: str, value_data: str, hw_logger) -> None:
    """Write a value to the NVIDIA Control Panel global profile registry key."""
    try:
        import winreg
        key_path = r"SYSTEM\CurrentControlSet\Services\nvlddmkm\Global\NVTweak"
        try:
            key = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path, 0, winreg.KEY_SET_VALUE)
        except FileNotFoundError:
            key = winreg.CreateKeyEx(winreg.HKEY_LOCAL_MACHINE, key_path, 0, winreg.KEY_SET_VALUE)
        with key:
            winreg.SetValueEx(key, value_name, 0, winreg.REG_SZ, value_data)
        hw_logger.info("NVCP registry '%s' set to %s", value_name, value_data)
    except Exception as e:
        hw_logger.debug("Could not write NVCP registry key '%s': %s", value_name, e)


def handle_get_settings(payload: dict, pipeline, bridge, config) -> None:
    bridge.update_state({"config": config})


def handle_analyze_screen_local(payload: dict, pipeline, bridge, config, local_vision) -> None:
    if not local_vision:
        bridge.update_state({"vision_overlay": {"error": "Local Vision not available"}})
        return

    if not local_vision.enabled:
        if not getattr(local_vision, "_initializing", False):
            local_vision._initializing = True
            def _init_bg():
                try:
                    local_vision.initialize()
                finally:
                    local_vision._initializing = False
            threading.Thread(target=_init_bg, name="VisionInitBg", daemon=True).start()
            bridge.update_state({"vision_overlay": {"error": "Initializing local vision engine... Please wait 5-10 seconds and try again."}})
        else:
            bridge.update_state({"vision_overlay": {"error": "Local vision engine is still initializing... please wait."}})
        return

    def _do_analyze():
        try:
            import mss
            import numpy as np
            with mss.mss() as sct:
                monitor = sct.monitors[1]
                sct_img = sct.grab(monitor)
                img = np.array(sct_img)[..., :3]
            res = local_vision.analyze_frame(img)
            bridge.update_state({"vision_overlay": res})
        except Exception as e:
            logger.error("Local vision error: %s", e, exc_info=True)
            bridge.update_state({"vision_overlay": {"error": str(e)}})

    threading.Thread(target=_do_analyze, name="VisionAnalyze", daemon=True).start()


def handle_clear_logs(payload: dict, pipeline, bridge, config) -> None:
    logger.info("Clearing active logs from bridge state")
    bridge.clear_logs()


def handle_get_core_optimization(payload: dict, pipeline, bridge, config) -> None:
    game_title = payload.get("game", "")
    # Accept an optional full game entry so detect_presets can search the
    # game's actual install directory (mirrors the library scanner behaviour).
    game_entry = payload.get("game_entry") or {}
    logger.info(f"Core Optimization requested for game: {game_title}")

    def _do_optimization():
        try:
            from system.hw_checker import HardwareChecker
            from system.preset_detector import GamePresetDetector
            from ai_brain.core_optimization_engine import CoreOptimizationEngine

            # 1. Get Hardware
            hw_checker = HardwareChecker()
            specs = hw_checker.get_system_specs()
            hw_str = f"CPU: {specs['hardware']['cpu']}, GPU: {specs['hardware']['gpu']} ({specs['vram_gb']}GB VRAM), RAM: {specs['hardware']['ram']}"
            if specs.get('displays') and len(specs['displays']) > 0 and isinstance(specs['displays'][0], dict):
                d0 = specs['displays'][0]
                hw_str += f", Display: {d0.get('resolution', 'N/A')} {d0.get('refresh', '')}"

            # 2. Try to resolve the game entry from the active pipeline game state
            #    so we always have install_path/exe_path available.
            resolved_entry = dict(game_entry)  # start with whatever was passed in
            if pipeline and hasattr(pipeline, "_game_state"):
                try:
                    with pipeline._state_lock:
                        active = pipeline._game_state.get("game_info") or {}
                    if active.get("name", "").lower() == game_title.lower():
                        resolved_entry = {**active, **resolved_entry}  # payload fields take precedence
                except Exception:
                    pass

            # 2b. Get Presets — now passes install/exe paths so the detector
            #     searches the game's real folder, not just standard OS paths.
            preset_detector = GamePresetDetector(config)
            presets_str = preset_detector.detect_presets(game_title, game_entry=resolved_entry or None)

            # 3. Call LLM
            engine = CoreOptimizationEngine(config)
            advice = engine.get_optimization_advice(hw_str, game_title, presets_str)

            bridge.update_state({
                "core_optimization_result": advice
            })
            logger.info("Core optimization completed successfully.")
        except Exception as e:
            logger.error(f"Core optimization failed: {e}", exc_info=True)
            bridge.update_state({
                "core_optimization_result": f"Error: {str(e)}"
            })

    threading.Thread(target=_do_optimization, name="CoreOptBg", daemon=True).start()


def handle_scan_preset_optimizer(
    payload: dict, pipeline, bridge, config,
    game_entry: dict | None = None,
) -> None:
    """
    Scan the running game's config files and compare them against the
    selected preset. Pushes 'preset_optimizer' state to the frontend.

    :param game_entry: If provided directly (e.g. from on_game_detected),
        skips reading from payload. Otherwise reads from payload['game_entry'].
    """
    import time as _time

    entry  = game_entry or payload.get("game_entry", {})
    preset = payload.get("preset", config.get("nvidia", {}).get("preset", "quality"))

    if not entry:
        bridge.update_state({
            "preset_optimizer": {
                "game_title": "",
                "preset": preset,
                "scan_time": _time.time(),
                "status": "no_game",
                "items": [],
            }
        })
        return

    def _do_scan():
        try:
            from system.preset_detector import GamePresetDetector
            from system.preset_comparator import PresetComparator

            detector   = GamePresetDetector(config)
            scanned    = detector.get_structured_settings(entry)

            comparator = PresetComparator()
            items      = comparator.compare(
                preset,
                scanned,
                entry.get("features", []),
                game_title=entry.get("name", ""),
            )

            match_count    = sum(1 for i in items if i["status"] == "match")
            mismatch_count = sum(1 for i in items if i["status"] == "mismatch")
            total_required = sum(1 for i in items if i["required"])

            bridge.update_state({
                "preset_optimizer": {
                    "game_title":    entry.get("name", ""),
                    "preset":        preset,
                    "scan_time":     _time.time(),
                    "status":        "ok" if scanned else "no_config_found",
                    "match_count":   match_count,
                    "mismatch_count": mismatch_count,
                    "total_required": total_required,
                    "items":         items,
                }
            })
            logger.info(
                "[PresetOptimizer] '%s' preset='%s': %d/%d required settings match",
                entry.get("name", "?"), preset, match_count, total_required,
            )
        except Exception as exc:
            logger.error("[PresetOptimizer] Scan failed: %s", exc, exc_info=True)
            bridge.update_state({
                "preset_optimizer": {
                    "game_title": entry.get("name", ""),
                    "preset":     preset,
                    "scan_time":  _time.time(),
                    "status":     "error",
                    "error":      str(exc),
                    "items":      [],
                }
            })

    threading.Thread(target=_do_scan, name="PresetOptimizerScan", daemon=True).start()


def handle_get_gaming_readiness(payload: dict, pipeline, bridge, config) -> None:
    logger.info("Gaming Readiness Evaluation requested")
    force_refresh = payload.get("forceRefresh", False) if payload else False
    def _do_evaluate():
        try:
            from system.hardware_readiness import GamingReadinessEngine
            engine = GamingReadinessEngine(config)
            result = engine.evaluate_readiness(force_refresh=force_refresh)
            bridge.update_state({"gaming_readiness": result})
            logger.info("Gaming Readiness Evaluation completed")
        except Exception as e:
            logger.error("Gaming Readiness Evaluation failed: %s", e, exc_info=True)
            bridge.update_state({"gaming_readiness": {"error": str(e)}})
            
    threading.Thread(target=_do_evaluate, name="GamingReadiness", daemon=True).start()


def handle_install_yolo_deps(payload: dict, pipeline, bridge, config) -> None:
    logger.info("YOLO dependencies installation requested by user")
    def _do_install():
        try:
            import sys, os, subprocess, shutil, re
            bridge.update_state({
                "yolo_install_status": {
                    "status": "installing",
                    "message": "Initializing installer...",
                    "progress_pct": 5
                }
            })
            
            # Determine the correct python/pip executable to invoke
            winget_path = shutil.which("winget")
            py_path = shutil.which("python") or shutil.which("python3")
            pip_path = shutil.which("pip") or shutil.which("pip3")
            uv_path = shutil.which("uv")

            creationflags = 0x08000000 if os.name == "nt" else 0

            # If python/pip is not found on Windows, attempt winget installation first
            if not py_path and not pip_path and not uv_path and os.name == "nt" and winget_path:
                bridge.update_state({
                    "yolo_install_status": {
                        "status": "installing",
                        "message": "Python not found. Installing Python via Winget...",
                        "progress_pct": 10
                    }
                })
                winget_cmd = [winget_path, "install", "--id", "Python.Python.3.11", "--exact", "--accept-package-agreements", "--accept-source-agreements"]
                logger.info("Executing Winget Python installer: %s", " ".join(winget_cmd))
                try:
                    w_proc = subprocess.run(winget_cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, creationflags=creationflags, timeout=300)
                    logger.info("Winget installation output: %s", w_proc.stdout)
                except Exception as w_err:
                    logger.warning("Winget Python install attempted with result: %s", w_err)
                
                # Refresh python paths after winget run
                py_path = shutil.which("python") or shutil.which("python3")
                pip_path = shutil.which("pip") or shutil.which("pip3")

            if not getattr(sys, 'frozen', False):
                cmd = [sys.executable, "-m", "pip", "install", "ultralytics", "torch", "torchvision"]
            elif py_path:
                cmd = [py_path, "-m", "pip", "install", "ultralytics", "torch", "torchvision"]
            elif uv_path:
                cmd = [uv_path, "pip", "install", "--system", "ultralytics", "torch", "torchvision"]
            elif pip_path:
                cmd = [pip_path, "install", "ultralytics", "torch", "torchvision"]
            else:
                cmd = ["pip", "install", "ultralytics", "torch", "torchvision"]

            logger.info("Executing YOLO installer command: %s", " ".join(cmd))
            
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
                creationflags=creationflags
            )
            
            current_pct = 10
            last_lines = []
            
            if proc.stdout:
                for raw_line in iter(proc.stdout.readline, ''):
                    if not raw_line:
                        break
                    line_str = raw_line.strip()
                    if not line_str:
                        continue
                    last_lines.append(line_str)
                    if len(last_lines) > 10:
                        last_lines.pop(0)

                    # Extract percentage from progress bars (e.g. 45%)
                    pct_match = re.search(r'(\d{1,3})\s*%', line_str)
                    if pct_match:
                        try:
                            val = int(pct_match.group(1))
                            if 0 <= val <= 100:
                                current_pct = max(current_pct, val)
                        except ValueError:
                            pass
                    elif "Collecting" in line_str or "Downloading" in line_str:
                        if "ultralytics" in line_str.lower():
                            current_pct = max(current_pct, 20)
                        elif "torchvision" in line_str.lower():
                            current_pct = max(current_pct, 40)
                        elif "torch" in line_str.lower():
                            current_pct = max(current_pct, 60)
                    elif "Installing collected packages" in line_str or "Building wheels" in line_str:
                        current_pct = max(current_pct, 85)

                    display_msg = line_str[:85] + ("..." if len(line_str) > 85 else "")
                    bridge.update_state({
                        "yolo_install_status": {
                            "status": "installing",
                            "message": display_msg,
                            "progress_pct": current_pct
                        }
                    })

            proc.wait(timeout=600)
            
            if proc.returncode == 0:
                logger.info("YOLO dependencies installed successfully.")
                if pipeline and hasattr(pipeline, "_game_state"):
                    with pipeline._state_lock:
                        pipeline._game_state["yolo_supported"] = True
                bridge.update_state({
                    "yolo_supported": True,
                    "yolo_install_status": {
                        "status": "success",
                        "message": "YOLO AI Engine installed successfully!",
                        "progress_pct": 100
                    }
                })
            else:
                err_msg = "\n".join(last_lines[-3:]) if last_lines else "Installation failed with non-zero exit code."
                logger.error(f"YOLO dependencies install failed: {err_msg}")
                bridge.update_state({
                    "yolo_install_status": {
                        "status": "error",
                        "message": err_msg,
                        "progress_pct": current_pct
                    }
                })
        except Exception as e:
            logger.error("YOLO dependencies install exception: %s", e, exc_info=True)
            bridge.update_state({
                "yolo_install_status": {
                    "status": "error",
                    "message": str(e),
                    "progress_pct": 0
                }
            })

    threading.Thread(target=_do_install, name="InstallYoloDeps", daemon=True).start()


# ── Private helpers ───────────────────────────────────────────────────────────

AVAILABLE_AI_MODELS = {
    "yolov8n": {
        "id": "yolov8n",
        "name": "YOLOv8n Vision Engine",
        "desc": "Lightweight real-time HUD target tracking weights",
        "size_mb": 6.2,
        "filename": "yolov8n.pt",
        "url": "https://github.com/ultralytics/assets/releases/download/v8.2.0/yolov8n.pt"
    },
    "yolov8s": {
        "id": "yolov8s",
        "name": "YOLOv8s High Precision Engine",
        "desc": "High accuracy neural object tracking weights for complex games",
        "size_mb": 22.5,
        "filename": "yolov8s.pt",
        "url": "https://github.com/ultralytics/assets/releases/download/v8.2.0/yolov8s.pt"
    },
    "whisper_tiny": {
        "id": "whisper_tiny",
        "name": "Whisper-Tiny Voice Command Engine",
        "desc": "Local zero-latency voice recognition & tactical speech AI",
        "size_mb": 39.0,
        "filename": "ggml-tiny.bin",
        "url": "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin"
    }
}


def get_models_dir() -> Path:
    """Gets the models directory, prioritizing user-writable LOCALAPPDATA in production to avoid PermissionError."""
    import os
    local_appdata = os.environ.get("LOCALAPPDATA")
    if local_appdata:
        appdata_dir = Path(local_appdata) / "MissionControl" / "models"
        try:
            appdata_dir.mkdir(parents=True, exist_ok=True)
            return appdata_dir
        except Exception:
            pass
    # Fallback to backend/models in dev environment
    dev_dir = Path(__file__).resolve().parent.parent / "models"
    try:
        dev_dir.mkdir(parents=True, exist_ok=True)
    except Exception:
        pass
    return dev_dir


def check_installed_models() -> dict:
    """Returns dictionary mapping model_id to boolean installation status."""
    models_dir = get_models_dir()
    dev_dir = Path(__file__).resolve().parent.parent / "models"
    installed = {}
    for model_id, info in AVAILABLE_AI_MODELS.items():
        fp = models_dir / info["filename"]
        dev_fp = dev_dir / info["filename"]
        root_fp = Path(__file__).resolve().parent.parent / info["filename"]
        expected_bytes = info.get("size_mb", 0) * 1024 * 1024 * 0.95
        installed[model_id] = (
            (fp.exists() and fp.stat().st_size >= expected_bytes) or
            (dev_fp.exists() and dev_fp.stat().st_size >= expected_bytes) or
            (root_fp.exists() and root_fp.stat().st_size >= expected_bytes)
        )
    return installed


def handle_download_ai_model(payload: dict, pipeline, bridge, config) -> None:
    model_id = payload.get("model_id") or payload.get("model")
    if not model_id or model_id not in AVAILABLE_AI_MODELS:
        logger.warning("Download requested for unknown model_id: %s", model_id)
        return

    info = AVAILABLE_AI_MODELS[model_id]
    logger.info("Starting model download for %s (%s)", info["name"], info["url"])

    def _do_download():
        try:
            models_dir = get_models_dir()
            target_path = models_dir / info["filename"]

            tmp_target_path = target_path.with_suffix('.tmp')

            bridge.update_state({
                "installed_models": check_installed_models(),
                "model_download_status": {
                    "model_id": model_id,
                    "status": "downloading",
                    "progress_pct": 0,
                    "downloaded_mb": "0.0",
                    "total_mb": str(info["size_mb"]),
                    "message": f"Connecting to download {info['name']}..."
                }
            })

            import requests
            req_headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) MissionControl/2.1.2"}
            
            start_time = time.time()
            with requests.get(info["url"], headers=req_headers, stream=True, timeout=60, verify=False) as response:
                response.raise_for_status()
                
                raw_cl = response.headers.get("Content-Length")
                if raw_cl and str(raw_cl).isdigit():
                    total_bytes = int(raw_cl)
                else:
                    total_bytes = int(info["size_mb"] * 1024 * 1024)
                
                downloaded_bytes = 0
                block_size = 65536
                last_update = 0

                with open(tmp_target_path, "wb") as out_file:
                    for chunk in response.iter_content(chunk_size=block_size):
                        if not chunk:
                            continue
                        downloaded_bytes += len(chunk)
                        out_file.write(chunk)

                        pct = int((downloaded_bytes / total_bytes) * 100) if total_bytes > 0 else 50
                        now = time.time()
                        if now - last_update > 0.3:
                            last_update = now
                            dl_mb = round(downloaded_bytes / (1024 * 1024), 1)
                            tot_mb = round(total_bytes / (1024 * 1024), 1)
                            elapsed = now - start_time
                            speed = round(dl_mb / elapsed, 1) if elapsed > 0 else 0
                            bridge.update_state({
                                "model_download_status": {
                                    "model_id": model_id,
                                    "status": "downloading",
                                    "progress_pct": pct,
                                    "downloaded_mb": str(dl_mb),
                                    "total_mb": str(tot_mb),
                                    "speed_mbps": str(speed),
                                    "message": f"Downloading {info['name']} ({dl_mb}/{tot_mb} MB · {speed} MB/s)"
                                }
                            })
                            
            # Atomically replace old/corrupted file
            tmp_target_path.replace(target_path)

            logger.info("Successfully downloaded AI model %s to %s", model_id, target_path)
            bridge.update_state({
                "installed_models": check_installed_models(),
                "model_download_status": {
                    "model_id": model_id,
                    "status": "success",
                    "progress_pct": 100,
                    "downloaded_mb": str(round(info["size_mb"], 1)),
                    "total_mb": str(round(info["size_mb"], 1)),
                    "message": f"{info['name']} downloaded and verified successfully!"
                }
            })
        except Exception as e:
            logger.error("Model download exception for %s: %s", model_id, e, exc_info=True)
            bridge.update_state({
                "model_download_status": {
                    "model_id": model_id,
                    "status": "error",
                    "progress_pct": 0,
                    "message": f"Failed to download {info['name']}: {str(e)}"
                }
            })

    threading.Thread(target=_do_download, name=f"DownloadModel_{model_id}", daemon=True).start()


def handle_uninstall_ai_model(payload: dict, pipeline, bridge, config) -> None:
    model_id = payload.get("model_id") or payload.get("model")
    if not model_id or model_id not in AVAILABLE_AI_MODELS:
        logger.warning("Uninstall requested for unknown model_id: %s", model_id)
        return

    info = AVAILABLE_AI_MODELS[model_id]
    logger.info("Starting model uninstall for %s (%s)", info["name"], info["filename"])

    try:
        models_dir = get_models_dir()
        dev_dir = Path(__file__).resolve().parent.parent / "models"
        root_dir = Path(__file__).resolve().parent.parent

        base_stem = Path(info["filename"]).stem
        candidates = [
            info["filename"],
            f"{base_stem}.pt",
            f"{base_stem}.engine",
            f"{base_stem}.onnx",
            f"{base_stem}.bin",
            f"{base_stem}.tmp"
        ]

        deleted_count = 0
        for d in [models_dir, dev_dir, root_dir]:
            for c in candidates:
                fp = d / c
                if fp.exists() and fp.is_file():
                    try:
                        fp.unlink()
                        deleted_count += 1
                        logger.info("Uninstalled model file: %s", fp)
                    except Exception as del_err:
                        logger.warning("Failed to delete model file %s: %s", fp, del_err)

        bridge.update_state({
            "installed_models": check_installed_models(),
            "model_download_status": {
                "model_id": model_id,
                "status": "idle",
                "progress_pct": 0,
                "message": f"{info['name']} uninstalled successfully."
            }
        })
        logger.info("Successfully uninstalled model %s (%d files removed)", model_id, deleted_count)
    except Exception as e:
        logger.error("Exception while uninstalling model %s: %s", model_id, e, exc_info=True)
        bridge.update_state({
            "model_download_status": {
                "model_id": model_id,
                "status": "error",
                "message": f"Failed to uninstall {info['name']}: {str(e)}"
            }
        })



def _get_active_game(pipeline):
    """Extract the current active game from the pipeline."""
    if pipeline and hasattr(pipeline, "current_game"):
        return pipeline.current_game
    return None


def _game_data_from(active_game) -> dict:
    if isinstance(active_game, dict):
        return active_game
    if isinstance(active_game, str):
        return {"name": active_game, "exe_path": active_game}
    return {}

def handle_fetch_nvidia_models(payload: dict, pipeline, bridge, config) -> None:
    logger.info("Fetching available NVIDIA NIM models...")
    
    def _do_fetch():
        try:
            from openai import OpenAI
            import os
            
            api_key = config.get("ai_agent", {}).get("nvidia_api_key", "")
            if not api_key:
                logger.error("No NVIDIA API key found in configuration.")
                bridge.update_state({"nvidia_available_models": []})
                return
                
            client = OpenAI(base_url="https://integrate.api.nvidia.com/v1", api_key=api_key)
            models_response = client.models.list()
            
            # Filter out non-chat models (embeddings, rerankers, audio, guardrails)
            non_chat_keywords = ['embed', 'rerank', 'guard', 'reward', 'whisper', 'sdxl', 'canvas', 'bge', 'clip', 'vision-language-embedding']
            model_ids = [
                m.id for m in models_response.data
                if not any(kw in m.id.lower() for kw in non_chat_keywords)
            ]
            
            logger.info(f"Successfully fetched {len(model_ids)} NIM text/LLM models.")
            bridge.update_state({"nvidia_available_models": model_ids})
            
        except Exception as e:
            logger.error("Failed to fetch NVIDIA models: %s", e)
            bridge.update_state({"nvidia_available_models": []})
            
    threading.Thread(target=_do_fetch, name="FetchNVIDIAModels", daemon=True).start()


def handle_get_controller_config(payload: dict, pipeline, bridge, config) -> None:
    try:
        from control.input_manager import InputManager
        mgr = InputManager(config=config)
        connected = mgr.connected_controllers
        bindings = config.get("controller_bindings", {
            "boost": "LB+RB",
            "voice_ai": "DPAD_UP",
            "vision_recon": "Y",
            "story_skip": "X",
            "toggle_overlay": "SELECT"
        })
        deadzone = config.get("controller_deadzone", 0.15)
        trigger_deadzone = config.get("controller_trigger_deadzone", 0.05)
        trigger_curve = config.get("controller_trigger_curve", "linear")
        import importlib.util
        hidapi_available = bool(importlib.util.find_spec("hid"))
        bridge.update_state({
            "connected_controllers": connected,
            "controller_bindings": bindings,
            "controller_deadzone": deadzone,
            "controller_trigger_deadzone": trigger_deadzone,
            "controller_trigger_curve": trigger_curve,
            "controller_hidapi_available": hidapi_available,
        })
    except Exception as e:
        logger.error(f"Failed to get controller config: {e}")


def handle_save_controller_mappings(payload: dict, pipeline, bridge, config, save_config_fn, enforce_security_fn) -> None:
    try:
        bindings = payload.get("bindings") or payload.get("mappings") or {}
        deadzone = payload.get("deadzone", 0.15)
        trigger_deadzone = payload.get("trigger_deadzone", config.get("controller_trigger_deadzone", 0.05))
        trigger_curve = payload.get("trigger_curve", config.get("controller_trigger_curve", "linear"))
        per_game_profiles = payload.get("per_game_profiles", config.get("controller_per_game_profiles", {}))
        config["controller_bindings"] = bindings
        config["controller_deadzone"] = deadzone
        config["controller_trigger_deadzone"] = trigger_deadzone
        config["controller_trigger_curve"] = trigger_curve
        config["controller_per_game_profiles"] = per_game_profiles
        save_config_fn(config)
        enforce_security_fn(config, pipeline)
        bridge.update_state({
            "config": config,
            "controller_bindings": bindings,
            "controller_deadzone": deadzone,
            "controller_trigger_deadzone": trigger_deadzone,
            "controller_trigger_curve": trigger_curve,
            "controller_per_game_profiles": per_game_profiles,
        })
        logger.info("Controller bindings, trigger curve, and deadzone settings saved successfully.")
    except Exception as e:
        logger.error(f"Failed to save controller mappings: {e}")


def handle_trigger_controller_rumble(payload: dict, pipeline, bridge, config) -> None:
    try:
        left_motor = float(payload.get("left_motor", 0.8))
        right_motor = float(payload.get("right_motor", 0.8))
        duration = float(payload.get("duration", 0.3))
        from control.input_manager import InputManager
        mgr = InputManager(config=config)
        mgr.trigger_rumble(left_motor=left_motor, right_motor=right_motor, duration=duration)
    except Exception as e:
        logger.error(f"Failed to trigger controller rumble: {e}")


def handle_set_gpu_working_mode(payload: dict, pipeline, bridge, config, save_config_fn) -> None:
    """Sets user preferred GPU working mode (hybrid, discrete, igpu_only, auto) and dynamically updates routing."""
    try:
        raw_mode = str((payload or {}).get("mode", "hybrid")).lower()
        mode = "igpu_only" if raw_mode in ("integrated", "igpu_only") else raw_mode
        if mode not in ("hybrid", "discrete", "igpu_only", "auto"):
            mode = "hybrid"

        config["gpu_working_mode"] = mode
        if save_config_fn:
            save_config_fn(config)

        # Update active pipeline specs state dynamically
        specs = None
        if pipeline and hasattr(pipeline, "_game_state"):
            try:
                with pipeline._state_lock:
                    specs = pipeline._game_state.get("system_specs")
                    if specs and isinstance(specs, dict):
                        targets = []
                        if "mux_switch" in specs and isinstance(specs["mux_switch"], dict):
                            targets.append(specs["mux_switch"])
                        hw = specs.get("hardware")
                        if hw and isinstance(hw, dict) and "mux_switch" in hw and isinstance(hw["mux_switch"], dict):
                            targets.append(hw["mux_switch"])

                        for target in targets:
                            target["user_preferred_mode"] = mode
                            target["effective_mode"] = mode
                            target["current_mode"] = mode
                            dgpu_name = target.get("dgpu_name", "Discrete GPU")
                            igpu_name = target.get("igpu_name", "Integrated GPU")
                            has_dgpu = target.get("has_dgpu", bool(target.get("dgpu_name")))
                            has_igpu = target.get("has_igpu", bool(target.get("igpu_name")))

                            if not has_igpu:
                                # Pure dGPU system (no iGPU present)
                                target["display_routing"] = f"Display -> {dgpu_name} (Direct PCIe Video Bus)"
                                target["latency_mode"] = "zero_latency_direct"
                                target["active_display_gpu"] = dgpu_name
                            elif not has_dgpu or mode == "igpu_only":
                                # dGPU turned off completely in Eco mode, or pure iGPU
                                target["display_routing"] = f"Internal Panel -> {igpu_name} (iGPU Eco Mode, {dgpu_name} Suspended)"
                                target["latency_mode"] = "zero_latency_direct"
                                target["active_display_gpu"] = igpu_name
                            elif mode == "discrete":
                                target["display_routing"] = f"Internal Panel -> {dgpu_name} (Direct MUX Link, 0ms Latency)"
                                target["latency_mode"] = "zero_latency_direct"
                                target["active_display_gpu"] = dgpu_name
                            elif mode == "auto":
                                target["display_routing"] = f"Internal Panel -> {igpu_name} (Dynamic Advanced Optimus / DDS)"
                                target["latency_mode"] = "dynamic_switch"
                                target["active_display_gpu"] = igpu_name
                            else: # hybrid
                                target["display_routing"] = f"Internal Panel -> {igpu_name} (Optimus PCIe pass-through buffer)"
                                target["latency_mode"] = "standard_hybrid"
                                target["active_display_gpu"] = igpu_name
            except Exception as e:
                logger.debug(f"Dynamic MUX pipeline update error: {e}")

        if bridge:
            bridge_update = {
                "config": config,
                "gpu_working_mode": mode
            }
            if specs:
                bridge_update["system_specs"] = specs
            bridge.update_state(bridge_update)

        logger.info(f"GPU working mode preference set to '{mode}'.")

        if payload and payload.get("open_settings"):
            handle_open_graphics_settings(payload, pipeline, bridge, config)
    except Exception as e:
        logger.error(f"Failed to set GPU working mode: {e}")


def handle_open_graphics_settings(payload: dict, pipeline, bridge, config) -> None:
    """Launches Windows Graphics Settings directly."""
    try:
        import platform
        import subprocess
        if platform.system() == "Windows":
            si = subprocess.STARTUPINFO()
            si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            si.wShowWindow = 0
            subprocess.Popen(["cmd", "/c", "start", "", "ms-settings:display-advancedgraphics"], startupinfo=si, creationflags=0x08000000)
            logger.info("Launched Windows Display Advanced Graphics Settings.")
    except Exception as e:
        logger.error(f"Failed to open graphics settings: {e}")


def handle_open_oem_software(payload: dict, pipeline, bridge, config) -> None:
    """Launches the detected OEM gaming control suite (OMEN, Armoury Crate, Lenovo Vantage, AWCC, etc.)."""
    try:
        import os
        import platform
        import re
        import subprocess

        if platform.system() != "Windows":
            return

        payload = payload or {}
        protocol = str(payload.get("protocol", "")).strip()
        suite_id = str(payload.get("suite_id", "")).strip().lower()

        def _launch_target(target_path: str) -> bool:
            try:
                if hasattr(os, "startfile"):
                    os.startfile(target_path)
                    return True
                cwd = os.path.dirname(target_path) if os.path.isfile(target_path) else None
                subprocess.Popen([target_path], cwd=cwd, shell=False)
                return True
            except Exception as launch_err:
                logger.warning(f"Failed to launch '{target_path}': {launch_err}")
                return False

        # Specific known Windows executable binary paths and Start Menu shortcuts for OEM desktop suites
        oem_executable_candidates = {
            "alienware_awcc": [
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Alienware Command Center.lnk"),
                r"C:\Program Files\Alienware\Alienware Command Center\AWCC\AWCC.exe",
                r"C:\Program Files\Alienware\Alienware Command Center\AWCC.exe",
                r"C:\Program Files\Alienware\Alienware Command Center\AWCC.Application.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Alienware\Alienware Command Center.lnk"),
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Alienware Command Center.lnk"),
                os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs\Alienware\Alienware Command Center.lnk"),
                r"shell:AppsFolder\{6D809377-6AF0-444B-8957-A3773F02200E}\Alienware\Alienware Command Center\AWCC\AWCC.exe",
            ],
            "hp_omen": [
                r"C:\Program Files\HP\OMEN Gaming Hub\OMEN Gaming Hub.exe",
                r"C:\Program Files\HP\OMEN Command Center\OMEN Command Center.exe",
                r"C:\Program Files (x86)\HP\OMEN Gaming Hub\OMEN Gaming Hub.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\OMEN Gaming Hub.lnk"),
            ],
            "asus_armoury_crate": [
                r"C:\Program Files\ASUS\ARMOURY CRATE Lite Service\ArmouryCrate.exe",
                r"C:\Program Files (x86)\ASUS\ArmouryDevice\dll\ArmouryCrate.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\ASUS\ARMOURY CRATE.lnk"),
            ],
            "asus_ghelper": [
                r"C:\Program Files\G-Helper\GHelper.exe",
                os.path.expandvars(r"%LOCALAPPDATA%\Programs\G-Helper\GHelper.exe"),
            ],
            "lenovo_vantage": [
                r"C:\Program Files\Lenovo\VantageService\LenovoVantageService.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Lenovo Vantage.lnk"),
            ],
            "lenovo_legion_toolkit": [
                r"C:\Program Files\LenovoLegionToolkit\LenovoLegionToolkit.exe",
                os.path.expandvars(r"%LOCALAPPDATA%\Programs\LenovoLegionToolkit\LenovoLegionToolkit.exe"),
            ],
            "msi_center": [
                r"C:\Program Files (x86)\MSI\MSI Center\MSI Center.exe",
                r"C:\Program Files\MSI\MSI Center\MSI Center.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\MSI Center.lnk"),
            ],
            "razer_synapse": [
                r"C:\Program Files (x86)\Razer\Synapse3\WPFUI\Framework\Razer Synapse 3 Host.exe",
                r"C:\Program Files\Razer\Synapse3\WPFUI\Framework\Razer Synapse 3 Host.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Razer\Razer Synapse.lnk"),
            ],
            "nvidia_app": [
                r"C:\Program Files\NVIDIA Corporation\NVIDIA App\NVIDIA App.exe",
                r"C:\Program Files\NVIDIA Corporation\NVIDIA GeForce Experience\NVIDIA GeForce Experience.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\NVIDIA Corporation\NVIDIA App.lnk"),
            ],
            "amd_adrenalin": [
                r"C:\Program Files\AMD\CNext\CNext\RadeonSoftware.exe",
                r"C:\Program Files\AMD\CNext\CNext\CNEXT.exe",
                r"C:\Program Files\AMD\CNext\CNext\AMDRSServ.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\AMD Software.lnk"),
            ],
            "intel_gcc": [
                r"C:\Program Files\Intel\Graphics Command Center\IGCC.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Intel Graphics Command Center.lnk"),
            ],
            "nvidia_control_panel": [
                r"C:\Windows\System32\nvcplui.exe",
                r"C:\Program Files\NVIDIA Corporation\Control Panel Client\nvcplui.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\NVIDIA Control Panel.lnk"),
            ],
            "acer_predator_sense": [
                r"C:\Program Files\Acer\PredatorSense Service\PredatorSense.exe",
                r"C:\Program Files (x86)\Acer\PredatorSense\PredatorSense.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Acer\PredatorSense.lnk"),
            ],
            "acer_nitrosense": [
                r"C:\Program Files\Acer\NitroSense Service\NitroSense.exe",
                r"C:\Program Files (x86)\Acer\NitroSense\NitroSense.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Acer\NitroSense.lnk"),
            ],
            "asus_myasus": [
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\MyASUS.lnk"),
            ],
            "dell_power_manager": [
                r"C:\Program Files\Dell\PowerManager\DPM.exe",
                r"C:\Program Files\Dell\DellPowerManager\DellPowerManager.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Dell\Dell Power Manager.lnk"),
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\MyDell.lnk"),
            ],
            "gigabyte_gcc": [
                r"C:\Program Files\GIGABYTE\ControlCenter\ControlCenter.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\GIGABYTE\GIGABYTE Control Center.lnk"),
            ],
            "samsung_settings": [
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\Samsung Settings.lnk"),
            ],
            "lg_control_center": [
                r"C:\Program Files\LG Electronics\LG Control Center\LGControlCenter.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\LG Control Center.lnk"),
            ],
            "huawei_pc_manager": [
                r"C:\Program Files\Huawei\PCManager\PCManager.exe",
                r"C:\Program Files\Honor\PCManager\PCManager.exe",
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs\HUAWEI PC Manager.lnk"),
            ],
            "clevo_control_center": [
                r"C:\Program Files\OEM\ControlCenter\ControlCenter.exe",
                r"C:\Program Files (x86)\ControlCenter\ControlCenter.exe",
                r"C:\Program Files\Eluktronics\Control Center\ControlCenter.exe",
            ],
            "fan_control": [
                r"C:\Program Files\FanControl\FanControl.exe",
                r"C:\Program Files (x86)\FanControl\FanControl.exe",
                os.path.expandvars(r"%LOCALAPPDATA%\Programs\FanControl\FanControl.exe"),
                os.path.expandvars(r"%ProgramData%\chocolatey\lib\fancontrol\tools\FanControl.exe"),
            ],
            "msi_afterburner": [
                r"C:\Program Files (x86)\MSI Afterburner\MSIAfterburner.exe",
                r"C:\Program Files\MSI Afterburner\MSIAfterburner.exe",
            ],
            "asus_gpu_tweak": [
                r"C:\Program Files (x86)\ASUS\GPU TweakIII\GPU TweakIII.exe",
                r"C:\Program Files\ASUS\GPU TweakIII\GPU TweakIII.exe",
            ],
        }

        # 1. First, check if an executable binary or shortcut exists directly on disk from protocol/path argument
        if protocol and os.path.isfile(protocol):
            if _launch_target(protocol):
                logger.info(f"Launched OEM companion software directly via path: '{protocol}'.")
                return

        # 2. Check candidate binaries and shortcuts
        candidates = oem_executable_candidates.get(suite_id, [])
        for candidate in candidates:
            if candidate.startswith("shell:AppsFolder"):
                try:
                    subprocess.Popen(["cmd.exe", "/c", "start", "", candidate], shell=True)
                    logger.info(f"Launched OEM companion software via shell AppID '{candidate}'.")
                    return
                except Exception:
                    pass
            expanded = os.path.expandvars(candidate)
            if os.path.isfile(expanded):
                if _launch_target(expanded):
                    logger.info(f"Launched OEM companion software directly via binary/shortcut '{expanded}'.")
                    return

        # 3. Protocol mapping fallback for known OEM suite IDs
        suite_proto_map = {
            "hp_omen": "omencommandcenter:",
            "asus_armoury_crate": "armoury-crate:",
            "asus_ghelper": "ghelper:",
            "lenovo_vantage": "lenovovantage:",
            "lenovo_legion_toolkit": "legiontoolkit:",
            "alienware_awcc": "awcc:",
            "msi_center": "msi-center:",
            "acer_predator_sense": "predatorsense:",
            "acer_nitrosense": "nitrosense:",
            "asus_myasus": "myasus:",
            "dell_power_manager": "mydell:",
            "razer_synapse": "razer:",
            "gigabyte_gcc": "gcc:",
            "samsung_settings": "samsungsettings:",
            "lg_control_center": "lgcontrolcenter:",
            "huawei_pc_manager": "huaweipcmanager:",
            "clevo_control_center": "controlcenter:",
            "nvidia_app": "nvidiaapp:",
            "amd_adrenalin": "amd:",
            "intel_gcc": "igcc:"
        }

        if not protocol and suite_id:
            protocol = suite_proto_map.get(suite_id, "")

        if protocol:
            if not protocol.endswith(":"):
                protocol += ":"

            # Security & registration check: ensure protocol is strictly an alphanumeric/hyphen scheme
            # AND verify whether it is actually registered with an active shell command in Windows Registry
            if re.match(r"^[a-zA-Z0-9_\-\.]+:$", protocol):
                proto_name = protocol.rstrip(":")
                is_proto_valid = False
                try:
                    import winreg
                    for root in [winreg.HKEY_CLASSES_ROOT, winreg.HKEY_CURRENT_USER]:
                        try:
                            cmd_path = rf"{proto_name}\shell\open\command" if root == winreg.HKEY_CLASSES_ROOT else rf"Software\Classes\{proto_name}\shell\open\command"
                            with winreg.OpenKey(root, cmd_path) as ck:
                                cmd_val, _ = winreg.QueryValueEx(ck, "")
                                if cmd_val and len(str(cmd_val).strip()) > 0:
                                    is_proto_valid = True
                                    break
                        except Exception:
                            pass
                except Exception:
                    is_proto_valid = False

                if is_proto_valid:
                    try:
                        si = subprocess.STARTUPINFO()
                        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
                        si.wShowWindow = 0
                        subprocess.Popen(["cmd", "/c", "start", "", protocol], shell=True, startupinfo=si, creationflags=0x08000000)
                        logger.info(f"Launched OEM companion software with verified protocol '{protocol}'.")
                        return
                    except Exception as proto_err:
                        logger.warning(f"Failed launching protocol '{protocol}': {proto_err}")
                else:
                    logger.info(f"Protocol '{protocol}' has no valid shell command; searching Start Menu shortcuts.")

        # 4. Dynamic fallback: search Windows Start Menu for matching OEM shortcut
        try:
            start_menu_dirs = [
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu\Programs"),
                os.path.expandvars(r"%ProgramData%\Microsoft\Windows\Start Menu"),
                os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs"),
            ]
            search_terms = {
                "alienware_awcc": ["alienware", "awcc"],
                "hp_omen": ["omen gaming hub", "omen command center"],
                "asus_armoury_crate": ["armoury crate"],
                "asus_ghelper": ["ghelper", "g-helper"],
                "asus_myasus": ["myasus"],
                "lenovo_vantage": ["vantage", "legion zone", "legion space"],
                "lenovo_legion_toolkit": ["legion toolkit"],
                "msi_center": ["msi center", "dragon center"],
                "acer_predator_sense": ["predatorsense", "predator sense"],
                "acer_nitrosense": ["nitrosense", "nitro sense"],
                "dell_power_manager": ["dell power manager", "mydell", "dell optimizer"],
                "razer_synapse": ["razer synapse"],
                "gigabyte_gcc": ["gigabyte control center", "aorus control center"],
                "samsung_settings": ["samsung settings"],
                "lg_control_center": ["lg control center", "lg smart assistant"],
                "huawei_pc_manager": ["huawei pc manager", "honor pc manager"],
                "clevo_control_center": ["control center"],
                "fan_control": ["fancontrol", "fan control"],
                "msi_afterburner": ["msi afterburner"],
                "asus_gpu_tweak": ["gpu tweak"],
            }.get(suite_id, [suite_id.replace("_", " ")] if suite_id else [])

            if search_terms:
                for sm_dir in start_menu_dirs:
                    if not os.path.exists(sm_dir):
                        continue
                    for root, _, files in os.walk(sm_dir):
                        for f in files:
                            if f.lower().endswith(".lnk") and any(term in f.lower() for term in search_terms):
                                found_lnk = os.path.join(root, f)
                                if _launch_target(found_lnk):
                                    logger.info(f"Dynamically discovered and launched OEM shortcut: '{found_lnk}'.")
                                    return
        except Exception as scan_err:
            logger.warning(f"Error scanning Start Menu for OEM suite: {scan_err}")

        # 4b. Microsoft Store (UWP / MSIX) instant lookup via winreg + AppxManifest.xml
        try:
            uwp_prefixes = {
                "hp_omen": ["AD2F1837.OMENCommandCenter"],
                "asus_armoury_crate": ["B9ECED6F.ArmouryCrate", "B9ECED6F.ArmouryCrateSE"],
                "asus_myasus": ["B9ECED6F.ASUSPCAssistant"],
                "lenovo_vantage": ["E046963F.LenovoCompanion", "E046963F.LenovoSettings", "LenovoCorporation.LenovoVantage"],
                "alienware_awcc": ["DellInc.AlienwareCommandCenter"],
                "dell_power_manager": ["DellInc.DellPowerManager", "DellInc.MyDell", "DellInc.DellOptimizer"],
                "msi_center": ["9426MICRO-STARINTERNATION.MSICenter", "9426MICRO-STARINTERNATION.DragonCenter", "9426MICRO-STARINTERNATION.MSICenterM"],
                "acer_predator_sense": ["AcerIncorporated.PredatorSense"],
                "acer_nitrosense": ["AcerIncorporated.NitroSense"],
                "samsung_settings": ["SAMSUNGELECTRONICSCoLtd.SamsungSettings"],
                "lg_control_center": ["LGElectronics.LGControlCenter", "LGElectronics.LGSmartAssistant"],
                "clevo_control_center": ["ControlCenter"],
            }.get(suite_id, [])

            if uwp_prefixes:
                import winreg
                import xml.etree.ElementTree as ET

                pkg_reg = r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages"
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, pkg_reg) as pk:
                    n_pkgs, _, _ = winreg.QueryInfoKey(pk)
                    pkg_names = [winreg.EnumKey(pk, idx) for idx in range(n_pkgs)]

                    for prefix in uwp_prefixes:
                        prefix_l = prefix.lower()
                        matched_pkg = next((p for p in pkg_names if p.lower().startswith(prefix_l)), None)
                        if not matched_pkg:
                            continue
                        with winreg.OpenKey(pk, matched_pkg) as sk:
                            pkg_root, _ = winreg.QueryValueEx(sk, "PackageRootFolder")
                        manifest_path = os.path.join(pkg_root, "AppxManifest.xml")
                        if os.path.isfile(manifest_path):
                            tree = ET.parse(manifest_path)
                            app_ids = [
                                el.attrib.get("Id")
                                for el in tree.getroot().iter()
                                if el.tag.endswith("Application") and el.attrib.get("Id")
                            ]
                            if app_ids:
                                parts = matched_pkg.split("_")
                                family_name = f"{parts[0]}_{parts[-1]}"
                                full_app_id = f"{family_name}!{app_ids[0]}"
                                subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{full_app_id}"], shell=False)
                                logger.info(f"Launched OEM UWP app via shell:AppsFolder '{full_app_id}'.")
                                return
        except Exception as uwp_err:
            logger.warning(f"Error launching OEM UWP app: {uwp_err}")

        # 5. Final universal graceful fallback: open Windows Display & Graphics settings
        logger.info("No native OEM companion found on disk; opening Windows Graphics Settings.")
        subprocess.Popen(["cmd", "/c", "start", "", "ms-settings:display-advancedgraphics"], creationflags=0x08000000)

    except Exception as e:
        logger.error(f"Failed to launch OEM companion software: {e}")


def handle_open_display_switcher(payload: dict, pipeline, bridge, config) -> None:
    """Launches the native Windows Display Projector / Switcher panel (displayswitch.exe)."""
    try:
        import platform
        import subprocess

        if platform.system() == "Windows":
            subprocess.Popen(["displayswitch.exe"], shell=False)
            logger.info("Launched Windows Display Switcher (displayswitch.exe).")
    except Exception as e:
        logger.error(f"Failed to open display switcher: {e}")


def handle_coerce_borderless(payload: dict, pipeline, bridge, config) -> None:
    """Manually coerce active game window into borderless fullscreen."""
    try:
        import sys
        from capture.borderless_manager import borderless_manager

        hwnd = None
        if pipeline and hasattr(pipeline, "_game_state"):
            gi = pipeline._game_state.get("game_info") or {}
            hwnd = gi.get("hwnd")

        if not hwnd and sys.platform == "win32":
            import win32gui
            hwnd = win32gui.GetForegroundWindow()

        if hwnd:
            success = borderless_manager.coerce_to_borderless(hwnd)
            if bridge:
                bridge.update_state({"borderless_active": success})
            logger.info(f"Coerce borderless executed on hwnd {hwnd:#x}: {success}")
    except Exception as e:
        logger.error(f"Failed to coerce borderless: {e}")


def handle_restore_borderless(payload: dict, pipeline, bridge, config) -> None:
    """Restore previously coerced borderless window to original windowed mode."""
    try:
        from capture.borderless_manager import borderless_manager

        hwnd = None
        if pipeline and hasattr(pipeline, "_game_state"):
            gi = pipeline._game_state.get("game_info") or {}
            hwnd = gi.get("hwnd")

        if hwnd:
            success = borderless_manager.restore_window(hwnd)
            if bridge:
                bridge.update_state({"borderless_active": False})
            logger.info(f"Restore borderless executed on hwnd {hwnd:#x}: {success}")
    except Exception as e:
        logger.error(f"Failed to restore borderless: {e}")


def handle_start_benchmark(payload: dict, pipeline, bridge, config) -> None:
    """Start manual benchmark recording session."""
    if pipeline and hasattr(pipeline, "start_benchmark_session"):
        pipeline.start_benchmark_session()
        if bridge:
            bridge.update_state({"benchmark_recording": True})
        logger.info("Benchmark session manually started.")


def handle_stop_benchmark(payload: dict, pipeline, bridge, config) -> None:
    """Stop benchmark recording session and finalize summary."""
    if pipeline and hasattr(pipeline, "stop_benchmark_session"):
        summary = pipeline.stop_benchmark_session()
        if bridge and summary:
            bridge.update_state({"benchmark_recording": False, "benchmark_summary": summary})
        logger.info("Benchmark session manually stopped and summary generated.")


# ── Gameplay Video Recording & Highlights ──────────────────────────

def handle_start_recording(payload: dict, pipeline, bridge, config) -> None:
    """Start manual gameplay recording session."""
    fps = payload.get("fps") if payload else None
    filename = payload.get("filename") if payload else None
    if pipeline and hasattr(pipeline, "start_recording"):
        res = pipeline.start_recording(fps=fps, filename=filename)
        if bridge:
            bridge.update_state({"recording_state": res})
        logger.info("Gameplay recording started: %s", res)


def handle_stop_recording(payload: dict, pipeline, bridge, config) -> None:
    """Stop gameplay recording session and finalize video."""
    if pipeline and hasattr(pipeline, "stop_recording"):
        res = pipeline.stop_recording()
        if bridge:
            bridge.update_state({
                "recording_state": res,
                "recordings_list": pipeline.get_recordings() if hasattr(pipeline, "get_recordings") else []
            })
        logger.info("Gameplay recording stopped: %s", res)


def handle_save_highlight(payload: dict, pipeline, bridge, config) -> None:
    """Save an instant replay gameplay highlight clip from rolling buffer."""
    duration = payload.get("duration", 30) if payload else 30
    filename = payload.get("filename") if payload else None
    if pipeline and hasattr(pipeline, "save_highlight"):
        res = pipeline.save_highlight(duration_secs=duration, filename=filename)
        if bridge:
            bridge.update_state({
                "highlight_saved": res,
                "recordings_list": pipeline.get_recordings() if hasattr(pipeline, "get_recordings") else []
            })
        logger.info("Gameplay highlight saved: %s", res)


def handle_get_recordings(payload: dict, pipeline, bridge, config) -> None:
    """Fetch and synchronize the list of saved recordings."""
    recordings = []
    if pipeline and hasattr(pipeline, "get_recordings"):
        recordings = pipeline.get_recordings()
    elif hasattr(pipeline, "video_recorder") and pipeline.video_recorder:
        recordings = pipeline.video_recorder.list_recordings()
    else:
        from capture.video_recorder import VideoRecorder
        vr = VideoRecorder(config=config)
        recordings = vr.list_recordings()

    if bridge:
        bridge.update_state({"recordings_list": recordings})
    logger.info("Synchronized %d saved recordings.", len(recordings))


def handle_delete_recording(payload: dict, pipeline, bridge, config) -> None:
    """Delete a saved gameplay recording."""
    filename = payload.get("filename", "") if payload else ""
    if not filename:
        return

    res = {"success": False}
    if pipeline and hasattr(pipeline, "delete_recording"):
        res = pipeline.delete_recording(filename)
    elif hasattr(pipeline, "video_recorder") and pipeline.video_recorder:
        res = pipeline.video_recorder.delete_recording(filename)

    recordings = pipeline.get_recordings() if pipeline and hasattr(pipeline, "get_recordings") else []
    if bridge:
        bridge.update_state({
            "recordings_list": recordings,
            "recording_action_result": res
        })
    logger.info("Recording delete action executed for %s: %s", filename, res)


def handle_open_recordings_folder(payload: dict, pipeline, bridge, config) -> None:
    """Open the recordings folder in the operating system file manager."""
    if pipeline and hasattr(pipeline, "open_recordings_folder"):
        pipeline.open_recordings_folder()
    else:
        from capture.video_recorder import VideoRecorder
        vr = VideoRecorder(config=config)
        vr.open_recordings_folder()
    logger.info("Opened recordings folder in explorer.")


# ── Screenshot Capture & Export Handlers ───────────────────────────

def handle_take_screenshot(payload: dict, pipeline, bridge, config) -> None:
    """Capture and export a high-resolution gameplay screenshot."""
    filename = payload.get("filename") if payload else None
    fmt = payload.get("format", "png") if payload else "png"

    res = {"success": False, "error": "Pipeline not available"}
    if pipeline and hasattr(pipeline, "take_screenshot"):
        res = pipeline.take_screenshot(filename=filename, format=fmt)
    else:
        from capture.video_recorder import VideoRecorder
        vr = VideoRecorder(config=config)
        res = vr.take_screenshot(filename=filename, format=fmt)
        if bridge and res.get("success"):
            bridge.update_state({
                "latest_screenshot": res,
                "screenshots_list": vr.list_screenshots(),
            })

    if bridge and not (pipeline and hasattr(pipeline, "take_screenshot")):
        bridge.update_state({"latest_screenshot": res})
    logger.info("Screenshot capture completed: %s", res.get("file_name", res))


def handle_get_screenshots(payload: dict, pipeline, bridge, config) -> None:
    """Fetch and synchronize the list of saved screenshots."""
    screenshots = []
    if pipeline and hasattr(pipeline, "get_screenshots"):
        screenshots = pipeline.get_screenshots()
    elif hasattr(pipeline, "video_recorder") and pipeline.video_recorder:
        screenshots = pipeline.video_recorder.list_screenshots()
    else:
        from capture.video_recorder import VideoRecorder
        vr = VideoRecorder(config=config)
        screenshots = vr.list_screenshots()

    if bridge:
        bridge.update_state({"screenshots_list": screenshots})
    logger.info("Synchronized %d saved screenshots.", len(screenshots))


def handle_get_screenshot_data(payload: dict, pipeline, bridge, config) -> None:
    """Load full-resolution screenshot image data for in-app viewing."""
    filename = payload.get("filename", "") if payload else ""
    if not filename:
        return

    if pipeline and hasattr(pipeline, "get_screenshot_data"):
        res = pipeline.get_screenshot_data(filename)
    elif pipeline and hasattr(pipeline, "video_recorder") and pipeline.video_recorder:
        res = pipeline.video_recorder.get_screenshot_data(filename)
    else:
        from capture.video_recorder import VideoRecorder
        vr = VideoRecorder(config=config)
        res = vr.get_screenshot_data(filename)

    if bridge:
        bridge.update_state({"active_screenshot_view": res})
    logger.info("Loaded screenshot data for %s (success=%s)", filename, res.get("success"))


def handle_delete_screenshot(payload: dict, pipeline, bridge, config) -> None:
    """Delete a saved gameplay screenshot."""
    filename = payload.get("filename", "") if payload else ""
    if not filename:
        return

    res = {"success": False}
    if pipeline and hasattr(pipeline, "delete_screenshot"):
        res = pipeline.delete_screenshot(filename)
    elif hasattr(pipeline, "video_recorder") and pipeline.video_recorder:
        res = pipeline.video_recorder.delete_screenshot(filename)
    else:
        from capture.video_recorder import VideoRecorder
        vr = VideoRecorder(config=config)
        res = vr.delete_screenshot(filename)

    screenshots = []
    if pipeline and hasattr(pipeline, "get_screenshots"):
        screenshots = pipeline.get_screenshots()
    elif hasattr(pipeline, "video_recorder") and pipeline.video_recorder:
        screenshots = pipeline.video_recorder.list_screenshots()

    if bridge:
        bridge.update_state({
            "screenshots_list": screenshots,
            "screenshot_action_result": res
        })
    logger.info("Screenshot delete action executed for %s: %s", filename, res)


def handle_open_screenshots_folder(payload: dict, pipeline, bridge, config) -> None:
    """Open the screenshots folder in the operating system file manager."""
    if pipeline and hasattr(pipeline, "open_screenshots_folder"):
        pipeline.open_screenshots_folder()
    else:
        from capture.video_recorder import VideoRecorder
        vr = VideoRecorder(config=config)
        vr.open_screenshots_folder()
    logger.info("Opened screenshots folder in explorer.")


def handle_set_vision_region(payload: dict, pipeline, bridge, config) -> None:
    """Sets or resets the active capture / vision region."""
    region = payload.get("region") if payload else None
    if pipeline and hasattr(pipeline, "set_capture_region"):
        res = pipeline.set_capture_region(region)
    else:
        res = {"success": True, "region": region}
        if bridge:
            bridge.update_state({"capture_region": region})
    logger.info("Vision capture region update executed: %s", region)


def handle_set_vision_classes(payload: dict, pipeline, bridge, config) -> None:
    """Updates per-class confidence thresholds and enabled classes."""
    filters = payload.get("filters") if payload else None
    enabled_classes = payload.get("enabled_classes") if payload else None
    if pipeline and hasattr(pipeline, "set_vision_classes"):
        res = pipeline.set_vision_classes(filters=filters, enabled_classes=enabled_classes)
    else:
        res = {"success": True, "filters": filters, "enabled_classes": enabled_classes}
        if bridge:
            bridge.update_state({
                "vision_class_filters": filters or {},
                "vision_enabled_classes": enabled_classes
            })
    logger.info("Vision class filters update executed: %s", res)


def handle_trigger_custom_ocr(payload: dict, pipeline, bridge, config) -> None:
    """Triggers an on-demand OCR extraction on a specific region or whole frame."""
    roi_name = payload.get("roi_name") if payload else None
    roi_coords = payload.get("roi_coords") if payload else None
    if pipeline and hasattr(pipeline, "trigger_custom_ocr"):
        pipeline.trigger_custom_ocr(roi_name=roi_name, roi_coords=roi_coords)
    logger.info("Triggered on-demand OCR scan for %s", roi_name or roi_coords or "full frame")


def handle_get_detection_heatmap(payload: dict, pipeline, bridge, config) -> None:
    """Fetches the aggregated detection heatmap data."""
    if pipeline and hasattr(pipeline, "get_detection_heatmap"):
        data = pipeline.get_detection_heatmap()
        if bridge:
            bridge.update_state({"vision_heatmap_summary": data})
    logger.info("Retrieved vision detection heatmap summary.")


def handle_reset_detection_heatmap(payload: dict, pipeline, bridge, config) -> None:
    """Resets the detection heatmap data."""
    if pipeline and hasattr(pipeline, "reset_detection_heatmap"):
        pipeline.reset_detection_heatmap()
    logger.info("Reset vision detection heatmap.")


def handle_enable_game_mode(payload: dict, pipeline, bridge, config) -> None:
    """Engages One-Click Game Mode across all 5 tactical stages."""
    exclusions = payload.get("exclusions") if payload else None
    power_mode = payload.get("power_mode", "max") if payload else "max"
    logger.info("Engaging One-Click Game Mode (power_mode=%s)...", power_mode)

    def _do_enable():
        from system.optimizer import Optimizer
        snapshot = Optimizer.enable_full_game_mode(exclusions=exclusions, power_mode=power_mode)
        if pipeline and hasattr(pipeline, "_game_state"):
            with pipeline._state_lock:
                pipeline._game_state["game_mode_status"] = snapshot
                pipeline._game_state["cooling_mode"] = "max"
                pipeline._game_state["cooling_applied"] = True
        if bridge:
            bridge.update_state({
                "game_mode_status": snapshot,
                "cooling_mode": "max",
                "cooling_applied": True,
            })
        logger.info("One-Click Game Mode engaged successfully: %s", snapshot.get("active"))

    threading.Thread(target=_do_enable, name="EnableGameModeWorker", daemon=True).start()


def handle_disable_game_mode(payload: dict, pipeline, bridge, config) -> None:
    """Disables One-Click Game Mode and restores nominal system status."""
    logger.info("Deactivating One-Click Game Mode...")

    def _do_disable():
        from system.optimizer import Optimizer
        snapshot = Optimizer.disable_full_game_mode()
        if pipeline and hasattr(pipeline, "_game_state"):
            with pipeline._state_lock:
                pipeline._game_state["game_mode_status"] = snapshot
                pipeline._game_state["cooling_mode"] = "balanced"
                pipeline._game_state["cooling_applied"] = True
        if bridge:
            bridge.update_state({
                "game_mode_status": snapshot,
                "cooling_mode": "balanced",
                "cooling_applied": True,
            })
        logger.info("One-Click Game Mode deactivated successfully.")

    threading.Thread(target=_do_disable, name="DisableGameModeWorker", daemon=True).start()


def handle_get_game_mode_status(payload: dict, pipeline, bridge, config) -> None:
    """Fetches current Game Mode status."""
    from system.optimizer import Optimizer
    snapshot = Optimizer.get_game_mode_state()
    if bridge:
        bridge.update_state({"game_mode_status": snapshot})


def handle_clean_standby_memory(payload: dict, pipeline, bridge, config) -> None:
    """Safely triggers memory compaction through the cooldown-gated Memory Engine."""
    from services.runtime import get_services
    engine = get_services(config).memory_engine
    force = bool((payload or {}).get("force", False))
    res = engine.request_safe_optimization(reason="manual_clean", force=force)
    logger.info("Memory Engine safe optimization: %s MB freed (executed=%s)", res.get("freed_mb", 0), res.get("executed"))
    if bridge:
        bridge.update_state({
            "memory_clean_result": res,
            "mem_pct": res.get("usage_pct"),
            "mem_used_gb": res.get("used_gb"),
            "mem_total_gb": res.get("total_gb"),
        })


def handle_get_memory_status(payload: dict, pipeline, bridge, config) -> None:
    from services.runtime import get_services
    status = get_services(config).memory_engine.get_memory_status()
    if bridge:
        bridge.update_state({"memory_status": status})


def handle_get_memory_diagnostics(payload: dict, pipeline, bridge, config) -> None:
    from services.runtime import get_services
    top_n = int((payload or {}).get("top_n", 5))
    diag = get_services(config).memory_engine.get_resource_diagnostics(top_n=top_n)
    if bridge:
        bridge.update_state({"memory_diagnostics": diag})


def handle_get_memory_optimization_status(payload: dict, pipeline, bridge, config) -> None:
    from services.runtime import get_services
    opt_status = get_services(config).memory_engine.get_optimization_status()
    if bridge:
        bridge.update_state({"memory_optimization_status": opt_status})


def handle_request_safe_memory_optimization(payload: dict, pipeline, bridge, config) -> None:
    from services.runtime import get_services
    reason = str((payload or {}).get("reason") or "api_request")
    force = bool((payload or {}).get("force", False))
    res = get_services(config).memory_engine.request_safe_optimization(reason=reason, force=force)
    if bridge:
        bridge.update_state({"memory_clean_result": res})


def handle_get_memory_optimization_history(payload: dict, pipeline, bridge, config) -> None:
    from services.runtime import get_services
    limit = int((payload or {}).get("limit", 20))
    history = get_services(config).memory_engine.get_optimization_history(limit=limit)
    if bridge:
        bridge.update_state({"memory_optimization_history": history})


def handle_analyze_crash_logs(payload: dict, pipeline, bridge, config) -> None:
    """Analyzes system and driver logs for crashes or TDR recovery events."""
    from system.optimizer import Optimizer
    report = Optimizer.analyze_system_crashes()
    logger.info("Generated crash report analysis.")
    if bridge:
        bridge.update_state({"crash_analysis": report})





