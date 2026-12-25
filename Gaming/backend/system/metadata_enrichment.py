"""
MetadataEnrichmentService — IGDB & SteamGridDB game metadata enrichment.

Requirements:
- Match games using normalized names and identifiers (steam_app_id, igdb_id, sgdb_id).
- Validate match similarity before saving so unrelated games are never attached.
- Cache metadata persistently to avoid unnecessary API calls.
- Never invent descriptions, developers, or release dates.
- Library remains 100% functional without external API keys or internet access.
"""
from __future__ import annotations

import difflib
import json
import logging
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

TWITCH_TOKEN_URL = "https://id.twitch.tv/oauth2/token"
IGDB_GAMES_URL = "https://api.igdb.com/v4/games"
STEAMGRIDDB_BASE_URL = "https://www.steamgriddb.com/api/v2"
MIN_TITLE_SIMILARITY = 0.78
CACHE_TTL_SEC = 7 * 24 * 3600  # 7 days


def _normalize_match_key(title: str) -> str:
    cleaned = re.sub(r"[™®\u2122\u00ae]", "", title or "")
    cleaned = re.sub(r"[^a-z0-9\s]", " ", cleaned.lower())
    return " ".join(cleaned.split())


def title_similarity(a: str, b: str) -> float:
    """Compute normalized similarity between two game titles."""
    na = _normalize_match_key(a)
    nb = _normalize_match_key(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    return difflib.SequenceMatcher(None, na, nb).ratio()


class MetadataEnrichmentService:
    """Caches and enriches game metadata from IGDB and SteamGridDB when configured."""

    def __init__(self, cache_path: Optional[Path] = None, timeout_sec: float = 6.0):
        self.igdb_client_id = (
            os.getenv("IGDB_CLIENT_ID") or os.getenv("TWITCH_CLIENT_ID") or ""
        ).strip()
        self.igdb_client_secret = (
            os.getenv("IGDB_CLIENT_SECRET") or os.getenv("TWITCH_CLIENT_SECRET") or ""
        ).strip()
        self.sgdb_api_key = os.getenv("STEAMGRIDDB_API_KEY", "").strip()
        self.timeout_sec = timeout_sec

        self._lock = threading.Lock()
        self._igdb_token: Optional[str] = None
        self._igdb_token_expires_at: float = 0.0

        self.cache_path = cache_path or (
            Path(__file__).resolve().parent.parent / "data" / "metadata_cache.json"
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
            logger.debug("[Metadata] Cache load skipped: %s", exc)
        return {}

    def _save_cache(self) -> None:
        try:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.cache_path.with_suffix(".tmp")
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self._cache, f, indent=2)
            os.replace(tmp, self.cache_path)
        except Exception as exc:
            logger.debug("[Metadata] Cache save skipped: %s", exc)

    def _get_igdb_token(self) -> Optional[str]:
        if not (self.igdb_client_id and self.igdb_client_secret):
            return None
        if self._igdb_token and time.time() < self._igdb_token_expires_at - 60:
            return self._igdb_token
        try:
            params = urllib.parse.urlencode({
                "client_id": self.igdb_client_id,
                "client_secret": self.igdb_client_secret,
                "grant_type": "client_credentials",
            }).encode("utf-8")
            req = urllib.request.Request(TWITCH_TOKEN_URL, data=params, method="POST")
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            token = data.get("access_token")
            expires_in = int(data.get("expires_in", 3600))
            if token:
                self._igdb_token = token
                self._igdb_token_expires_at = time.time() + expires_in
                return token
        except Exception as exc:
            logger.debug("[Metadata] IGDB OAuth token fetch failed: %s", exc)
        return None

    def _fetch_igdb(self, title: str) -> Optional[Dict[str, Any]]:
        token = self._get_igdb_token()
        if not token:
            return None
        escaped = title.replace('"', '\\"')
        query = (
            f'search "{escaped}"; '
            "fields name,summary,first_release_date,genres.name,"
            "involved_companies.developer,involved_companies.publisher,involved_companies.company.name,"
            "cover.image_id,external_games.category,external_games.uid; "
            "limit 5;"
        )
        req = urllib.request.Request(
            IGDB_GAMES_URL,
            data=query.encode("utf-8"),
            headers={
                "Client-ID": self.igdb_client_id,
                "Authorization": f"Bearer {token}",
                "Accept": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                items = json.loads(resp.read().decode("utf-8"))
            if not isinstance(items, list):
                return None

            best_item = None
            best_score = 0.0
            for item in items:
                cand_name = item.get("name", "")
                score = title_similarity(title, cand_name)
                if score > best_score:
                    best_score = score
                    best_item = item

            if not best_item or best_score < MIN_TITLE_SIMILARITY:
                return None

            genres = [g.get("name") for g in (best_item.get("genres") or []) if g.get("name")]
            developer = None
            publisher = None
            for ic in best_item.get("involved_companies") or []:
                cname = (ic.get("company") or {}).get("name")
                if not cname:
                    continue
                if ic.get("developer") and not developer:
                    developer = cname
                if ic.get("publisher") and not publisher:
                    publisher = cname

            release_date = None
            ts = best_item.get("first_release_date")
            if isinstance(ts, (int, float)) and ts > 0:
                release_date = time.strftime("%Y-%m-%d", time.gmtime(ts))

            cover_url = None
            cover_id = (best_item.get("cover") or {}).get("image_id")
            if cover_id:
                cover_url = f"https://images.igdb.com/igdb/image/upload/t_cover_big/{cover_id}.jpg"

            return {
                "igdb_id": best_item.get("id"),
                "matched_title": best_item.get("name"),
                "genres": genres,
                "genre": genres[0] if genres else None,
                "developer": developer,
                "publisher": publisher,
                "release_date": release_date,
                "summary": best_item.get("summary") or None,
                "igdb_cover_url": cover_url,
            }
        except Exception as exc:
            logger.debug("[Metadata] IGDB query failed for '%s': %s", title, exc)
            return None

    def _fetch_steamgriddb(self, title: str, steam_app_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        if not self.sgdb_api_key:
            return None
        headers = {
            "Authorization": f"Bearer {self.sgdb_api_key}",
            "User-Agent": "MissionControl-Metadata/1.0",
        }
        game_id = None
        try:
            if steam_app_id and str(steam_app_id).isdigit():
                url = f"{STEAMGRIDDB_BASE_URL}/games/steam/{steam_app_id}"
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                    res = json.loads(resp.read().decode("utf-8"))
                if res.get("success") and isinstance(res.get("data"), dict):
                    game_id = res["data"].get("id")

            if not game_id:
                search_url = f"{STEAMGRIDDB_BASE_URL}/search/autocomplete/{urllib.parse.quote(title)}"
                req = urllib.request.Request(search_url, headers=headers)
                with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                    res = json.loads(resp.read().decode("utf-8"))
                candidates = res.get("data") or []
                best = None
                best_score = 0.0
                for cand in candidates:
                    score = title_similarity(title, cand.get("name", ""))
                    if score > best_score:
                        best_score = score
                        best = cand
                if best and best_score >= MIN_TITLE_SIMILARITY:
                    game_id = best.get("id")

            if not game_id:
                return None

            art: Dict[str, Any] = {"sgdb_id": game_id}
            for kind, key_name in [("grids", "sgdb_cover_url"), ("heroes", "sgdb_hero_url"), ("logos", "sgdb_logo_url"), ("icons", "sgdb_icon_url")]:
                try:
                    art_url = f"{STEAMGRIDDB_BASE_URL}/{kind}/game/{game_id}?limit=1"
                    req = urllib.request.Request(art_url, headers=headers)
                    with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                        ares = json.loads(resp.read().decode("utf-8"))
                    items = ares.get("data") or []
                    if items and items[0].get("url"):
                        art[key_name] = items[0]["url"]
                except Exception:
                    continue
            return art if len(art) > 1 else None
        except Exception as exc:
            logger.debug("[Metadata] SteamGridDB query failed for '%s': %s", title, exc)
            return None

    def enrich_game(self, game: Dict[str, Any], allow_network: bool = True) -> Dict[str, Any]:
        """
        Return enriched metadata dict for a game entry using cache + optional IGDB/SteamGridDB.
        Never invents missing fields and never fails if APIs are unconfigured/offline.
        """
        title = str(game.get("name") or game.get("title") or "").strip()
        if not title:
            return {}

        steam_app_id = game.get("steam_app_id")
        if not steam_app_id and str(game.get("platform", "")).lower() == "steam" and str(game.get("id", "")).isdigit():
            steam_app_id = str(game["id"])

        cache_key = f"steam:{steam_app_id}" if steam_app_id else f"title:{_normalize_match_key(title)}"
        with self._lock:
            cached = self._cache.get(cache_key)
            if cached and (time.time() - cached.get("_cached_at", 0)) < CACHE_TTL_SEC:
                return dict(cached)

        if not allow_network or (not self.sgdb_api_key and not (self.igdb_client_id and self.igdb_client_secret)):
            return dict(cached) if cached else {}

        merged: Dict[str, Any] = {"_cached_at": time.time()}
        igdb_data = self._fetch_igdb(title)
        if igdb_data:
            merged.update({k: v for k, v in igdb_data.items() if v is not None})

        sgdb_data = self._fetch_steamgriddb(title, steam_app_id=steam_app_id)
        if sgdb_data:
            merged.update({k: v for k, v in sgdb_data.items() if v is not None})

        if len(merged) > 1:
            with self._lock:
                self._cache[cache_key] = merged
                self._save_cache()
        return merged
