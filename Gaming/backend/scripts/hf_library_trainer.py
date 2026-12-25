"""
Mission Control — Hugging Face Library Classifier Dataset Export, Training & Hub Deploy

Usage:
  1. Export training dataset:
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/hf_library_trainer.py --export
  2. Train local Hugging Face text classifier:
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/hf_library_trainer.py --train
  3. Deploy trained model to Hugging Face Hub (requires HF_TOKEN & HF_TRAIN_REPO in .env):
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/hf_library_trainer.py --push
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")
load_dotenv(BACKEND_DIR.parents[1] / ".env")

DEFAULT_DATASET_PATH = BACKEND_DIR / "data" / "library_training_data.jsonl"
DEFAULT_OUTPUT_DIR = BACKEND_DIR / "models" / "library_classifier"

LABELS = ["GAME", "LAUNCHER", "UNKNOWN"]
LABEL2ID = {label: idx for idx, label in enumerate(LABELS)}
ID2LABEL = {idx: label for idx, label in enumerate(LABELS)}

SEED_EXAMPLES: List[Dict[str, str]] = [
    {"text": "exe=AlanWake.exe | folder=SteamLibrary/steamapps/common/Alan Wake | platform=Steam", "label": "GAME"},
    {"text": "exe=NeedForSpeedHeat.exe | folder=Games/Need for Speed Heat | platform=EA Desktop", "label": "GAME"},
    {"text": "exe=witcher3.exe | folder=GOG Galaxy/Games/The Witcher 3 Wild Hunt/bin/x64 | platform=GOG", "label": "GAME"},
    {"text": "exe=TOTClient-Win64-Shipping.exe | folder=SteamLibrary/steamapps/common/TheOutlastTrials | platform=Steam", "label": "GAME"},
    {"text": "exe=Stray-Win64-Shipping.exe | folder=Games/Stray | source=FITGIRL", "label": "GAME"},
    {"text": "exe=Brothers.exe | folder=Games/Brothers A Tale of Two Sons | source=STANDALONE", "label": "GAME"},
    {"text": "exe=PoliceSimulator-Win64-Shipping.exe | folder=Games/Police Simulator | source=DODI", "label": "GAME"},
    {"text": "exe=steam.exe | folder=Program Files (x86)/Steam | platform=Steam", "label": "LAUNCHER"},
    {"text": "exe=EpicGamesLauncher.exe | folder=Program Files (x86)/Epic Games/Launcher | platform=Epic Games", "label": "LAUNCHER"},
    {"text": "exe=EADesktop.exe | folder=Program Files/Electronic Arts/EA Desktop | platform=EA App", "label": "LAUNCHER"},
    {"text": "exe=UbisoftConnect.exe | folder=Program Files (x86)/Ubisoft/Ubisoft Game Launcher | platform=Ubisoft", "label": "LAUNCHER"},
    {"text": "exe=GalaxyClient.exe | folder=Program Files (x86)/GOG Galaxy | platform=GOG", "label": "LAUNCHER"},
    {"text": "exe=Battle.net.exe | folder=Program Files (x86)/Battle.net | platform=Battle.net", "label": "LAUNCHER"},
    {"text": "exe=UnityCrashHandler64.exe | folder=Games/Stray | product=UnityCrashHandler", "label": "UNKNOWN"},
    {"text": "exe=BootstrapPackagedGame.exe | folder=Games/Engine/Binaries | product=UnrealBootstrap", "label": "UNKNOWN"},
    {"text": "exe=ImgTecTool.exe | folder=Program Files/ImgTec | product=SDK Utility", "label": "UNKNOWN"},
    {"text": "exe=setup.exe | folder=Downloads/Stray [FitGirl Repack] | product=Inno Setup", "label": "UNKNOWN"},
    {"text": "exe=unins000.exe | folder=Games/Need for Speed Heat | product=Uninstaller", "label": "UNKNOWN"},
    {"text": "exe=dxsetup.exe | folder=Games/Alan Wake/_CommonRedist/DirectX | product=DirectX Setup", "label": "UNKNOWN"},
]


def export_dataset(output_path: Path = DEFAULT_DATASET_PATH) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as fh:
        for row in SEED_EXAMPLES:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"[HF] Exported {len(SEED_EXAMPLES)} training examples to {output_path}")
    return output_path


def train_model(
    dataset_path: Path = DEFAULT_DATASET_PATH,
    output_dir: Path = DEFAULT_OUTPUT_DIR,
    base_model: str = "distilbert-base-uncased",
    epochs: int = 3,
) -> Path:
    from datasets import load_dataset
    from transformers import (
        AutoModelForSequenceClassification,
        AutoTokenizer,
        Trainer,
        TrainingArguments,
    )

    if not dataset_path.exists():
        export_dataset(dataset_path)

    ds = load_dataset("json", data_files=str(dataset_path), split="train")
    tokenizer = AutoTokenizer.from_pretrained(base_model)

    def _preprocess(batch):
        enc = tokenizer(batch["text"], truncation=True, padding="max_length", max_length=128)
        enc["labels"] = [LABEL2ID[lbl] for lbl in batch["label"]]
        return enc

    tokenized = ds.map(_preprocess, batched=True, remove_columns=ds.column_names)
    model = AutoModelForSequenceClassification.from_pretrained(
        base_model,
        num_labels=len(LABELS),
        id2label=ID2LABEL,
        label2id=LABEL2ID,
    )

    output_dir.mkdir(parents=True, exist_ok=True)
    args = TrainingArguments(
        output_dir=str(output_dir),
        num_train_epochs=epochs,
        per_device_train_batch_size=8,
        save_strategy="no",
        logging_steps=5,
        report_to="none",
    )
    trainer = Trainer(model=model, args=args, train_dataset=tokenized)
    trainer.train()
    model.save_pretrained(str(output_dir))
    tokenizer.save_pretrained(str(output_dir))
    print(f"[HF] Trained model saved to {output_dir}")
    return output_dir


def push_to_hub(
    model_dir: Path = DEFAULT_OUTPUT_DIR,
    repo_id: str = "",
    token: str = "",
) -> str:
    from huggingface_hub import HfApi

    hf_token = (token or os.environ.get("HF_TOKEN") or "").strip()
    target_repo = (repo_id or os.environ.get("HF_TRAIN_REPO") or "").strip()
    if not hf_token:
        raise RuntimeError("HF_TOKEN is required in environment or .env to deploy to Hugging Face Hub.")
    if not target_repo:
        raise RuntimeError("HF_TRAIN_REPO or --repo-id (e.g. username/mission-control-library-classifier) is required.")
    if not model_dir.exists():
        raise FileNotFoundError(f"Trained model directory not found at {model_dir}. Run --train first.")

    api = HfApi(token=hf_token)
    api.create_repo(repo_id=target_repo, repo_type="model", exist_ok=True)
    api.upload_folder(
        folder_path=str(model_dir),
        repo_id=target_repo,
        repo_type="model",
    )
    url = f"https://huggingface.co/{target_repo}"
    print(f"[HF] Deployed model to {url}")
    return url


def main() -> None:
    parser = argparse.ArgumentParser(description="Mission Control Hugging Face Library Trainer & Hub Deployer")
    parser.add_argument("--export", action="store_true", help="Export Library classification JSONL dataset")
    parser.add_argument("--train", action="store_true", help="Train local Hugging Face sequence classifier")
    parser.add_argument("--push", action="store_true", help="Push trained model to Hugging Face Hub")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET_PATH)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--base-model", type=str, default="distilbert-base-uncased")
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--repo-id", type=str, default="")
    args = parser.parse_args()

    if not (args.export or args.train or args.push):
        parser.print_help()
        return
    if args.export:
        export_dataset(args.dataset)
    if args.train:
        train_model(args.dataset, args.output_dir, base_model=args.base_model, epochs=args.epochs)
    if args.push:
        push_to_hub(args.output_dir, repo_id=args.repo_id)


if __name__ == "__main__":
    main()
