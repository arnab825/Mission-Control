"""
Lightweight, zero-dependency TF-IDF Voice Intent Classifier for Mission Control.

Trains on JSONL utterance->intent pairs, serializes to JSON, and classifies
natural-language voice commands with calibrated cosine similarity scores.
"""
from __future__ import annotations

import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

DEFAULT_MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "voice_intent_model.json"

DEFAULT_INTENT_SEEDS: List[Dict[str, str]] = [
    # enable_streaming
    {"text": "enable streaming mode", "intent": "enable_streaming"},
    {"text": "start streaming mode", "intent": "enable_streaming"},
    {"text": "turn on stream mode", "intent": "enable_streaming"},
    {"text": "prepare for twitch stream", "intent": "enable_streaming"},
    {"text": "switch to streaming profile", "intent": "enable_streaming"},
    # start_recording
    {"text": "start recording", "intent": "start_recording"},
    {"text": "record gameplay", "intent": "start_recording"},
    {"text": "begin recording", "intent": "start_recording"},
    {"text": "capture my gameplay video", "intent": "start_recording"},
    {"text": "start video capture", "intent": "start_recording"},
    # stop_recording
    {"text": "stop recording", "intent": "stop_recording"},
    {"text": "end recording", "intent": "stop_recording"},
    {"text": "finish recording", "intent": "stop_recording"},
    {"text": "stop video capture", "intent": "stop_recording"},
    {"text": "halt gameplay recording", "intent": "stop_recording"},
    {"text": "finish capturing gameplay", "intent": "stop_recording"},
    {"text": "stop capturing gameplay video", "intent": "stop_recording"},
    # save_highlight
    {"text": "record highlight", "intent": "save_highlight"},
    {"text": "save highlight", "intent": "save_highlight"},
    {"text": "save clip", "intent": "save_highlight"},
    {"text": "instant replay", "intent": "save_highlight"},
    {"text": "clip that", "intent": "save_highlight"},
    {"text": "clip that last play", "intent": "save_highlight"},
    {"text": "save the last 30 seconds", "intent": "save_highlight"},
    # take_screenshot
    {"text": "take screenshot", "intent": "take_screenshot"},
    {"text": "capture screenshot", "intent": "take_screenshot"},
    {"text": "save screenshot", "intent": "take_screenshot"},
    {"text": "screenshot", "intent": "take_screenshot"},
    {"text": "grab a screenshot", "intent": "take_screenshot"},
    {"text": "snap a picture of the screen", "intent": "take_screenshot"},
    # gpu_status
    {"text": "status", "intent": "gpu_status"},
    {"text": "how is my gpu", "intent": "gpu_status"},
    {"text": "check gpu temperature", "intent": "gpu_status"},
    {"text": "what is my graphics card usage", "intent": "gpu_status"},
    {"text": "hardware status", "intent": "gpu_status"},
    {"text": "system thermals and gpu load", "intent": "gpu_status"},
    # list_macros
    {"text": "list macros", "intent": "list_macros"},
    {"text": "macro list", "intent": "list_macros"},
    {"text": "available macros", "intent": "list_macros"},
    {"text": "show macros", "intent": "list_macros"},
    {"text": "what macros do i have", "intent": "list_macros"},
    {"text": "show voice macros", "intent": "list_macros"},
]


def _tokenize(text: str) -> List[str]:
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    bigrams = [f"{tokens[i]}_{tokens[i + 1]}" for i in range(len(tokens) - 1)]
    return tokens + bigrams


def _cosine(a: Dict[str, float], b: Dict[str, float]) -> float:
    if not a or not b:
        return 0.0
    if len(a) > len(b):
        a, b = b, a
    return sum(val * b[tok] for tok, val in a.items() if tok in b)


class VoiceIntentClassifier:
    """TF-IDF unigram+bigram intent classifier with per-intent centroids and example matching."""

    def __init__(self):
        self.idf: Dict[str, float] = {}
        self.centroids: Dict[str, Dict[str, float]] = {}
        self.examples: List[Tuple[str, Dict[str, float]]] = []

    def _vectorize(self, text: str) -> Dict[str, float]:
        toks = _tokenize(text)
        if not toks:
            return {}
        tf = Counter(toks)
        total = float(len(toks))
        vec = {
            tok: (cnt / total) * self.idf.get(tok, 1.0)
            for tok, cnt in tf.items()
            if tok in self.idf
        }
        norm = math.sqrt(sum(v * v for v in vec.values()))
        if norm > 0:
            vec = {k: v / norm for k, v in vec.items()}
        return vec

    def train(self, samples: List[Dict[str, str]]) -> Dict[str, int]:
        """Train classifier from [{'text': ..., 'intent': ...}] records."""
        if not samples:
            raise ValueError("Cannot train VoiceIntentClassifier on empty sample list.")

        doc_freq: Counter = Counter()
        tokenized_docs: List[Tuple[str, List[str]]] = []
        for row in samples:
            text = str(row.get("text", "")).strip()
            intent = str(row.get("intent", "")).strip()
            if not text or not intent:
                continue
            toks = _tokenize(text)
            tokenized_docs.append((intent, toks))
            for t in set(toks):
                doc_freq[t] += 1

        n_docs = len(tokenized_docs)
        self.idf = {
            tok: math.log((n_docs + 1.0) / (df + 1.0)) + 1.0
            for tok, df in doc_freq.items()
        }

        self.examples = []
        intent_sums: Dict[str, Dict[str, float]] = defaultdict(lambda: defaultdict(float))
        intent_counts: Counter = Counter()

        for intent, toks in tokenized_docs:
            tf = Counter(toks)
            total = float(len(toks)) or 1.0
            vec = {t: (c / total) * self.idf[t] for t, c in tf.items()}
            norm = math.sqrt(sum(v * v for v in vec.values()))
            if norm > 0:
                vec = {k: v / norm for k, v in vec.items()}
            self.examples.append((intent, vec))
            intent_counts[intent] += 1
            for k, v in vec.items():
                intent_sums[intent][k] += v

        self.centroids = {}
        for intent, summed in intent_sums.items():
            norm = math.sqrt(sum(v * v for v in summed.values()))
            if norm > 0:
                self.centroids[intent] = {k: v / norm for k, v in summed.items()}
            else:
                self.centroids[intent] = dict(summed)

        return dict(intent_counts)

    def predict(self, text: str, threshold: float = 0.42) -> Tuple[Optional[str], float]:
        """Return (best_intent, confidence) or (None, best_score) if below threshold."""
        vec = self._vectorize(text)
        if not vec:
            return None, 0.0

        best_ex_per_intent: Dict[str, float] = defaultdict(float)
        for intent, ex_vec in self.examples:
            sim = _cosine(vec, ex_vec)
            if sim > best_ex_per_intent[intent]:
                best_ex_per_intent[intent] = sim

        best_intent: Optional[str] = None
        best_score = 0.0
        for intent, centroid in self.centroids.items():
            c_sim = _cosine(vec, centroid)
            e_sim = best_ex_per_intent.get(intent, 0.0)
            score = 0.65 * e_sim + 0.35 * c_sim
            if score > best_score:
                best_score = score
                best_intent = intent

        if best_score < threshold:
            return None, round(best_score, 4)
        return best_intent, round(best_score, 4)

    def save(self, path: Path = DEFAULT_MODEL_PATH) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "idf": self.idf,
            "centroids": self.centroids,
            "examples": [{"intent": i, "vec": v} for i, v in self.examples],
        }
        path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        return path

    @classmethod
    def load(cls, path: Path = DEFAULT_MODEL_PATH) -> "VoiceIntentClassifier":
        data = json.loads(path.read_text(encoding="utf-8"))
        inst = cls()
        inst.idf = data.get("idf", {})
        inst.centroids = data.get("centroids", {})
        inst.examples = [(e["intent"], e["vec"]) for e in data.get("examples", [])]
        return inst

    @classmethod
    def load_or_default(cls, path: Path = DEFAULT_MODEL_PATH) -> "VoiceIntentClassifier":
        if path.exists():
            try:
                return cls.load(path)
            except Exception:
                pass
        inst = cls()
        inst.train(DEFAULT_INTENT_SEEDS)
        return inst
