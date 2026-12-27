"""
Mission Control — Voice Intent & Piper TTS Training / Provisioning CLI

Usage:
  1. Export voice intent dataset (data/voice_intents.jsonl):
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/voice_trainer.py --export-intents
  2. Train voice intent classifier (models/voice_intent_model.json):
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/voice_trainer.py --train-intents
  3. Evaluate voice intent classifier on paraphrase test cases:
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/voice_trainer.py --eval-intents
  4. List installed Piper ONNX voices:
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/voice_trainer.py --list-piper
  5. Download a Piper ONNX voice (ryan, amy, lessac, danny):
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/voice_trainer.py --download-piper ryan
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Dict, List

import requests

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from voice.intent_classifier import (
    DEFAULT_INTENT_SEEDS,
    DEFAULT_MODEL_PATH,
    VoiceIntentClassifier,
)

DEFAULT_INTENTS_PATH = BACKEND_DIR / "data" / "voice_intents.jsonl"
DEFAULT_PIPER_DIR = BACKEND_DIR / "models" / "piper"

PIPER_VOICE_URLS: Dict[str, Dict[str, str]] = {
    "ryan": {
        "filename": "en_US-ryan-medium.onnx",
        "onnx": "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ryan/medium/en_US-ryan-medium.onnx",
        "json": "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ryan/medium/en_US-ryan-medium.onnx.json",
    },
    "amy": {
        "filename": "en_US-amy-medium.onnx",
        "onnx": "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/amy/medium/en_US-amy-medium.onnx",
        "json": "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/amy/medium/en_US-amy-medium.onnx.json",
    },
    "lessac": {
        "filename": "en_US-lessac-medium.onnx",
        "onnx": "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx",
        "json": "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json",
    },
    "danny": {
        "filename": "en_US-danny-low.onnx",
        "onnx": "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/danny/low/en_US-danny-low.onnx",
        "json": "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/danny/low/en_US-danny-low.onnx.json",
    },
}

EVAL_PARAPHRASES: List[Dict[str, str]] = [
    {"text": "turn on twitch stream mode", "intent": "enable_streaming"},
    {"text": "begin capturing my gameplay", "intent": "start_recording"},
    {"text": "finish capturing gameplay video", "intent": "stop_recording"},
    {"text": "clip that play right now", "intent": "save_highlight"},
    {"text": "grab a screen capture", "intent": "take_screenshot"},
    {"text": "check my graphics card thermals", "intent": "gpu_status"},
    {"text": "what voice macros are available", "intent": "list_macros"},
]


def export_intents(output_path: Path = DEFAULT_INTENTS_PATH) -> Path:
    existing: List[Dict[str, str]] = []
    seen = set()
    if output_path.exists():
        for line in output_path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            try:
                row = json.loads(line)
                key = (row["text"].strip().lower(), row["intent"].strip())
                if key not in seen:
                    seen.add(key)
                    existing.append({"text": row["text"].strip(), "intent": row["intent"].strip()})
            except Exception:
                continue

    for row in DEFAULT_INTENT_SEEDS:
        key = (row["text"].strip().lower(), row["intent"].strip())
        if key not in seen:
            seen.add(key)
            existing.append(row)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as fh:
        for row in existing:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"[VoiceTrainer] Exported {len(existing)} intent samples to {output_path}")
    return output_path


def train_intents(
    dataset_path: Path = DEFAULT_INTENTS_PATH,
    model_path: Path = DEFAULT_MODEL_PATH,
) -> Path:
    if not dataset_path.exists():
        export_intents(dataset_path)

    samples = [
        json.loads(line)
        for line in dataset_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    clf = VoiceIntentClassifier()
    counts = clf.train(samples)
    clf.save(model_path)
    print(f"[VoiceTrainer] Trained voice intent model ({sum(counts.values())} samples, {len(counts)} intents) -> {model_path}")
    return model_path


def eval_intents(model_path: Path = DEFAULT_MODEL_PATH) -> float:
    clf = VoiceIntentClassifier.load_or_default(model_path)
    correct = 0
    for item in EVAL_PARAPHRASES:
        pred, conf = clf.predict(item["text"])
        ok = pred == item["intent"]
        if ok:
            correct += 1
        print(f"  [{'PASS' if ok else 'FAIL'}] '{item['text']}' -> {pred} (conf={conf}, expected={item['intent']})")
    acc = correct / len(EVAL_PARAPHRASES)
    print(f"[VoiceTrainer] Intent Eval Accuracy: {correct}/{len(EVAL_PARAPHRASES)} ({acc * 100:.1f}%)")
    return acc


def list_piper(piper_dir: Path = DEFAULT_PIPER_DIR) -> List[str]:
    piper_dir.mkdir(parents=True, exist_ok=True)
    files = sorted(p.name for p in piper_dir.glob("*.onnx"))
    print(f"[VoiceTrainer] Installed Piper ONNX models in {piper_dir}: {files or 'none'}")
    print(f"[VoiceTrainer] Downloadable voice keys: {list(PIPER_VOICE_URLS.keys())}")
    return files


def download_piper(voice_key: str, piper_dir: Path = DEFAULT_PIPER_DIR) -> Path:
    key = voice_key.lower().strip()
    if key not in PIPER_VOICE_URLS:
        raise ValueError(f"Unknown Piper voice '{voice_key}'. Choose from: {list(PIPER_VOICE_URLS.keys())}")
    meta = PIPER_VOICE_URLS[key]
    piper_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = piper_dir / meta["filename"]
    json_path = piper_dir / f"{meta['filename']}.json"

    for url, dest in [(meta["onnx"], onnx_path), (meta["json"], json_path)]:
        print(f"[VoiceTrainer] Downloading {dest.name}...")
        r = requests.get(url, timeout=60, stream=True)
        r.raise_for_status()
        with dest.open("wb") as fh:
            for chunk in r.iter_content(chunk_size=65536):
                if chunk:
                    fh.write(chunk)
    print(f"[VoiceTrainer] Piper voice ready at {onnx_path}")
    return onnx_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Mission Control Voice Intent & Piper TTS Trainer")
    parser.add_argument("--export-intents", action="store_true")
    parser.add_argument("--train-intents", action="store_true")
    parser.add_argument("--eval-intents", action="store_true")
    parser.add_argument("--list-piper", action="store_true")
    parser.add_argument("--download-piper", type=str, default="")
    args = parser.parse_args()

    if not any([args.export_intents, args.train_intents, args.eval_intents, args.list_piper, args.download_piper]):
        parser.print_help()
        return

    if args.export_intents:
        export_intents()
    if args.train_intents:
        train_intents()
    if args.eval_intents:
        eval_intents()
    if args.list_piper:
        list_piper()
    if args.download_piper:
        download_piper(args.download_piper)


if __name__ == "__main__":
    main()
