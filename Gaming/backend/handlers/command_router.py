"""
Mission Control — Command Router Dispatcher
Dispatches incoming WebSocket bridge commands to their respective domain handlers.
"""
import logging
import threading
from core.config_loader import save_config
from core.updater_bridge import handle_bridge_update_commands
from handlers import chat_handler, game_handler, system_handler, agent_handler

logger = logging.getLogger("command_router")


def dispatch_bridge_command(
    cmd_type: str,
    payload: dict,
    pipeline,
    bridge,
    config: dict,
    library_session: dict,
    local_vision=None,
    enforce_security_fn=None,
) -> None:
    """Routes an incoming WebSocket command payload to its domain handler."""
    from services.runtime import get_services
    from services.security.authorization import AuthorizationError

    services = get_services(config)

    # ── Updater commands (handled separately) ─────────────────────
    if handle_bridge_update_commands(cmd_type, payload, bridge):
        return

    # ── Auth / Account Gateway commands (strictly user-isolated) ──
    if cmd_type == "set_active_user":
        uid = str(payload.get("userId") or "").strip() if payload else ""
        email = (payload.get("email") or payload.get("userEmail") or "") if payload else ""
        provider = (payload.get("provider") or "") if payload else ""
        username = (payload.get("username") or "") if payload else ""
        token = str(payload.get("token") or payload.get("authToken") or "") if payload else ""
        session_id = str(payload.get("sessionId") or "") if payload else ""
        is_guest = bool(payload.get("isGuest")) if payload else False

        try:
            if not uid and not is_guest:
                raise AuthorizationError("Authentication required: missing userId")
            result = services.auth_service.sign_in_or_sync(
                user_id=uid or "guest-node",
                email=email,
                provider=provider or ("guest" if is_guest else "google"),
                username=username,
                first_name=(payload.get("firstName") or "") if payload else "",
                last_name=(payload.get("lastName") or "") if payload else "",
                full_name=(payload.get("fullName") or "") if payload else "",
                image_url=(payload.get("imageUrl") or "") if payload else "",
                external_accounts=(payload.get("externalAccounts") or []) if payload else [],
                session_id=session_id or None,
                token=token,
                is_guest=is_guest or uid == "guest-node",
            )
            session = result["session"]
            if pipeline:
                pipeline.active_user_id = session.user_id
            logger.info(
                "Active operative synchronized: %s (provider: %s, guest: %s)",
                session.user_id,
                session.provider,
                session.is_guest,
            )

            # Asynchronously mirror owner-scoped identity to Supabase Cloud PostgreSQL
            if not session.is_guest:
                acc_payload = {
                    "id": session.user_id,
                    "ownerUserId": session.user_id,
                    "email": session.email,
                    "provider": session.provider,
                    "username": username,
                    "firstName": (payload.get("firstName") or "") if payload else "",
                    "lastName": (payload.get("lastName") or "") if payload else "",
                    "fullName": (payload.get("fullName") or "") if payload else "",
                    "imageUrl": (payload.get("imageUrl") or "") if payload else "",
                    "sessionId": session.session_id,
                    "externalAccounts": (payload.get("externalAccounts") or []) if payload else [],
                }
                def _sync_supa_active(a):
                    try:
                        from system.db_manager import get_db
                        get_db().save_user_account(a, is_active=True)
                    except Exception as exc:
                        logger.debug("Supabase active account sync note: %s", exc)
                threading.Thread(target=_sync_supa_active, args=(acc_payload,), daemon=True).start()

            if bridge:
                bridge.update_state({
                    "active_user_id": session.user_id,
                    "account_sync": {
                        "userId": session.user_id,
                        "email": session.email,
                        "provider": session.provider,
                        "username": username,
                        "sessionId": session.session_id,
                        "isGuest": session.is_guest,
                        "synced": True,
                    },
                    "user_accounts": result["accounts"],
                })
        except AuthorizationError as auth_err:
            logger.warning("Rejected set_active_user: %s", auth_err)
            if bridge:
                bridge.update_state({"auth_error": str(auth_err)})
    elif cmd_type == "enter_guest_mode":
        result = services.auth_service.enter_guest_mode()
        session = result["session"]
        if pipeline:
            pipeline.active_user_id = session.user_id
        if bridge:
            bridge.update_state({
                "active_user_id": session.user_id,
                "user_accounts": result["accounts"],
                "account_sync": {"userId": session.user_id, "provider": "guest", "isGuest": True, "synced": True},
            })
    elif cmd_type == "save_user_account":
        try:
            session = services.auth_service.authenticate_bridge_payload(payload)
            acc = payload.get("account") if payload else None
            is_active = bool(payload.get("isActive", False)) if payload else False
            if acc:
                acc_owner = str(acc.get("ownerUserId") or acc.get("id") or acc.get("userId") or "").strip()
                if acc_owner and acc_owner != session.user_id:
                    raise AuthorizationError("Forbidden: cannot save an account owned by another user")
                scoped_acc = {**acc, "id": session.user_id, "ownerUserId": session.user_id}
                scoped_acc.pop("token", None)
                services.account_repo.save_user_account_for_owner(session.user_id, scoped_acc, is_active=is_active)
                accounts = services.account_service.get_authorized_accounts(session)
                if bridge:
                    bridge.update_state({"user_accounts": accounts})

                def _sync_supa_account(a, act):
                    try:
                        from system.db_manager import get_db
                        get_db().save_user_account(a, is_active=act)
                    except Exception as exc:
                        logger.debug("Supabase save account note: %s", exc)
                threading.Thread(target=_sync_supa_account, args=(scoped_acc, is_active), daemon=True).start()
        except AuthorizationError as auth_err:
            logger.warning("Rejected save_user_account: %s", auth_err)
            if bridge:
                bridge.update_state({"auth_error": str(auth_err)})
        except Exception as e:
            logger.error("Failed to save user account: %s", e)
    elif cmd_type == "get_user_accounts":
        try:
            session = services.auth_service.authenticate_bridge_payload(payload)
            accounts = services.account_service.get_authorized_accounts(session)
            if not accounts and not session.is_guest:
                try:
                    from system.db_manager import get_db
                    remote_accounts = get_db().load_user_accounts(owner_user_id=session.user_id)
                    if remote_accounts:
                        for r_acc in remote_accounts:
                            services.account_repo.save_user_account_for_owner(
                                session.user_id, r_acc, is_active=r_acc.get("isActive", False)
                            )
                        accounts = services.account_service.get_authorized_accounts(session)
                except Exception as exc:
                    logger.debug("Supabase remote accounts load note: %s", exc)
            if bridge:
                bridge.update_state({"user_accounts": accounts})
        except AuthorizationError as auth_err:
            logger.warning("Rejected get_user_accounts: %s", auth_err)
            if bridge:
                bridge.update_state({"user_accounts": [], "auth_error": str(auth_err)})
        except Exception as e:
            logger.error("Failed to fetch user accounts: %s", e)
    elif cmd_type == "switch_user_identity":
        try:
            session = services.auth_service.authenticate_bridge_payload(payload)
            target = payload.get("target") if payload else None
            res = services.auth_service.switch_linked_identity(session, target)
            if pipeline:
                pipeline.active_user_id = res["session"].user_id
            if bridge:
                bridge.update_state({
                    "active_user_id": res["session"].user_id,
                    "user_accounts": res["accounts"],
                    "account_switch_result": {"success": True, "activeAccount": res["active_account"]},
                })
        except AuthorizationError as auth_err:
            logger.warning("Rejected switch_user_identity: %s", auth_err)
            if bridge:
                bridge.update_state({"account_switch_result": {"success": False, "error": str(auth_err)}})
    elif cmd_type == "remove_user_account":
        try:
            session = services.auth_service.authenticate_bridge_payload(payload)
            key = payload.get("key") if payload else None
            uid = payload.get("userId") if payload else None
            email = payload.get("email") if payload else None
            if uid and str(uid).strip() != session.user_id:
                raise AuthorizationError("Forbidden: cannot remove another user's linked account")
            targets = [t for t in [key, email] if t]
            for t in targets:
                services.account_service.remove_authorized_identity(session, t, target_owner_user_id=uid or session.user_id)
            accounts = services.account_service.get_authorized_accounts(session)
            if bridge:
                bridge.update_state({"user_accounts": accounts})

            def _remove_supa_account(tgt_list, owner_id):
                try:
                    from system.db_manager import get_db
                    supa_db = get_db()
                    for t in tgt_list:
                        supa_db.remove_user_account(t, owner_user_id=owner_id)
                except Exception as exc:
                    logger.debug("Supabase remove account note: %s", exc)
            threading.Thread(target=_remove_supa_account, args=(targets, session.user_id), daemon=True).start()
        except AuthorizationError as auth_err:
            logger.warning("Rejected remove_user_account: %s", auth_err)
            if bridge:
                bridge.update_state({"auth_error": str(auth_err)})
        except Exception as e:
            logger.error("Failed to remove user account: %s", e)
    elif cmd_type == "get_user_profile":
        try:
            session = services.auth_service.authenticate_bridge_payload(payload)
            profile = services.profile_service.get_current_profile(session)
            if bridge:
                bridge.update_state({"user_profile": profile})
        except AuthorizationError as auth_err:
            if bridge:
                bridge.update_state({"auth_error": str(auth_err)})
    elif cmd_type == "update_user_profile":
        try:
            session = services.auth_service.authenticate_bridge_payload(payload)
            updates = payload.get("updates") or {}
            profile = services.profile_service.update_profile(session, updates)
            if bridge:
                bridge.update_state({"user_profile": profile})
        except (AuthorizationError, ValueError) as err:
            if bridge:
                bridge.update_state({"auth_error": str(err)})
    elif cmd_type == "get_user_preferences":
        try:
            session = services.auth_service.authenticate_bridge_payload(payload)
            req_uid = str((payload or {}).get("userId") or "")
            prefs = services.account_service.get_preferences(session, requested_user_id=req_uid)
            if bridge:
                bridge.update_state({"user_preferences": prefs})
        except AuthorizationError as auth_err:
            if bridge:
                bridge.update_state({"auth_error": str(auth_err)})
    elif cmd_type == "update_user_preferences":
        try:
            session = services.auth_service.authenticate_bridge_payload(payload)
            prefs = services.account_service.update_preferences(session, payload or {})
            if bridge:
                bridge.update_state({"user_preferences": prefs})
        except (AuthorizationError, ValueError) as err:
            if bridge:
                bridge.update_state({"auth_error": str(err)})
    elif cmd_type == "execute":
        chat_handler.handle_execute(payload, pipeline, bridge, config)
    elif cmd_type == "stop_tts":
        if pipeline and hasattr(pipeline, "voice_manager") and pipeline.voice_manager:
            pipeline.voice_manager.mute_chat_tts()
    elif cmd_type == "set_tts_muted":
        muted = payload.get("muted", True)
        if pipeline and hasattr(pipeline, "voice_manager") and pipeline.voice_manager:
            if muted:
                pipeline.voice_manager.mute_chat_tts()
            else:
                pipeline.voice_manager.unmute_chat_tts()
    elif cmd_type == "speak_text":
        text = payload.get("text", "")
        if text and pipeline and hasattr(pipeline, "voice_manager") and pipeline.voice_manager:
            pipeline.voice_manager.speak(text, force=True)
    elif cmd_type == "migrate_local_history":
        chat_handler.handle_migrate_local_history(payload, pipeline, bridge, config)
    elif cmd_type == "get_chat_sessions":
        chat_handler.handle_get_chat_sessions(payload, pipeline, bridge, config)
    elif cmd_type == "get_chat_history":
        chat_handler.handle_get_chat_history(payload, pipeline, bridge, config)
    elif cmd_type == "get_session_history":
        chat_handler.handle_get_session_history(payload, pipeline, bridge, config)
    elif cmd_type == "create_chat_session":
        chat_handler.handle_create_chat_session(payload, pipeline, bridge, config)
    elif cmd_type == "delete_chat_session":
        chat_handler.handle_delete_chat_session(payload, pipeline, bridge, config)
    elif cmd_type == "clear_chat_sessions":
        chat_handler.handle_clear_chat_sessions(payload, pipeline, bridge, config)
    elif cmd_type == "rename_chat_session":
        chat_handler.handle_rename_chat_session(payload, pipeline, bridge, config)
    elif cmd_type == "suggest_session_title":
        chat_handler.handle_suggest_session_title(payload, pipeline, bridge, config)
    elif cmd_type == "retry_message":
        chat_handler.handle_retry_message(payload, pipeline, bridge, config)
    elif cmd_type == "stop_generation":
        chat_handler.handle_stop_generation(payload, pipeline, bridge, config)
    elif cmd_type == "submit_feedback":
        chat_handler.handle_submit_feedback(payload, pipeline, bridge, config)

    # ── Game library / scanning commands ──────────────────────────
    elif cmd_type == "get_cached_games":
        game_handler.handle_get_cached_games(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "get_discover_games":
        game_handler.handle_get_discover_games(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "scan_games":
        game_handler.handle_scan_games(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "add_manual_game":
        game_handler.handle_add_manual_game(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "update_game_metadata":
        game_handler.handle_update_game_metadata(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "set_scan_background":
        game_handler.handle_set_scan_background(payload, bridge)
    elif cmd_type == "get_emulation_state":
        game_handler.handle_get_emulation_state(payload, pipeline, bridge, config)
    elif cmd_type == "configure_emulator":
        game_handler.handle_configure_emulator(payload, pipeline, bridge, config)
    elif cmd_type == "set_rom_paths":
        game_handler.handle_set_rom_paths(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "scan_roms":
        game_handler.handle_scan_roms(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "get_wine_state":
        game_handler.handle_get_wine_state(payload, pipeline, bridge, config)
    elif cmd_type == "configure_wine_runner":
        game_handler.handle_configure_wine_runner(payload, pipeline, bridge, config)
    elif cmd_type == "configure_wine_game":
        game_handler.handle_configure_wine_game(payload, pipeline, bridge, config)
    elif cmd_type == "create_wine_prefix":
        game_handler.handle_create_wine_prefix(payload, pipeline, bridge, config)
    elif cmd_type == "launch_wine_game":
        game_handler.handle_launch_wine_game(payload, pipeline, bridge, config)
    elif cmd_type == "diagnose_wine_log":
        game_handler.handle_diagnose_wine_log(payload, pipeline, bridge, config)
    elif cmd_type == "delete_wine_game":
        game_handler.handle_delete_wine_game(payload, pipeline, bridge, config)
    elif cmd_type == "launch_game":
        game_handler.handle_launch_game(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "logout_user":
        game_handler.handle_logout_user(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "delete_account":
        game_handler.handle_delete_account(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "register_local_node":
        game_handler.handle_register_local_node(payload, pipeline, bridge, config)
    elif cmd_type == "get_nodes":
        game_handler.handle_get_nodes(payload, pipeline, bridge, config)
    elif cmd_type == "update_node_paths":
        game_handler.handle_update_node_paths(payload, pipeline, bridge, config, library_session)
    elif cmd_type == "rename_node":
        game_handler.handle_rename_node(payload, pipeline, bridge, config)
    elif cmd_type == "trigger_node_scan":
        game_handler.handle_trigger_node_scan(payload, pipeline, bridge, config, library_session)
    elif cmd_type in ("get_gaming_news", "refresh_gaming_news"):
        game_handler.handle_get_gaming_news(payload, pipeline, bridge, config)

    # ── System / hardware / config commands ───────────────────────
    elif cmd_type == "optimize_system":
        system_handler.handle_optimize_system(payload, pipeline, bridge, config)
    elif cmd_type == "toggle_vision_pipeline":
        system_handler.handle_toggle_vision_pipeline(payload, pipeline, bridge, config)
    elif cmd_type == "revert_optimization":
        system_handler.handle_revert_optimization(payload, pipeline, bridge, config)
    elif cmd_type == "set_cooling_mode":
        system_handler.handle_set_cooling_mode(payload, pipeline, bridge, config)
    elif cmd_type == "update_config":
        system_handler.handle_update_config(payload, pipeline, bridge, config, save_config, enforce_security_fn)
    elif cmd_type == "save_settings":
        system_handler.handle_save_settings(payload, pipeline, bridge, config, save_config, enforce_security_fn)
    elif cmd_type == "get_settings":
        system_handler.handle_get_settings(payload, pipeline, bridge, config)
    elif cmd_type == "analyze_screen_local":
        system_handler.handle_analyze_screen_local(payload, pipeline, bridge, config, local_vision)
    elif cmd_type == "clear_logs":
        system_handler.handle_clear_logs(payload, pipeline, bridge, config)
    elif cmd_type == "get_core_optimization":
        system_handler.handle_get_core_optimization(payload, pipeline, bridge, config)
    elif cmd_type == "scan_preset_optimizer":
        system_handler.handle_scan_preset_optimizer(payload, pipeline, bridge, config)
    elif cmd_type == "get_gaming_readiness":
        system_handler.handle_get_gaming_readiness(payload, pipeline, bridge, config)
    elif cmd_type == "install_yolo_deps":
        system_handler.handle_install_yolo_deps(payload, pipeline, bridge, config)
    elif cmd_type == "download_ai_model":
        system_handler.handle_download_ai_model(payload, pipeline, bridge, config)
    elif cmd_type == "uninstall_ai_model":
        system_handler.handle_uninstall_ai_model(payload, pipeline, bridge, config)
    elif cmd_type == "fetch_nvidia_models":
        system_handler.handle_fetch_nvidia_models(payload, pipeline, bridge, config)
    elif cmd_type == "get_controller_config":
        system_handler.handle_get_controller_config(payload, pipeline, bridge, config)
    elif cmd_type == "save_controller_mappings":
        system_handler.handle_save_controller_mappings(payload, pipeline, bridge, config, save_config, enforce_security_fn)
    elif cmd_type == "trigger_controller_rumble":
        system_handler.handle_trigger_controller_rumble(payload, pipeline, bridge, config)
    elif cmd_type == "set_gpu_working_mode":
        system_handler.handle_set_gpu_working_mode(payload, pipeline, bridge, config, save_config)
    elif cmd_type == "open_graphics_settings":
        system_handler.handle_open_graphics_settings(payload, pipeline, bridge, config)
    elif cmd_type == "open_oem_software":
        system_handler.handle_open_oem_software(payload, pipeline, bridge, config)
    elif cmd_type == "open_display_switcher":
        system_handler.handle_open_display_switcher(payload, pipeline, bridge, config)
    elif cmd_type == "coerce_borderless":
        system_handler.handle_coerce_borderless(payload, pipeline, bridge, config)
    elif cmd_type == "restore_borderless":
        system_handler.handle_restore_borderless(payload, pipeline, bridge, config)
    elif cmd_type == "start_benchmark_session":
        system_handler.handle_start_benchmark(payload, pipeline, bridge, config)
    elif cmd_type == "stop_benchmark_session":
        system_handler.handle_stop_benchmark(payload, pipeline, bridge, config)
    elif cmd_type == "start_recording":
        system_handler.handle_start_recording(payload, pipeline, bridge, config)
    elif cmd_type == "stop_recording":
        system_handler.handle_stop_recording(payload, pipeline, bridge, config)
    elif cmd_type == "save_highlight":
        system_handler.handle_save_highlight(payload, pipeline, bridge, config)
    elif cmd_type == "get_recordings":
        system_handler.handle_get_recordings(payload, pipeline, bridge, config)
    elif cmd_type == "delete_recording":
        system_handler.handle_delete_recording(payload, pipeline, bridge, config)
    elif cmd_type == "open_recordings_folder":
        system_handler.handle_open_recordings_folder(payload, pipeline, bridge, config)
    elif cmd_type == "take_screenshot":
        system_handler.handle_take_screenshot(payload, pipeline, bridge, config)
    elif cmd_type == "get_screenshots":
        system_handler.handle_get_screenshots(payload, pipeline, bridge, config)
    elif cmd_type == "get_screenshot_data":
        system_handler.handle_get_screenshot_data(payload, pipeline, bridge, config)
    elif cmd_type == "delete_screenshot":
        system_handler.handle_delete_screenshot(payload, pipeline, bridge, config)
    elif cmd_type == "open_screenshots_folder":
        system_handler.handle_open_screenshots_folder(payload, pipeline, bridge, config)
    elif cmd_type == "set_vision_region":
        system_handler.handle_set_vision_region(payload, pipeline, bridge, config)
    elif cmd_type == "set_vision_classes":
        system_handler.handle_set_vision_classes(payload, pipeline, bridge, config)
    elif cmd_type == "trigger_custom_ocr":
        system_handler.handle_trigger_custom_ocr(payload, pipeline, bridge, config)
    elif cmd_type == "get_detection_heatmap":
        system_handler.handle_get_detection_heatmap(payload, pipeline, bridge, config)
    elif cmd_type == "reset_detection_heatmap":
        system_handler.handle_reset_detection_heatmap(payload, pipeline, bridge, config)
    elif cmd_type == "enable_game_mode":
        system_handler.handle_enable_game_mode(payload, pipeline, bridge, config)
    elif cmd_type == "disable_game_mode":
        system_handler.handle_disable_game_mode(payload, pipeline, bridge, config)
    elif cmd_type == "get_game_mode_status":
        system_handler.handle_get_game_mode_status(payload, pipeline, bridge, config)
    elif cmd_type == "clean_standby_memory":
        system_handler.handle_clean_standby_memory(payload, pipeline, bridge, config)
    elif cmd_type == "get_memory_status":
        system_handler.handle_get_memory_status(payload, pipeline, bridge, config)
    elif cmd_type == "get_memory_diagnostics":
        system_handler.handle_get_memory_diagnostics(payload, pipeline, bridge, config)
    elif cmd_type == "get_memory_optimization_status":
        system_handler.handle_get_memory_optimization_status(payload, pipeline, bridge, config)
    elif cmd_type == "request_safe_memory_optimization":
        system_handler.handle_request_safe_memory_optimization(payload, pipeline, bridge, config)
    elif cmd_type == "get_memory_optimization_history":
        system_handler.handle_get_memory_optimization_history(payload, pipeline, bridge, config)
    elif cmd_type == "analyze_crash_logs":
        system_handler.handle_analyze_crash_logs(payload, pipeline, bridge, config)

    # ── Agent mode / voice commands ───────────────────────────────
    elif cmd_type == "toggle_agent_mode":
        agent_handler.handle_toggle_agent_mode(payload, pipeline, bridge, config)
    elif cmd_type == "set_personality":
        agent_handler.handle_set_personality(payload, pipeline, bridge, config)
    elif cmd_type == "toggle_voice":
        agent_handler.handle_toggle_voice(payload, pipeline, bridge, config)
    elif cmd_type == "stop_voice":
        agent_handler.handle_stop_voice(payload, pipeline, bridge, config)
    elif cmd_type == "confirm_agentic_action":
        agent_handler.handle_confirm_agentic_action(payload, pipeline, bridge, config)

    else:
        logger.debug("Unknown bridge command: %s", cmd_type)
