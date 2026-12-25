"""
LibraryAIClassifier — Dedicated Hugging Face Inference Providers classifier
exclusively for uncertain Mission Control Library candidates.

STRICT BOUNDARY:
This module must ONLY classify game/launcher/unknown candidates and normalize
game-related metadata. It must NEVER be connected to the global Agent,
dashboard, vision, stability lab, hardware telemetry, or system monitoring.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

HF_CHAT_COMPLETIONS_URL = "https://router.huggingface.co/v1/chat/completions"
DEFAULT_HF_LIBRARY_MODEL = "Qwen/Qwen2.5-7B-Instruct"
VALID_CLASSIFICATIONS = {"GAME", "LAUNCHER", "UNKNOWN"}
VALID_INSTALLATION_SOURCES = {
    "STEAM", "EPIC", "GOG", "XBOX", "EA", "UBISOFT", "BATTLENET",
    "ROCKSTAR", "FITGIRL", "DODI", "STANDALONE", "EMULATOR", "UNKNOWN",
}
HIGH_CONFIDENCE_THRESHOLD = 0.75

_SYSTEM_PROMPT = (
    "You are a strict software library classifier for a PC game launcher. "
    "Given candidate executable metadata, folder info, and config files, classify it as "
    "GAME, LAUNCHER, or UNKNOWN (installers like setup.exe, uninstallers, crash handlers, "
    "bootstrappers, SDKs, redistributables, utilities, or unverified tools). "
    "Never assume a FitGirl or DODI directory is automatically a valid game if the executable is an installer or unverified. "
    "Return ONLY valid JSON with keys: "
    '{"classification": "GAME"|"LAUNCHER"|"UNKNOWN", '
    '"normalized_name": string, '
    '"genre": string, '
    '"platform": string, '
    '"installation_source": "STEAM"|"EPIC"|"GOG"|"XBOX"|"EA"|"UBISOFT"|"BATTLENET"|"ROCKSTAR"|"FITGIRL"|"DODI"|"STANDALONE"|"EMULATOR"|"UNKNOWN", '
    '"confidence": number (0.0 to 1.0), '
    '"reason": string}.'
)


def _is_placeholder_token(val: str) -> bool:
    low = (val or "").strip().lower()
    return not low or "your_" in low or "placeholder" in low or low == "hf_..."


def validate_ai_classification(raw: Any) -> Optional[Dict[str, Any]]:
    """Validate and sanitize a parsed JSON response from LibraryAIClassifier."""
    if not isinstance(raw, dict):
        return None

    classification = str(raw.get("classification", "")).strip().upper()
    if classification not in VALID_CLASSIFICATIONS:
        return None

    normalized_name = str(raw.get("normalized_name", "")).strip()
    if not normalized_name or len(normalized_name) > 160:
        return None

    genre = str(raw.get("genre", "Action")).strip()[:64] or "Action"
    platform = str(raw.get("platform", "Local")).strip()[:64] or "Local"
    installation_source = str(raw.get("installation_source", "STANDALONE")).strip().upper()
    if installation_source not in VALID_INSTALLATION_SOURCES:
        installation_source = "UNKNOWN" if classification == "UNKNOWN" else "STANDALONE"
    reason = str(raw.get("reason", "AI classification")).strip()[:240]

    try:
        confidence = float(raw.get("confidence", 0.0))
    except (TypeError, ValueError):
        return None

    if not (0.0 <= confidence <= 1.0):
        return None

    # Low-confidence classifications must remain UNKNOWN
    if classification in ("GAME", "LAUNCHER") and confidence < HIGH_CONFIDENCE_THRESHOLD:
        classification = "UNKNOWN"
        installation_source = "UNKNOWN"
        reason = f"Low confidence ({confidence:.2f} < {HIGH_CONFIDENCE_THRESHOLD}): {reason}"

    return {
        "classification": classification,
        "normalized_name": normalized_name,
        "genre": genre,
        "platform": platform,
        "installation_source": installation_source,
        "confidence": round(confidence, 3),
        "reason": reason,
        "source": "ai",
    }


def _extract_json_object(text: str) -> Optional[Dict[str, Any]]:
    """Extract a JSON object from raw model output (handles markdown code fences)."""
    if not text:
        return None
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:].strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        parsed = json.loads(cleaned[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


class LibraryAIClassifier:
    """
    Bounded Hugging Face Inference Providers classifier for uncertain Library entries.
    Caches results locally so unchanged installations never trigger repeated calls.
    """

    def __init__(
        self,
        cache_path: Optional[Path] = None,
        timeout_sec: float = 8.0,
    ):
        self.token = os.getenv("HF_TOKEN", "").strip()
        self.model = os.getenv("HF_LIBRARY_MODEL", DEFAULT_HF_LIBRARY_MODEL).strip() or DEFAULT_HF_LIBRARY_MODEL
        enabled_env = os.getenv("HF_LIBRARY_AI_ENABLED", "").strip().lower()
        if enabled_env in ("0", "false", "no", "off"):
            self.enabled = False
        elif enabled_env in ("1", "true", "yes", "on"):
            self.enabled = not _is_placeholder_token(self.token)
        else:
            self.enabled = not _is_placeholder_token(self.token)

        self.timeout_sec = timeout_sec
        self._lock = threading.Lock()
        self._rate_limited_until = 0.0
        self.cache_path = cache_path or (
            Path(__file__).resolve().parent.parent / "data" / "library_ai_cache.json"
        )
        self._cache: Dict[str, Dict[str, Any]] = self._load_cache()

    def _load_cache(self) -> Dict[str, Dict[str, Any]]:
        try:
            if self.cache_path.exists():
                with open(self.cache_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    return data
        except Exception as exc:
            logger.debug("[LibraryAI] Cache load skipped: %s", exc)
        return {}

    def _save_cache(self) -> None:
        try:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.cache_path.with_suffix(".tmp")
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self._cache, f, indent=2)
            os.replace(tmp, self.cache_path)
        except Exception as exc:
            logger.debug("[LibraryAI] Cache save skipped: %s", exc)

    @staticmethod
    def _candidate_key(candidate: Dict[str, Any]) -> str:
        payload = "|".join([
            str(candidate.get("name") or candidate.get("title") or "").strip().lower(),
            str(candidate.get("exe_path") or "").strip().lower(),
            str(candidate.get("install_path") or "").strip().lower(),
            str(candidate.get("platform") or "").strip().lower(),
        ])
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]

    def classify_uncertain(self, candidate: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Classify an uncertain game/launcher candidate via Hugging Face Inference Providers.
        Returns validated dict or None if disabled, offline, rate-limited, or failed.
        """
        key = self._candidate_key(candidate)
        with self._lock:
            cached = self._cache.get(key)
            if cached:
                validated = validate_ai_classification(cached)
                if validated:
                    return validated

        if not self.enabled:
            return None

        if time.time() < self._rate_limited_until:
            return None

        # Only pass safe game/executable metadata (never telemetry, secrets, or user data)
        evidence = candidate.get("evidence") or {}
        prompt_payload = {
            "name": str(candidate.get("name") or candidate.get("title") or "")[:120],
            "exe_name": Path(candidate["exe_path"]).name if candidate.get("exe_path") else "",
            "exe_product_name": str(candidate.get("exe_product_name") or "")[:120],
            "folder_name": Path(candidate["install_path"]).name if candidate.get("install_path") else "",
            "config_files": list(evidence.get("config_files") or [])[:8],
            "platform_hint": str(candidate.get("platform") or "Local")[:64],
            "installation_source_hint": str(candidate.get("installation_source") or "UNKNOWN")[:32],
            "source": str(candidate.get("source") or "local")[:32],
        }

        body = json.dumps({
            "model": self.model,
            "messages": [
                {"role": "system", "content": _SYSTEM_PROMPT},
                {"role": "user", "content": json.dumps(prompt_payload)},
            ],
            "temperature": 0.1,
            "max_tokens": 180,
        }).encode("utf-8")

        req = urllib.request.Request(
            HF_CHAT_COMPLETIONS_URL,
            data=body,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "User-Agent": "MissionControl-LibraryAI/1.0",
            },
            method="POST",
        )

        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                raw_resp = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as http_err:
            if http_err.code == 429:
                self._rate_limited_until = time.time() + 60.0
                logger.warning("[LibraryAI] Hugging Face rate limit (429); backing off 60s.")
            else:
                logger.debug("[LibraryAI] HF HTTP %s: %s", http_err.code, http_err.reason)
            return None
        except Exception as exc:
            logger.debug("[LibraryAI] HF request failed gracefully: %s", exc)
            return None

        try:
            content = (
                raw_resp.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
            )
            parsed = _extract_json_object(content)
            validated = validate_ai_classification(parsed)
            if not validated:
                return None

            with self._lock:
                self._cache[key] = validated
                self._save_cache()
            return validated
        except Exception as exc:
            logger.debug("[LibraryAI] Failed to parse HF response: %s", exc)
            return None
