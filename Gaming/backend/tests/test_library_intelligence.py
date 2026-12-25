import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from system.library_classifier import (
    CLASSIFICATION_GAME,
    CLASSIFICATION_LAUNCHER,
    CLASSIFICATION_UNKNOWN,
    classify_candidate,
)
from system.library_ai import LibraryAIClassifier, validate_ai_classification
from system.metadata_enrichment import MetadataEnrichmentService, title_similarity
from system.artwork_resolver import resolve_artwork
from system.game_scanner import GameScanner
from handlers.game_handler import handle_add_manual_game, handle_update_game_metadata


class TestLibraryClassification(unittest.TestCase):
    def test_launchers_classified_correctly(self):
        for name, platform, exe in [
            ("Steam", "Steam", r"C:\Program Files (x86)\Steam\steam.exe"),
            ("Epic Games", "Epic Games", r"C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe"),
            ("Xbox", "Xbox", "xbox:"),
        ]:
            res = classify_candidate({"name": name, "platform": platform, "exe_path": exe, "type": "LAUNCHER"})
            self.assertEqual(res["classification"], CLASSIFICATION_LAUNCHER, f"{name} should be LAUNCHER")
            self.assertEqual(res["genre"], "PLATFORM")

    def test_legitimate_games_classified_correctly(self):
        for title, platform, source, app_id in [
            ("Alan Wake", "Steam", "steam_acf", "108710"),
            ("Need for Speed Heat", "Steam", "steam_acf", "1222680"),
            ("The Witcher 3: Wild Hunt", "GOG Galaxy", "gog_manifest", None),
        ]:
            res = classify_candidate({
                "name": title,
                "platform": platform,
                "source": source,
                "steam_app_id": app_id,
                "type": "GAME",
            })
            self.assertEqual(res["classification"], CLASSIFICATION_GAME, f"{title} should be GAME")

    def test_emulated_games_remain_visible(self):
        res = classify_candidate({
            "name": "Super Mario Odyssey",
            "platform": "Switch",
            "is_emulated": True,
            "rom_path": r"D:\ROMs\Switch\odyssey.nsp",
        })
        self.assertEqual(res["classification"], CLASSIFICATION_GAME)

    def test_unity_crash_handler_excluded(self):
        res = classify_candidate({
            "name": "UnityCrashHandler64",
            "platform": "Local",
            "exe_path": r"D:\Games\SomeGame\UnityCrashHandler64.exe",
            "source": "deep_scan",
        })
        self.assertEqual(res["classification"], CLASSIFICATION_UNKNOWN)
        self.assertFalse(res["needs_ai"])

    def test_bootstrap_packaged_game_not_classified_as_game(self):
        res = classify_candidate({
            "name": "BootstrapPackagedGame",
            "platform": "Local",
            "exe_path": r"D:\Games\MyUEGame\BootstrapPackagedGame.exe",
            "source": "deep_scan",
        })
        self.assertEqual(res["classification"], CLASSIFICATION_UNKNOWN)

    def test_unknown_and_imgtec_executables_excluded(self):
        res_imgtec = classify_candidate({
            "name": "ImgTec",
            "platform": "Local",
            "exe_path": r"C:\Tools\ImgTec\tool.exe",
            "source": "deep_scan",
        })
        self.assertEqual(res_imgtec["classification"], CLASSIFICATION_UNKNOWN)

        res_unverified = classify_candidate({
            "name": "RandomHelperTool",
            "platform": "Local",
            "exe_path": r"C:\DoesNotExist\helper.exe",
            "source": "deep_scan",
        })
        self.assertEqual(res_unverified["classification"], CLASSIFICATION_UNKNOWN)


class TestLibraryAIAndBoundaries(unittest.TestCase):
    def test_hf_failure_does_not_break_library(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            ai = LibraryAIClassifier(cache_path=Path(tmpdir) / "ai_cache.json")
            ai.enabled = True
            ai.token = "hf_test_token"
            with patch("urllib.request.urlopen", side_effect=TimeoutError("HF timeout")):
                res = ai.classify_uncertain({"name": "MysteryGame", "platform": "Local"})
            self.assertIsNone(res)

    def test_low_confidence_ai_response_becomes_unknown(self):
        validated = validate_ai_classification({
            "classification": "GAME",
            "normalized_name": "UncertainApp",
            "genre": "Action",
            "platform": "Local",
            "confidence": 0.42,
            "reason": "Weak signal",
        })
        self.assertIsNotNone(validated)
        self.assertEqual(validated["classification"], CLASSIFICATION_UNKNOWN)

    def test_other_modules_never_invoke_library_ai(self):
        backend_root = Path(__file__).resolve().parent.parent
        forbidden_dirs = ["ai_brain", "handlers", "nvidia", "capture", "control", "vision", "voice"]
        for d in forbidden_dirs:
            dir_path = backend_root / d
            if not dir_path.exists():
                continue
            for py_file in dir_path.rglob("*.py"):
                content = py_file.read_text(encoding="utf-8", errors="ignore")
                self.assertNotIn("LibraryAIClassifier", content, f"{py_file} must not reference LibraryAIClassifier")
                self.assertNotIn("library_ai", content, f"{py_file} must not import library_ai")


class TestMetadataAndArtwork(unittest.TestCase):
    def test_metadata_provider_failure_graceful(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            svc = MetadataEnrichmentService(cache_path=Path(tmpdir) / "meta_cache.json")
            svc.sgdb_api_key = "test_key"
            with patch("urllib.request.urlopen", side_effect=OSError("Offline")):
                res = svc.enrich_game({"name": "Alan Wake", "platform": "Steam", "id": "108710"})
            self.assertIsInstance(res, dict)

    def test_title_similarity_rejects_unrelated_games(self):
        self.assertGreater(title_similarity("Alan Wake", "Alan Wake"), 0.99)
        self.assertLess(title_similarity("Alan Wake", "Cyberpunk 2077"), 0.4)

    def test_artwork_resolution_priority_and_placeholder(self):
        # Missing artwork falls back to placeholder (not dicebear)
        art_missing = resolve_artwork({"name": "Custom Indie Game", "platform": "Local"})
        self.assertEqual(art_missing["artwork_source"], "placeholder")
        self.assertIsNone(art_missing["cover_url"])

        # Verified Steam app id uses official store artwork
        art_steam = resolve_artwork({"name": "Need for Speed Heat", "platform": "Steam", "id": "1222680"})
        self.assertEqual(art_steam["artwork_source"], "official_store")
        self.assertIn("1222680/header.jpg", art_steam["cover_url"])

        # Launcher uses bundled launcher logo
        art_launcher = resolve_artwork({"name": "Steam", "platform": "Steam", "classification": "LAUNCHER"})
        self.assertEqual(art_launcher["artwork_source"], "bundled_launcher")
        self.assertEqual(art_launcher["cover_url"], "/launchers/steam.png")


class TestRepackStandaloneAndManual(unittest.TestCase):
    def _make_dummy_file(self, path: Path, size_mb: float = 0.1):
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "wb") as f:
            if size_mb > 0:
                f.seek(int(size_mb * 1024 * 1024) - 1)
            f.write(b"\0")

    def test_fitgirl_installed_game_and_installer_exclusion(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            game_dir = Path(tmpdir) / "Games" / "Alan Wake [FitGirl Repack]"
            self._make_dummy_file(game_dir / "fg-01.bin", 0.01)
            self._make_dummy_file(game_dir / "Verify BIN files before installation.bat", 0.01)
            self._make_dummy_file(game_dir / "QuickSFV.exe", 0.2)
            self._make_dummy_file(game_dir / "unins000.exe", 1.5)
            self._make_dummy_file(game_dir / "setup.exe", 2.0)
            game_exe = game_dir / "AlanWake.exe"
            self._make_dummy_file(game_exe, 20.0)

            res_game = classify_candidate({
                "name": game_dir.name,
                "platform": "Local",
                "install_path": str(game_dir),
                "exe_path": str(game_exe),
                "source": "deep_scan",
            })
            self.assertEqual(res_game["classification"], CLASSIFICATION_GAME)
            self.assertEqual(res_game["installation_source"], "FITGIRL")
            self.assertEqual(res_game["normalized_name"], "Alan Wake")

            for bad_exe in ("setup.exe", "unins000.exe", "QuickSFV.exe"):
                res_bad = classify_candidate({
                    "name": Path(bad_exe).stem,
                    "platform": "Local",
                    "install_path": str(game_dir),
                    "exe_path": str(game_dir / bad_exe),
                    "source": "deep_scan",
                })
                self.assertEqual(res_bad["classification"], CLASSIFICATION_UNKNOWN, f"{bad_exe} must be UNKNOWN")

            scanner = GameScanner()
            best = scanner._select_best_exe(
                [game_dir / "setup.exe", game_dir / "unins000.exe", game_dir / "QuickSFV.exe", game_exe],
                "Alan Wake",
            )
            self.assertEqual(Path(best).resolve(), game_exe.resolve())

    def test_dodi_and_standalone_game_detection(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            dodi_dir = Path(tmpdir) / "Games" / "Stray [DODI Repack]"
            dodi_exe = dodi_dir / "Stray.exe"
            self._make_dummy_file(dodi_dir / "unins000.exe", 1.2)
            self._make_dummy_file(dodi_exe, 18.0)
            res_dodi = classify_candidate({
                "name": dodi_dir.name,
                "platform": "Local",
                "install_path": str(dodi_dir),
                "exe_path": str(dodi_exe),
                "source": "deep_scan",
            })
            self.assertEqual(res_dodi["classification"], CLASSIFICATION_GAME)
            self.assertEqual(res_dodi["installation_source"], "DODI")
            self.assertEqual(res_dodi["normalized_name"], "Stray")

            solo_dir = Path(tmpdir) / "Games" / "Hollow Knight"
            solo_exe = solo_dir / "hollow_knight.exe"
            self._make_dummy_file(solo_dir / "steam_emu.ini", 0.01)
            self._make_dummy_file(solo_exe, 16.0)
            res_solo = classify_candidate({
                "name": "Hollow Knight",
                "platform": "Local",
                "install_path": str(solo_dir),
                "exe_path": str(solo_exe),
                "source": "deep_scan",
            })
            self.assertEqual(res_solo["classification"], CLASSIFICATION_GAME)
            self.assertEqual(res_solo["installation_source"], "STANDALONE")

    def test_steam_and_epic_installation_source(self):
        res_steam = classify_candidate({"name": "Need for Speed Heat", "platform": "Steam", "steam_app_id": "1222680"})
        self.assertEqual(res_steam["installation_source"], "STEAM")
        res_epic = classify_candidate({"name": "Alan Wake 2", "platform": "Epic Games", "source": "epic_manifest"})
        self.assertEqual(res_epic["installation_source"], "EPIC")

    def test_exe_name_alone_does_not_force_fitgirl_source(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            plain_dir = Path(tmpdir) / "Games" / "GenericGame"
            fake_exe = plain_dir / "fitgirl_helper.exe"
            self._make_dummy_file(fake_exe, 16.0)
            res = classify_candidate({
                "name": "GenericGame",
                "platform": "Local",
                "install_path": str(plain_dir),
                "exe_path": str(fake_exe),
                "source": "deep_scan",
            })
            self.assertNotEqual(res["installation_source"], "FITGIRL")

    def test_manual_game_addition_and_metadata_edit(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cfg = {"system": {"app_data_path": tmpdir}}
            game_dir = Path(tmpdir) / "CustomGame"
            game_exe = game_dir / "CustomGame.exe"
            self._make_dummy_file(game_exe, 1.0)
            bridge = type("B", (), {"state": {}, "update_state": lambda self, d: self.state.update(d)})()
            session = {}

            # Reject nonexistent exe
            handle_add_manual_game({"title": "Bad", "exe_path": str(game_dir / "missing.exe")}, None, bridge, cfg, session)
            self.assertFalse(bridge.state["manual_game_status"]["success"])

            # Add valid standalone/repack game
            handle_add_manual_game({
                "title": "Custom Game",
                "exe_path": str(game_exe),
                "install_path": str(game_dir),
                "installation_source": "FITGIRL",
                "genre": "RPG",
            }, None, bridge, cfg, session)
            self.assertTrue(bridge.state["manual_game_status"]["success"])
            added = bridge.state["manual_game_status"]["game"]
            self.assertEqual(added["installation_source"], "FITGIRL")
            self.assertEqual(added["genre"], "RPG")

            # Edit metadata
            handle_update_game_metadata({
                "id": added["id"],
                "title": "Custom Game Definitive",
                "genre": "Adventure",
                "installation_source": "STANDALONE",
            }, None, bridge, cfg, session)
            self.assertTrue(bridge.state["manual_game_status"]["success"])
            edited = bridge.state["manual_game_status"]["game"]
            self.assertEqual(edited["name"], "Custom Game Definitive")
            self.assertEqual(edited["genre"], "Adventure")
            self.assertEqual(edited["installation_source"], "STANDALONE")

    def test_duplicate_detection_across_sources(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            scanner = GameScanner(config={"system": {"app_data_path": tmpdir}})
            exe1 = Path(tmpdir) / "steam" / "AlanWake.exe"
            exe2 = Path(tmpdir) / "epic" / "AlanWake.exe"
            self._make_dummy_file(exe1, 0.5)
            self._make_dummy_file(exe2, 0.5)
            g1 = {"name": "Alan Wake", "platform": "Steam", "id": "108710", "install_path": str(exe1.parent), "exe_path": str(exe1), "type": "GAME"}
            g2 = {"name": "Alan Wake", "platform": "Epic Games", "id": "aw_epic", "install_path": str(exe2.parent), "exe_path": str(exe2), "type": "GAME"}
            scanner.save_games_to_cache([g1, g2])
            merged = scanner.load_cached_games()
            self.assertEqual(len(merged), 1)
            self.assertEqual(len(merged[0].get("installations", [])), 2)


if __name__ == "__main__":
    unittest.main()
