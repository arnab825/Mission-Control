"""
Pydantic v2 Command Schemas for Bridge WebSocket messages.
Enforces strict type, length, format verification, and forbids extraneous keys on incoming client commands.
"""
from typing import Any, Dict, List, Literal, Optional, Tuple
from pydantic import BaseModel, ConfigDict, Field, ValidationError


class BaseCommandPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class EmptyPayload(BaseCommandPayload):
    pass


class ExecutePayload(BaseCommandPayload):
    input: str = Field(min_length=1, max_length=5000)
    sessionId: Optional[str] = Field(default="default", max_length=128)
    userId: Optional[str] = Field(default="guest", max_length=128)
    isAgentic: Optional[bool] = Field(default=None)


class ToggleAgentModePayload(BaseCommandPayload):
    active: bool = Field(default=False)
    userId: Optional[str] = Field(default="guest", max_length=128)


class SetPersonalityPayload(BaseCommandPayload):
    personality: str = Field(min_length=1, max_length=64)


class ToggleVoicePayload(BaseCommandPayload):
    active: bool = Field(default=False)


class RetryMessagePayload(BaseCommandPayload):
    text: str = Field(min_length=1, max_length=5000)
    oldText: Optional[str] = Field(default="", max_length=5000)
    messageId: Optional[Any] = None
    sessionId: Optional[str] = Field(default="default", max_length=128)
    userId: Optional[str] = Field(default="guest", max_length=128)


class LaunchGamePayload(BaseCommandPayload):
    exe_path: str = Field(min_length=1, max_length=500)
    args: Optional[List[str]] = None
    rom_path: Optional[str] = None
    emulator_id: Optional[str] = None
    game_id: Optional[str] = Field(default=None, max_length=128)
    preset_key: Optional[Literal['inherit', 'quality', 'performance', 'balanced', 'latency', 'off']] = 'inherit'


class VerifyGameInstallPayload(BaseCommandPayload):
    exe_path: str = Field(min_length=1, max_length=500)
    game_id: Optional[str] = Field(default=None, max_length=128)


class ConfigureEmulatorPayload(BaseCommandPayload):
    emulator_id: str = Field(min_length=1, max_length=64)
    exe_path: Optional[str] = None
    enabled: Optional[bool] = None
    userId: Optional[str] = Field(default="guest", max_length=128)


class SetRomPathsPayload(BaseCommandPayload):
    paths: List[str] = Field(default_factory=list)
    userId: Optional[str] = Field(default="guest", max_length=128)


class ScanRomsPayload(BaseCommandPayload):
    userId: Optional[str] = Field(default="guest", max_length=128)


class DeleteAccountPayload(BaseCommandPayload):
    userId: str = Field(min_length=1, max_length=128)


class UserIdPayload(BaseCommandPayload):
    userId: Optional[str] = Field(default="guest", max_length=128)


class ChatSessionPayload(BaseCommandPayload):
    sessionId: Optional[str] = Field(default=None, max_length=128)
    title: Optional[str] = Field(default=None, max_length=200)
    userId: Optional[str] = Field(default="guest", max_length=128)


class RenameChatSessionPayload(BaseCommandPayload):
    sessionId: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=200)
    userId: Optional[str] = Field(default="guest", max_length=128)


class FeedbackPayload(BaseCommandPayload):
    sessionId: str = Field(min_length=1, max_length=128)
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    feedback: Optional[str] = Field(default="", max_length=2000)
    userId: Optional[str] = Field(default="guest", max_length=128)


class ConfigPayload(BaseCommandPayload):
    config: Optional[Dict[str, Any]] = None
    settings: Optional[Dict[str, Any]] = None
    userId: Optional[str] = Field(default=None, max_length=128)
    voice: Optional[Dict[str, Any]] = None
    scanner: Optional[Dict[str, Any]] = None
    system: Optional[Dict[str, Any]] = None
    overlay: Optional[Dict[str, Any]] = None
    nvidia: Optional[Dict[str, Any]] = None
    gpu_tuning: Optional[Dict[str, Any]] = None
    theme: Optional[Dict[str, Any]] = None
    capture: Optional[Dict[str, Any]] = None
    vision: Optional[Dict[str, Any]] = None
    privacy: Optional[Dict[str, Any]] = None
    agentic: Optional[Dict[str, Any]] = None
    ai_agent: Optional[Dict[str, Any]] = None


class SetVisionRegionPayload(BaseCommandPayload):
    region: Optional[Dict[str, int]] = None


class SetVisionClassesPayload(BaseCommandPayload):
    filters: Optional[Dict[str, float]] = None
    enabled_classes: Optional[List[str]] = None


class TriggerCustomOCRPayload(BaseCommandPayload):
    roi_name: Optional[str] = Field(default=None, max_length=64)
    roi_coords: Optional[List[float]] = None


class ToggleVisionPipelinePayload(BaseCommandPayload):
    enabled: Optional[bool] = True


class ScanGamesPayload(BaseCommandPayload):
    userId: Optional[str] = Field(default=None, max_length=128)
    forceRefresh: Optional[bool] = False
    is_background: Optional[bool] = False


class SetScanBackgroundPayload(BaseCommandPayload):
    is_background: Optional[bool] = True


class GetCachedGamesPayload(BaseCommandPayload):
    userId: Optional[str] = Field(default=None, max_length=128)
    forceRefresh: Optional[bool] = False


class SetCoolingModePayload(BaseCommandPayload):
    mode: str = Field(min_length=1, max_length=50)
    userId: Optional[str] = Field(default="guest", max_length=128)


class ControllerRumblePayload(BaseCommandPayload):
    left_motor: float = Field(ge=0.0, le=1.0, default=0.5)
    right_motor: float = Field(ge=0.0, le=1.0, default=0.5)
    duration: float = Field(ge=0.0, le=10.0, default=0.5)


class SaveControllerMappingsPayload(BaseCommandPayload):
    bindings: Optional[Dict[str, Any]] = None
    mappings: Optional[Dict[str, Any]] = None
    deadzone: Optional[float] = Field(ge=0.0, le=1.0, default=None)
    trigger_deadzone: Optional[float] = Field(ge=0.0, le=0.5, default=None)
    trigger_curve: Optional[Literal["linear", "hair_trigger", "smooth"]] = None
    per_game_profiles: Optional[Dict[str, Any]] = None


class NodeActionPayload(BaseCommandPayload):
    nodeId: Optional[str] = Field(default=None, max_length=128)
    userId: Optional[str] = Field(default="guest", max_length=128)
    name: Optional[str] = Field(default=None, max_length=100)
    scanPaths: Optional[List[str]] = None


class ModelActionPayload(BaseCommandPayload):
    model_id: str = Field(min_length=1, max_length=128)


class ScanPresetOptimizerPayload(BaseCommandPayload):
    game_path: Optional[str] = Field(default=None, max_length=500)
    game_name: Optional[str] = Field(default=None, max_length=200)
    userId: Optional[str] = Field(default="guest", max_length=128)


class SaveUserAccountPayload(BaseCommandPayload):
    account: Optional[dict] = None
    isActive: Optional[bool] = False


class RemoveUserAccountPayload(BaseCommandPayload):
    key: Optional[str] = None
    userId: Optional[str] = None
    email: Optional[str] = None


class StartRecordingPayload(BaseCommandPayload):
    fps: Optional[int] = Field(default=30, ge=10, le=120)
    quality: Optional[str] = Field(default="high", max_length=32)
    filename: Optional[str] = Field(default=None, max_length=128)


class SaveHighlightPayload(BaseCommandPayload):
    duration: Optional[int] = Field(default=30, ge=5, le=120)
    filename: Optional[str] = Field(default=None, max_length=128)


class DeleteRecordingPayload(BaseCommandPayload):
    filename: str = Field(min_length=1, max_length=256)


class TakeScreenshotPayload(BaseCommandPayload):
    filename: Optional[str] = Field(default=None, max_length=128)
    format: Optional[str] = Field(default="png", max_length=10)


class DeleteScreenshotPayload(BaseCommandPayload):
    filename: str = Field(min_length=1, max_length=256)


class GetScreenshotDataPayload(BaseCommandPayload):
    filename: str = Field(min_length=1, max_length=256)


class EnableGameModePayload(BaseCommandPayload):
    exclusions: Optional[List[str]] = None
    power_mode: Optional[str] = Field(default="max", max_length=32)
    userId: Optional[str] = Field(default=None, max_length=128)


class ConfirmAgenticActionPayload(BaseCommandPayload):
    action_id: Optional[str] = Field(default=None, max_length=128)
    confirmed: bool = True
    userId: Optional[str] = Field(default=None, max_length=128)


class AnalyzeCrashLogsPayload(BaseCommandPayload):
    userId: Optional[str] = Field(default=None, max_length=128)


COMMAND_SCHEMA_MAP = {
    "enable_game_mode": EnableGameModePayload,
    "disable_game_mode": EmptyPayload,
    "get_game_mode_status": EmptyPayload,
    "clean_standby_memory": EmptyPayload,
    "confirm_agentic_action": ConfirmAgenticActionPayload,
    "analyze_crash_logs": AnalyzeCrashLogsPayload,
    "export_agent_session": UserIdPayload,
    "take_screenshot": TakeScreenshotPayload,
    "get_screenshots": EmptyPayload,
    "get_screenshot_data": GetScreenshotDataPayload,
    "delete_screenshot": DeleteScreenshotPayload,
    "open_screenshots_folder": EmptyPayload,
    "start_recording": StartRecordingPayload,
    "stop_recording": EmptyPayload,
    "save_highlight": SaveHighlightPayload,
    "get_recordings": EmptyPayload,
    "delete_recording": DeleteRecordingPayload,
    "open_recordings_folder": EmptyPayload,
    "get_emulation_state": UserIdPayload,
    "configure_emulator": ConfigureEmulatorPayload,
    "set_rom_paths": SetRomPathsPayload,
    "scan_roms": ScanRomsPayload,
    "save_user_account": SaveUserAccountPayload,
    "get_user_accounts": UserIdPayload,
    "remove_user_account": RemoveUserAccountPayload,
    "execute": ExecutePayload,
    "launch_game": LaunchGamePayload,
    "verify_game_install": VerifyGameInstallPayload,
    "delete_account": DeleteAccountPayload,
    "logout_user": UserIdPayload,
    "revert_optimization": UserIdPayload,
    "optimize_system": UserIdPayload,
    "get_session_history": UserIdPayload,
    "get_settings": UserIdPayload,
    "create_chat_session": ChatSessionPayload,
    "delete_chat_session": ChatSessionPayload,
    "rename_chat_session": RenameChatSessionPayload,
    "submit_feedback": FeedbackPayload,
    "update_config": ConfigPayload,
    "save_settings": ConfigPayload,
    "coerce_borderless": EmptyPayload,
    "restore_borderless": EmptyPayload,
    "start_benchmark_session": EmptyPayload,
    "stop_benchmark_session": EmptyPayload,
    "toggle_vision_pipeline": ToggleVisionPipelinePayload,
    "set_vision_region": SetVisionRegionPayload,
    "set_vision_classes": SetVisionClassesPayload,
    "trigger_custom_ocr": TriggerCustomOCRPayload,
    "get_detection_heatmap": EmptyPayload,
    "reset_detection_heatmap": EmptyPayload,
    "scan_games": ScanGamesPayload,
    "set_scan_background": SetScanBackgroundPayload,
    "get_cached_games": GetCachedGamesPayload,
    "set_cooling_mode": SetCoolingModePayload,
    "trigger_controller_rumble": ControllerRumblePayload,
    "save_controller_mappings": SaveControllerMappingsPayload,
    "get_controller_config": EmptyPayload,
    "get_gaming_readiness": ScanGamesPayload,
    "get_nodes": UserIdPayload,
    "register_local_node": UserIdPayload,
    "trigger_node_scan": NodeActionPayload,
    "rename_node": NodeActionPayload,
    "update_node_paths": NodeActionPayload,
    "get_changelogs": EmptyPayload,
    "check_updates": EmptyPayload,
    "check_patches": EmptyPayload,
    "install_update": EmptyPayload,
    "install_yolo_deps": EmptyPayload,
    "download_ai_model": ModelActionPayload,
    "uninstall_ai_model": ModelActionPayload,
    "scan_preset_optimizer": ScanPresetOptimizerPayload,
    "request_state": BaseCommandPayload,
    "toggle_agent_mode": ToggleAgentModePayload,
    "set_personality": SetPersonalityPayload,
    "toggle_voice": ToggleVoicePayload,
    "stop_voice": EmptyPayload,
    "stop_generation": BaseCommandPayload,
    "retry_message": RetryMessagePayload,
}


def validate_bridge_command(cmd_type: str, raw_payload: Any) -> Tuple[bool, Optional[BaseCommandPayload], Optional[str]]:
    """
    Validates an incoming bridge command payload against its registered Pydantic schema.
    Returns (is_valid, validated_data, error_message).
    Strict key matching: any extra unpermitted keys are rejected.
    """
    schema = COMMAND_SCHEMA_MAP.get(cmd_type)
    if not schema:
        # Reject commands with non-dict payloads or unexpected structures
        if raw_payload is not None and not isinstance(raw_payload, dict):
            return False, None, f"Payload for '{cmd_type}' must be a dictionary or null"
        return True, raw_payload, None

    try:
        data = raw_payload if isinstance(raw_payload, dict) else {}
        validated = schema.model_validate(data)
        return True, validated, None
    except ValidationError as e:
        first_error = e.errors()[0] if e.errors() else {}
        msg = f"{first_error.get('loc', ['field'])}: {first_error.get('msg', 'validation error')}"
        return False, None, msg

