"""Unit tests for Wine & Proton compatibility manager."""

import sys
from unittest.mock import patch, MagicMock
from pathlib import Path

from system.wine_proton_manager import WineProtonManager, slugify_game


def test_slugify_game_prevents_path_traversal():
    assert slugify_game("../../etc/passwd") == "etc-passwd"
    assert slugify_game("Elden Ring: Shadow of the Erdtree") == "elden-ring-shadow-of-the-erdtree"
    assert slugify_game("   ") == "default-game"


def test_game_config_persistence_and_env(tmp_path):
    mgr = WineProtonManager(
        config_dir=str(tmp_path / "cfg"),
        prefixes_dir=str(tmp_path / "prefixes"),
    )
    saved = mgr.set_game_config(
        game_title="Elden Ring",
        runner_id="ge-proton",
        exe_path="/games/EldenRing/eldenring.exe",
        dxvk_enabled=True,
        vkd3d_enabled=True,
        dxvk_async=True,
        esync=False,
        fsync=True,
        nvapi=True,
        dll_overrides="dinput8=n,b",
        launch_args="-fullscreen",
    )
    assert saved["slug"] == "elden-ring"
    assert saved["runner_id"] == "ge-proton"
    assert saved["nvapi"] is True

    # Reload from disk to verify persistence
    mgr2 = WineProtonManager(
        config_dir=str(tmp_path / "cfg"),
        prefixes_dir=str(tmp_path / "prefixes"),
    )
    reloaded = mgr2.get_game_config("Elden Ring")
    assert reloaded["dll_overrides"] == "dinput8=n,b"
    assert reloaded["launch_args"] == "-fullscreen"

    env = mgr2.build_environment("Elden Ring")
    assert env["WINEPREFIX"] == reloaded["prefix_path"]
    assert env["PROTON_NO_ESYNC"] == "1"
    assert env["DXVK_ASYNC"] == "1"
    assert env["PROTON_ENABLE_NVAPI"] == "1"
    assert env["WINEDLLOVERRIDES"] == "dinput8=n,b"


def test_ensure_prefix_creates_isolated_dir(tmp_path):
    mgr = WineProtonManager(
        config_dir=str(tmp_path / "cfg"),
        prefixes_dir=str(tmp_path / "prefixes"),
    )
    res = mgr.ensure_prefix("Cyberpunk 2077")
    assert res["exists"] is True
    assert Path(res["prefix_path"]).is_dir()
    assert res["slug"] == "cyberpunk-2077"


def test_diagnose_log_detects_missing_runtimes(tmp_path):
    mgr = WineProtonManager(
        config_dir=str(tmp_path / "cfg"),
        prefixes_dir=str(tmp_path / "prefixes"),
    )
    sample_log = (
        "err:module:import_dll Library vcruntime140_1.dll not found\n"
        "err:module:import_dll Library mscoree.dll not found\n"
        "err:vulkan:vkCreateDevice failed to create device\n"
    )
    findings = mgr.diagnose_log(sample_log)
    categories = {f["category"] for f in findings}
    assert "Visual C++ Runtime" in categories
    assert ".NET Framework / Desktop Runtime" in categories
    assert "Vulkan / DXVK Translation" in categories

    mgr.ensure_prefix("Test Title")
    mgr.get_log_path("Test Title").write_text(sample_log, encoding="utf-8")
    report = mgr.diagnose_game_log("Test Title")
    assert report["has_log"] is True
    assert len(report["findings"]) == 3


def test_launch_command_and_windows_graceful_fallback(tmp_path):
    mgr = WineProtonManager(
        config_dir=str(tmp_path / "cfg"),
        prefixes_dir=str(tmp_path / "prefixes"),
    )
    fake_runner = tmp_path / "proton"
    fake_runner.write_text("#!/bin/sh\n", encoding="utf-8")
    mgr.save_runner_override("ge-proton", exe_path=str(fake_runner))
    mgr.set_game_config(
        "Witcher 3",
        runner_id="ge-proton",
        exe_path=str(tmp_path / "witcher3.exe"),
        launch_args="-skipintro",
    )
    plan = mgr.build_launch_command("Witcher 3")
    assert plan["command"][0] == str(fake_runner.resolve())
    assert plan["command"][1] == "run"
    assert "-skipintro" in plan["command"]

    with patch.object(sys, "platform", "win32"):
        res = mgr.launch_game("Witcher 3")
        assert res["success"] is False
        assert res["platform_supported"] is False
        assert "Linux" in res["error"]


def test_launch_game_linux_spawns_process_with_log(tmp_path):
    mgr = WineProtonManager(
        config_dir=str(tmp_path / "cfg"),
        prefixes_dir=str(tmp_path / "prefixes"),
    )
    fake_runner = tmp_path / "proton"
    fake_runner.write_text("#!/bin/sh\n", encoding="utf-8")
    fake_exe = tmp_path / "game.exe"
    fake_exe.write_bytes(b"MZ")

    mgr.save_runner_override("ge-proton", exe_path=str(fake_runner))
    mgr.set_game_config("Hades", runner_id="ge-proton", exe_path=str(fake_exe))

    with patch.object(sys, "platform", "linux"), patch("system.wine_proton_manager.subprocess.Popen") as mock_popen:
        mock_popen.return_value = MagicMock()
        res = mgr.launch_game("Hades")
        assert res["success"] is True
        assert res["launched"] is True
        assert mock_popen.called


def test_quoted_launch_args_and_validation(tmp_path):
    import pytest

    mgr = WineProtonManager(
        config_dir=str(tmp_path / "cfg"),
        prefixes_dir=str(tmp_path / "prefixes"),
    )
    mgr.set_game_config("Skyrim", launch_args='-profile "My Profile" -fullscreen')
    plan = mgr.build_launch_command("Skyrim", exe_path="/games/skyrim.exe")
    assert plan["command"][-3:] == ["-profile", "My Profile", "-fullscreen"]

    with pytest.raises(ValueError):
        mgr.set_game_config("Skyrim", dll_overrides="bad\nvalue")

    with pytest.raises(ValueError):
        mgr.set_game_config("Skyrim", launch_args='-unclosed "quote')


def test_delete_game_config_and_new_diagnostics(tmp_path):
    mgr = WineProtonManager(
        config_dir=str(tmp_path / "cfg"),
        prefixes_dir=str(tmp_path / "prefixes"),
    )
    mgr.set_game_config("Apex", runner_id="ge-proton")
    assert len(mgr.list_game_configs()) == 1
    assert mgr.delete_game_config("Apex") is True
    assert mgr.delete_game_config("Apex") is False
    assert len(mgr.list_game_configs()) == 0

    mgr.ensure_prefix("Apex")
    mgr.get_log_path("Apex").write_text(
        "err:eac:EasyAntiCheat init failed\nerr:vulkan:vkAllocateMemory failed\n",
        encoding="utf-8",
    )
    report = mgr.diagnose_game_log("Apex")
    categories = {f["category"] for f in report["findings"]}
    assert "Anti-Cheat Runtime" in categories
    assert "Memory / VRAM Allocation" in categories
    assert len(report["log_tail"]) == 2
