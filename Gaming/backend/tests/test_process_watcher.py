import unittest
import sys
import os
from unittest.mock import patch, MagicMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from system.process_watcher import ProcessWatcher, resolve_collection_game_name

class TestProcessWatcher(unittest.TestCase):
    def setUp(self):
        # Mock GetForegroundWindow to prevent real window detection during tests
        self.fg_patcher = patch("win32gui.GetForegroundWindow", return_value=0)
        self.fg_patcher.start()
        
        self.registry = [
            {
                "name": "Elden Ring",
                "exe_path": "C:\\Games\\SteamLibrary\\steamapps\\common\\Elden Ring\\Game\\eldenring.exe",
                "install_path": "C:\\Games\\SteamLibrary\\steamapps\\common\\Elden Ring"
            },
            {
                "name": "Valorant",
                "exe_path": "C:\\Riot Games\\VALORANT\\live\\VALORANT.exe",
                "install_path": "C:\\Riot Games\\VALORANT"
            }
        ]

    def tearDown(self):
        self.fg_patcher.stop()

    @patch("psutil.process_iter")
    def test_detect_running_game_registry_match(self, mock_iter):
        # Mock running processes list
        # Simulate that eldenring.exe is running
        mock_proc = MagicMock()
        mock_proc.info = {'name': 'eldenring.exe'}
        mock_proc.pid = 9999
        mock_iter.return_value = [mock_proc]

        watcher = ProcessWatcher(game_registry=self.registry)
        game_info = watcher._detect_running_game()
        
        self.assertIsNotNone(game_info)
        self.assertEqual(game_info["name"], "Elden Ring")
        self.assertEqual(game_info["pid"], 9999)
        self.assertEqual(game_info["source"], "registry")

    @patch("psutil.process_iter")
    def test_detect_running_game_path_match(self, mock_iter):
        # Test matching by sub-folder path (e.g. process starts with install_path)
        mock_proc = MagicMock()
        mock_proc.info = {'name': 'somegame.exe'}
        mock_proc.exe.return_value = "C:\\Games\\SteamLibrary\\steamapps\\common\\Elden Ring\\bin\\somegame.exe"
        mock_proc.pid = 8888
        mock_iter.return_value = [mock_proc]

        watcher = ProcessWatcher(game_registry=self.registry)
        game_info = watcher._detect_running_game()
        
        self.assertIsNotNone(game_info)
        self.assertEqual(game_info["name"], "Elden Ring")
        self.assertEqual(game_info["pid"], 8888)
        self.assertEqual(game_info["source"], "registry_path")

    @patch("psutil.process_iter")
    def test_ignore_browsers_and_launchers(self, mock_iter):
        # Chrome.exe, steam.exe, and rockstar launcher.exe are running, but should be ignored
        proc_chrome = MagicMock()
        proc_chrome.info = {'name': 'chrome.exe'}
        proc_chrome.pid = 1111
        
        proc_steam = MagicMock()
        proc_steam.info = {'name': 'steam.exe'}
        proc_steam.pid = 2222

        proc_rockstar = MagicMock()
        proc_rockstar.info = {'name': 'launcher.exe'}
        proc_rockstar.pid = 3333
        
        mock_iter.return_value = [proc_chrome, proc_steam, proc_rockstar]

        watcher = ProcessWatcher(game_registry=self.registry)
        game_info = watcher._detect_running_game()
        
        self.assertIsNone(game_info)

    @patch("psutil.process_iter")
    def test_ignore_launcher_registry_entry(self, mock_iter):
        # Even if a launcher is in the game registry with type LAUNCHER, it should be ignored
        launcher_registry = list(self.registry) + [
            {
                "name": "Rockstar Games Launcher",
                "exe_path": "C:\\Program Files\\Rockstar Games\\Launcher\\Launcher.exe",
                "install_path": "C:\\Program Files\\Rockstar Games\\Launcher",
                "type": "LAUNCHER"
            }
        ]
        proc_rockstar = MagicMock()
        proc_rockstar.info = {'name': 'launcher.exe'}
        proc_rockstar.pid = 4444
        mock_iter.return_value = [proc_rockstar]

        watcher = ProcessWatcher(game_registry=launcher_registry)
        game_info = watcher._detect_running_game()
        self.assertIsNone(game_info)

    @patch("win32gui.GetForegroundWindow", return_value=12345)
    @patch("win32gui.GetWindowText", return_value="Rockstar Games Launcher")
    @patch("win32process.GetWindowThreadProcessId", return_value=(0, 5555))
    @patch("psutil.Process")
    @patch("psutil.process_iter", return_value=[])
    def test_ignore_rockstar_foreground_window(self, mock_iter, mock_psutil_proc, mock_pid, mock_text, mock_fg):
        mock_proc_instance = MagicMock()
        mock_proc_instance.name.return_value = "Launcher.exe"
        mock_psutil_proc.return_value = mock_proc_instance

        watcher = ProcessWatcher(game_registry=self.registry)
        game_info = watcher._detect_running_game()
        self.assertIsNone(game_info)

    @patch("psutil.process_iter")
    def test_detect_running_game_heuristic(self, mock_iter):
        mock_iter.return_value = [] # No registry matches
        
        watcher = ProcessWatcher(game_registry=self.registry)
        
        # Mock the GPUMonitor heuristic detection
        mock_gpu_monitor = MagicMock()
        mock_gpu_monitor.is_available = True
        mock_gpu_monitor.get_active_graphics_processes.return_value = [
            {"name": "cyberpunk2077.exe", "pid": 1234, "memory_mb": 1500}
        ]
        watcher._gpu_monitor = mock_gpu_monitor
        
        # Mock window minimized check
        with patch.object(watcher, "_is_window_minimized", return_value=False):
            game_info = watcher._detect_running_game()
            
            self.assertIsNotNone(game_info)
            self.assertEqual(game_info["name"], "Cyberpunk2077")
            self.assertEqual(game_info["pid"], 1234)
            self.assertEqual(game_info["source"], "nvidia_neural")

    def test_callbacks_start_stop(self):
        watcher = ProcessWatcher(poll_interval=0.1, game_registry=self.registry)
        self.assertFalse(watcher._running)
        
        # Start and stop loop
        watcher.start()
        self.assertTrue(watcher._running)
        self.assertIsNotNone(watcher._thread)
        self.assertTrue(watcher._thread.is_alive())
        
        watcher.stop()
        self.assertFalse(watcher._running)

    def test_resolve_collection_game_name(self):
        self.assertEqual(
            resolve_collection_game_name("u4.exe", "UNCHARTED: Legacy of Thieves Collection"),
            "Uncharted 4: A Thief's End",
        )
        self.assertEqual(
            resolve_collection_game_name("C:\\Games\\Uncharted\\u4-l.exe", "UNCHARTED: Legacy of Thieves Collection"),
            "Uncharted 4: A Thief's End",
        )
        self.assertEqual(
            resolve_collection_game_name("tll.exe", "UNCHARTED: Legacy of Thieves Collection"),
            "Uncharted: The Lost Legacy",
        )
        self.assertEqual(
            resolve_collection_game_name("tll-l.exe", "UNCHARTED: Legacy of Thieves Collection"),
            "Uncharted: The Lost Legacy",
        )
        self.assertEqual(
            resolve_collection_game_name("eldenring.exe", "Elden Ring"),
            "Elden Ring",
        )

    def test_resolve_collection_universal_window_and_pe_fallback(self):
        # Unknown collection should resolve via live window title when distinct from bundle name
        with patch("win32gui.GetWindowText", return_value="Tomb Raider II Remastered"):
            self.assertEqual(
                resolve_collection_game_name(
                    "tomb123.exe",
                    "Tomb Raider I-III Remastered",
                    hwnd=999,
                ),
                "Tomb Raider II Remastered",
            )

        # Generic window title is ignored and falls back to PE ProductName/FileDescription
        with patch("win32gui.GetWindowText", return_value="UnrealWindow"), patch(
            "system.process_watcher.get_exe_product_name",
            return_value="Spyro 2: Ripto's Rage!",
        ):
            self.assertEqual(
                resolve_collection_game_name(
                    "Spyro-Win64-Shipping.exe",
                    "Spyro Reignited Trilogy",
                    exe_path="C:\\Games\\Spyro\\Spyro-Win64-Shipping.exe",
                    hwnd=999,
                ),
                "Spyro 2: Ripto's Rage!",
            )

        # Non-collection games must keep their registry name even if window title differs
        with patch("win32gui.GetWindowText", return_value="ELDEN RING™"):
            self.assertEqual(
                resolve_collection_game_name("eldenring.exe", "Elden Ring", hwnd=999),
                "Elden Ring",
            )

    @patch("psutil.process_iter")
    def test_detect_uncharted_collection_resolves_actual_game(self, mock_iter):
        uncharted_registry = [
            {
                "name": "UNCHARTED: Legacy of Thieves Collection",
                "exe_path": "C:\\Games\\UNCHARTED Legacy of Thieves Collection\\u4.exe",
                "install_path": "C:\\Games\\UNCHARTED Legacy of Thieves Collection",
            }
        ]

        # Case 1: u4.exe running -> Uncharted 4: A Thief's End (registry match)
        proc_u4 = MagicMock()
        proc_u4.info = {"name": "u4.exe"}
        proc_u4.pid = 7001
        mock_iter.return_value = [proc_u4]

        watcher = ProcessWatcher(game_registry=uncharted_registry)
        game_info = watcher._detect_running_game()
        self.assertIsNotNone(game_info)
        self.assertEqual(game_info["name"], "Uncharted 4: A Thief's End")
        self.assertEqual(game_info["source"], "registry")

        # Case 2: tll.exe running -> Uncharted: The Lost Legacy (registry_path match)
        proc_tll = MagicMock()
        proc_tll.info = {"name": "tll.exe"}
        proc_tll.exe.return_value = "C:\\Games\\UNCHARTED Legacy of Thieves Collection\\tll.exe"
        proc_tll.pid = 7002
        mock_iter.return_value = [proc_tll]

        game_info = watcher._detect_running_game()
        self.assertIsNotNone(game_info)
        self.assertEqual(game_info["name"], "Uncharted: The Lost Legacy")
        self.assertEqual(game_info["source"], "registry_path")

if __name__ == "__main__":
    unittest.main()
