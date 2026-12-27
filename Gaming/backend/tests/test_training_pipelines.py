import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from control.commands import CommandHandler
from scripts.agent_dpo_trainer import (
    DOMAIN_DPO_SEEDS,
    evaluate_responses,
    export_datasets,
    load_raw_dpo,
)
from voice.intent_classifier import DEFAULT_INTENT_SEEDS, VoiceIntentClassifier
from voice.voice_manager import VoiceManager


class TestTrainingPipelines(unittest.TestCase):
    def test_dpo_audit_export_and_eval(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            raw = tmp / "raw.jsonl"
            raw.write_text(
                "\n".join([
                    json.dumps({"prompt": "p1", "chosen": "good", "rejected": "bad"}),
                    json.dumps({"prompt": "p1", "chosen": "good", "rejected": "bad"}),  # duplicate
                    json.dumps({"prompt": "p2", "chosen": "same", "rejected": "same"}),  # identical
                    "{bad json",
                ]),
                encoding="utf-8",
            )
            records, stats = load_raw_dpo(raw)
            self.assertEqual(stats["valid"], 1)
            self.assertEqual(stats["duplicates"], 1)
            self.assertEqual(stats["identical_chosen_rejected"], 1)
            self.assertEqual(stats["malformed_json"], 1)
            self.assertEqual(len(records), 1)

            train_n, eval_n = export_datasets(
                raw_path=raw,
                train_dpo_path=tmp / "dpo_train.jsonl",
                eval_dpo_path=tmp / "dpo_eval.jsonl",
                train_sft_path=tmp / "sft_train.jsonl",
            )
            self.assertGreater(train_n, 0)
            self.assertEqual(train_n + eval_n, len(DOMAIN_DPO_SEEDS) + 1)

        report = evaluate_responses(DOMAIN_DPO_SEEDS)
        self.assertEqual(report["passed"], report["total"])

        bad_report = evaluate_responses([
            {"prompt": "run tool", "chosen": "[TOOL_CALL:{invalid_json}]"},
            {"prompt": "in-game voice callout: test", "chosen": "See https://example.com " + "word " * 50},
        ])
        self.assertEqual(bad_report["passed"], 0)

    def test_voice_intent_classifier_and_command_handler(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            model_path = Path(tmpdir) / "intent.json"
            clf = VoiceIntentClassifier()
            counts = clf.train(DEFAULT_INTENT_SEEDS)
            self.assertIn("save_highlight", counts)
            clf.save(model_path)

            loaded = VoiceIntentClassifier.load(model_path)
            intent, conf = loaded.predict("clip that play right now")
            self.assertEqual(intent, "save_highlight")
            self.assertGreaterEqual(conf, 0.42)

            unmatched, _ = loaded.predict("optimize cyberpunk")
            self.assertIsNone(unmatched)

        handler = CommandHandler()
        res_stream = handler.handle_command("turn on twitch stream mode")
        self.assertIn("streaming mode enabled", res_stream.lower())

        res_opt = handler.handle_command("optimize cyberpunk")
        self.assertIn("don't recognize", res_opt.lower())

    def test_voice_manager_tts_lexicon_and_piper_fallback(self):
        vm = VoiceManager(config={"voice": {"enabled": True, "profile": "Tactical (Male)"}})
        vm._tts_loop = MagicMock()
        while not vm.speech_queue.empty():
            vm.speech_queue.get_nowait()

        vm.speak("Running at 120 FPS on dGPU at 82°C using 6 GB VRAM.", force=True)
        queued = vm.speech_queue.get_nowait()
        self.assertIn("frames per second", queued)
        self.assertIn("discrete GPU", queued)
        self.assertIn("82 degrees Celsius", queued)
        self.assertIn("video RAM", queued)

        with patch.object(vm, "_resolve_piper_model", return_value=None):
            self.assertFalse(vm._speak_piper("Hello Mission Control"))


if __name__ == "__main__":
    unittest.main()
