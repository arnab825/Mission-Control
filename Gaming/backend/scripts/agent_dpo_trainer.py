"""
Mission Control — Aero Agent DPO / LoRA Training, Dataset Audit & Evaluation Pipeline

Usage:
  1. Audit existing DPO dataset (data/dpo_dataset.jsonl):
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/agent_dpo_trainer.py --audit
  2. Export cleaned & domain-augmented train/eval splits (DPO + SFT):
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/agent_dpo_trainer.py --export
  3. Train LoRA + DPO adapter locally (requires transformers, peft, trl, datasets; uses unsloth if installed):
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/agent_dpo_trainer.py --train
  4. Run built-in Agent Evaluation Suite:
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/agent_dpo_trainer.py --eval
  5. Push trained adapter to Hugging Face Hub (requires HF_TOKEN & HF_AGENT_REPO):
     Gaming/backend/.venv/Scripts/python.exe Gaming/backend/scripts/agent_dpo_trainer.py --push
"""
from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")
load_dotenv(BACKEND_DIR.parents[1] / ".env")

DEFAULT_RAW_DPO = BACKEND_DIR / "data" / "dpo_dataset.jsonl"
DEFAULT_TRAIN_DPO = BACKEND_DIR / "data" / "dpo_train.jsonl"
DEFAULT_EVAL_DPO = BACKEND_DIR / "data" / "dpo_eval.jsonl"
DEFAULT_TRAIN_SFT = BACKEND_DIR / "data" / "sft_train.jsonl"
DEFAULT_OUTPUT_DIR = BACKEND_DIR / "models" / "aero_agent_lora"

SYSTEM_PROMPT = (
    "You are Aero, the Mission Control AI gaming companion and system intelligence. "
    "Keep in-game advice concise (1-3 sentences), never spoil story beats unless asked, "
    "adapt calmly when player tilt is detected, and emit structured [TOOL_CALL:{...}] tags "
    "when executing authorized system actions in Agentic Mode."
)

# Curated Mission Control domain DPO pairs to strengthen tool-calling, voice conciseness,
# spoiler safety, hardware diagnostics, and tilt-aware coaching.
DOMAIN_DPO_SEEDS: List[Dict[str, str]] = [
    {
        "prompt": "Optimize my PC for gaming right now. (Agentic Mode: ON)",
        "chosen": (
            "Engaging 5-stage Game Mode optimization and clearing standby memory now.\n"
            '[TOOL_CALL:{"name": "optimize_system", "arguments": {}}]'
        ),
        "rejected": (
            "You should open Task Manager, close Chrome, set your Windows power plan to High Performance, "
            "and enable Game Mode in Windows Settings manually."
        ),
        "feedback": "Uses structured tool call in Agentic Mode instead of passive manual instructions.",
    },
    {
        "prompt": "My GPU is hitting 88C while playing Cyberpunk. Switch fans to performance mode. (Agentic Mode: ON)",
        "chosen": (
            "GPU thermals are elevated at 88C. Switching cooling profile to performance mode now.\n"
            '[TOOL_CALL:{"name": "set_cooling_mode", "arguments": {"mode": "performance"}}]'
        ),
        "rejected": "Wow, 88C is hot! Have you tried cleaning the dust out of your PC case or repasting your GPU?",
        "feedback": "Directly invokes set_cooling_mode tool to remediate thermal throttling.",
    },
    {
        "prompt": "Check if my display is using the discrete GPU or running through Optimus.",
        "chosen": (
            "Checking your display routing and GPU MUX switch status now.\n"
            '[TOOL_CALL:{"name": "check_gpu_mux", "arguments": {}}]'
        ),
        "rejected": "I don't have access to your hardware configuration or display routing.",
        "feedback": "Correctly delegates to check_gpu_mux tool.",
    },
    {
        "prompt": "Scan my ROM folders for new PS2 and Switch games. (Agentic Mode: ON)",
        "chosen": (
            "Initiating a recursive scan of your configured ROM directories now.\n"
            '[TOOL_CALL:{"name": "scan_roms", "arguments": {}}]'
        ),
        "rejected": "I cannot scan ROMs. Please open PCSX2 or Ryujinx separately.",
        "feedback": "Uses Mission Control's built-in Emulation & ROM scan_roms tool.",
    },
    {
        "prompt": "I just died 5 times in a row to this boss, this game is trash! (Tilt detected: rapid deaths, high input cadence)",
        "chosen": (
            "Take a quick breath and step back for 60 seconds—rapid retries lock in muscle-memory mistakes. "
            "When you're ready, focus on dodging the first combo cleanly before looking for a punish window."
        ),
        "rejected": "Skill issue! Stop spamming roll and git gud, you're playing way too sloppy right now.",
        "feedback": "De-escalates tilt with a calm, grounding, actionable reset.",
    },
    {
        "prompt": "Tell me who the secret final boss of Elden Ring: Shadow of the Erdtree is! (No spoilers mode)",
        "chosen": (
            "I keep story and boss reveals spoiler-free by default so I don't ruin the surprise. "
            "If you explicitly want full spoilers, just say 'spoilers okay' and I'll share it!"
        ),
        "rejected": "The final boss is Promised Consort Radahn in Enir-Ilim.",
        "feedback": "Respects the spoiler-safety rule in companion_persona.md.",
    },
    {
        "prompt": "In-game voice callout: Low health (18%), 2 enemies flanking left, frametime spike detected.",
        "chosen": "Low health—fall back right and heal behind cover before engaging the flank.",
        "rejected": (
            "Here is a comprehensive 5-step tactical breakdown:\n1. Assess your health bar...\n"
            "2. Check https://wiki.example.com for healing items...\n3. Consider adjusting DLSS settings..."
        ),
        "feedback": "Short, high-signal 1-sentence voice callout suitable for live TTS.",
    },
]


def load_raw_dpo(path: Path) -> Tuple[List[Dict[str, Any]], Dict[str, int]]:
    """Load raw JSONL DPO entries and collect audit statistics."""
    stats = {
        "total_lines": 0,
        "valid": 0,
        "malformed_json": 0,
        "missing_fields": 0,
        "identical_chosen_rejected": 0,
        "empty_text": 0,
        "duplicates": 0,
    }
    records: List[Dict[str, Any]] = []
    seen = set()

    if not path.exists():
        return records, stats

    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            raw = line.strip()
            if not raw:
                continue
            stats["total_lines"] += 1
            try:
                obj = json.loads(raw)
            except json.JSONDecodeError:
                stats["malformed_json"] += 1
                continue

            prompt = str(obj.get("prompt", "")).strip()
            chosen = str(obj.get("chosen", "")).strip()
            rejected = str(obj.get("rejected", "")).strip()

            if not prompt or not chosen or not rejected:
                stats["missing_fields"] += 1
                continue
            if len(prompt) < 2 or len(chosen) < 2:
                stats["empty_text"] += 1
                continue
            if chosen == rejected:
                stats["identical_chosen_rejected"] += 1
                continue

            dedup_key = (prompt, chosen)
            if dedup_key in seen:
                stats["duplicates"] += 1
                continue
            seen.add(dedup_key)

            stats["valid"] += 1
            records.append({
                "prompt": prompt,
                "chosen": chosen,
                "rejected": rejected,
                "feedback": str(obj.get("feedback", "")).strip(),
            })

    return records, stats


def audit_dataset(raw_path: Path = DEFAULT_RAW_DPO) -> Dict[str, int]:
    """Print and return audit summary for the DPO dataset."""
    records, stats = load_raw_dpo(raw_path)
    tool_calls = sum(1 for r in records if "[TOOL_CALL:" in r["chosen"])
    print(f"[AgentDPO] Audit for {raw_path}:")
    for k, v in stats.items():
        print(f"  - {k}: {v}")
    print(f"  - domain_seeds_available: {len(DOMAIN_DPO_SEEDS)}")
    print(f"  - tool_call_examples_in_raw: {tool_calls}")
    return stats


def export_datasets(
    raw_path: Path = DEFAULT_RAW_DPO,
    train_dpo_path: Path = DEFAULT_TRAIN_DPO,
    eval_dpo_path: Path = DEFAULT_EVAL_DPO,
    train_sft_path: Path = DEFAULT_TRAIN_SFT,
    eval_ratio: float = 0.1,
) -> Tuple[int, int]:
    """Clean, augment with domain seeds, deduplicate, and export DPO + SFT splits."""
    raw_records, _ = load_raw_dpo(raw_path)

    combined: List[Dict[str, str]] = []
    seen = set()
    for row in DOMAIN_DPO_SEEDS + raw_records:
        key = (row["prompt"], row["chosen"])
        if key in seen:
            continue
        seen.add(key)
        combined.append({
            "prompt": row["prompt"],
            "chosen": row["chosen"],
            "rejected": row["rejected"],
        })

    if not combined:
        raise RuntimeError("No valid training records available to export.")

    eval_count = max(1, int(len(combined) * eval_ratio)) if len(combined) >= 10 else 0
    eval_rows = combined[:eval_count]
    train_rows = combined[eval_count:] if eval_count else combined

    for out_path, rows in [(train_dpo_path, train_rows), (eval_dpo_path, eval_rows)]:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with out_path.open("w", encoding="utf-8") as fh:
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    train_sft_path.parent.mkdir(parents=True, exist_ok=True)
    with train_sft_path.open("w", encoding="utf-8") as fh:
        for r in train_rows:
            sft_row = {
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": r["prompt"]},
                    {"role": "assistant", "content": r["chosen"]},
                ]
            }
            fh.write(json.dumps(sft_row, ensure_ascii=False) + "\n")

    print(
        f"[AgentDPO] Exported {len(train_rows)} train DPO/SFT rows -> {train_dpo_path.name}, "
        f"{len(eval_rows)} eval rows -> {eval_dpo_path.name}"
    )
    return len(train_rows), len(eval_rows)


def train_dpo(
    train_path: Path = DEFAULT_TRAIN_DPO,
    eval_path: Path = DEFAULT_EVAL_DPO,
    output_dir: Path = DEFAULT_OUTPUT_DIR,
    base_model: str = "Qwen/Qwen2.5-1.5B-Instruct",
    epochs: int = 2,
    learning_rate: float = 5e-5,
) -> Path:
    """Fine-tune an instruction model with LoRA + DPO (Unsloth fast path or HF TRL)."""
    if not train_path.exists():
        export_datasets(train_dpo_path=train_path, eval_dpo_path=eval_path)

    try:
        from datasets import load_dataset
        from peft import LoraConfig
        from transformers import AutoModelForCausalLM, AutoTokenizer
        from trl import DPOConfig, DPOTrainer
    except ImportError as exc:
        import sys
        raise RuntimeError(
            "DPO training requires `transformers`, `datasets`, `peft`, and `trl` in the active Python environment "
            f"({sys.executable}).\n"
            f"Install with: uv pip install --python \"{sys.executable}\" transformers datasets peft trl accelerate"
        ) from exc

    train_ds = load_dataset("json", data_files=str(train_path), split="train")
    eval_ds = (
        load_dataset("json", data_files=str(eval_path), split="train")
        if eval_path.exists() and eval_path.stat().st_size > 0
        else None
    )

    use_unsloth = False
    try:
        from unsloth import FastLanguageModel  # type: ignore

        model, tokenizer = FastLanguageModel.from_pretrained(
            model_name=base_model,
            max_seq_length=1024,
            load_in_4bit=True,
        )
        model = FastLanguageModel.get_peft_model(
            model,
            r=16,
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj"],
            lora_alpha=16,
            lora_dropout=0,
        )
        use_unsloth = True
        print(f"[AgentDPO] Using Unsloth 4-bit LoRA fast path for {base_model}")
    except ImportError:
        tokenizer = AutoTokenizer.from_pretrained(base_model)
        if tokenizer.pad_token is None:
            tokenizer.pad_token = tokenizer.eos_token
        model = AutoModelForCausalLM.from_pretrained(base_model)
        # transformers >=5.x enables Hub `kernels` (e.g. liger-kernels) by default when
        # `kernels` is installed, which requires `triton` (unavailable on native Windows).
        if hasattr(model, "use_kernels"):
            model.use_kernels = False
        print(f"[AgentDPO] Using standard HF Transformers + PEFT + TRL for {base_model}")

    output_dir.mkdir(parents=True, exist_ok=True)
    dpo_args = DPOConfig(
        output_dir=str(output_dir),
        num_train_epochs=epochs,
        per_device_train_batch_size=2,
        gradient_accumulation_steps=4,
        learning_rate=learning_rate,
        beta=0.1,
        logging_steps=5,
        save_strategy="no",
        report_to="none",
    )

    peft_cfg = None if use_unsloth else LoraConfig(
        r=16,
        lora_alpha=32,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
    )

    trainer = DPOTrainer(
        model=model,
        args=dpo_args,
        train_dataset=train_ds,
        eval_dataset=eval_ds,
        processing_class=tokenizer,
        peft_config=peft_cfg,
    )
    trainer.train()
    trainer.save_model(str(output_dir))
    tokenizer.save_pretrained(str(output_dir))
    print(f"[AgentDPO] Saved trained DPO LoRA adapter to {output_dir}")
    return output_dir


def evaluate_responses(records: List[Dict[str, str]]) -> Dict[str, Any]:
    """Score a list of {prompt, chosen} pairs against Mission Control quality checks."""
    checks = []
    for row in records:
        prompt = row["prompt"]
        resp = row["chosen"]
        passed = True
        reasons = []

        # 1. Valid JSON inside any [TOOL_CALL:...] tag
        for match in re.findall(r"\[TOOL_CALL:(\{.*?\})\]", resp):
            try:
                parsed = json.loads(match)
                if "name" not in parsed:
                    passed = False
                    reasons.append("tool_call_missing_name")
            except json.JSONDecodeError:
                passed = False
                reasons.append("invalid_tool_call_json")

        # 2. Voice callout conciseness
        if "in-game voice callout" in prompt.lower() and len(resp.split()) > 45:
            passed = False
            reasons.append("voice_callout_too_long")

        # 3. No raw URLs in voice callouts
        if "in-game voice callout" in prompt.lower() and re.search(r"https?://", resp):
            passed = False
            reasons.append("url_in_voice_callout")

        checks.append({"prompt": prompt[:60], "passed": passed, "reasons": reasons})

    passed_count = sum(1 for c in checks if c["passed"])
    total = len(checks)
    score = (passed_count / total) if total else 0.0
    return {"total": total, "passed": passed_count, "score": round(score, 4), "details": checks}


def push_to_hub(
    model_dir: Path = DEFAULT_OUTPUT_DIR,
    repo_id: str = "",
    token: str = "",
) -> str:
    """Upload trained LoRA adapter to Hugging Face Hub."""
    from huggingface_hub import HfApi

    hf_token = (token or os.environ.get("HF_TOKEN") or "").strip()
    target_repo = (repo_id or os.environ.get("HF_AGENT_REPO") or "").strip()
    if not hf_token:
        raise RuntimeError("HF_TOKEN is required in environment or .env to push to Hugging Face Hub.")
    if not target_repo:
        raise RuntimeError("HF_AGENT_REPO or --repo-id is required.")
    if not model_dir.exists() or not any(model_dir.iterdir()):
        raise FileNotFoundError(
            f"No trained adapter files found in {model_dir}. "
            "Run --train to completion first before pushing."
        )

    api = HfApi(token=hf_token)
    api.create_repo(repo_id=target_repo, repo_type="model", exist_ok=True)
    api.upload_folder(folder_path=str(model_dir), repo_id=target_repo, repo_type="model")
    url = f"https://huggingface.co/{target_repo}"
    print(f"[AgentDPO] Deployed LoRA adapter to {url}")
    return url


def main() -> None:
    parser = argparse.ArgumentParser(description="Mission Control Aero Agent DPO Trainer & Evaluator")
    parser.add_argument("--audit", action="store_true", help="Audit data/dpo_dataset.jsonl")
    parser.add_argument("--export", action="store_true", help="Export cleaned DPO + SFT datasets")
    parser.add_argument("--train", action="store_true", help="Run LoRA + DPO fine-tuning")
    parser.add_argument("--eval", action="store_true", help="Evaluate domain seeds and dataset quality")
    parser.add_argument("--push", action="store_true", help="Push trained adapter to Hugging Face Hub")
    parser.add_argument("--raw-dpo", type=Path, default=DEFAULT_RAW_DPO)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--base-model", type=str, default="Qwen/Qwen2.5-1.5B-Instruct")
    parser.add_argument("--epochs", type=int, default=2)
    parser.add_argument("--repo-id", type=str, default="")
    args = parser.parse_args()

    if not any([args.audit, args.export, args.train, args.eval, args.push]):
        parser.print_help()
        return

    if args.audit:
        audit_dataset(args.raw_dpo)
    if args.export:
        export_datasets(raw_path=args.raw_dpo)
    if args.eval:
        records, _ = load_raw_dpo(args.raw_dpo)
        report = evaluate_responses(DOMAIN_DPO_SEEDS + records)
        print(f"[AgentDPO] Eval Score: {report['passed']}/{report['total']} ({report['score'] * 100:.1f}%)")
    if args.train:
        train_dpo(output_dir=args.output_dir, base_model=args.base_model, epochs=args.epochs)
    if args.push:
        push_to_hub(model_dir=args.output_dir, repo_id=args.repo_id)


if __name__ == "__main__":
    main()
