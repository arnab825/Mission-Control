"""
ArtworkResolver — Priority-ordered artwork resolution for Mission Control Library.

Priority order for GAME entries:
1. Valid local artwork (existing local file or bundled /games/... asset)
2. Verified official store artwork (e.g. Steam header/capsule for verified numeric appid)
3. Cached SteamGridDB artwork
4. Verified metadata-provider artwork (IGDB cover)
5. None / branded title-card placeholder (handled by UI without Dicebear random shapes)

Launcher artwork:
- Uses bundled local assets in /launchers/...
"""
from __future__ import annotations

import os
import threading
import urllib.error
import urllib.request
from typing import Any, Dict, Optional

_URL_CACHE_LOCK = threading.RLock()
_URL_CHECK_CACHE: Dict[str, bool] = {}

LAUNCHER_ASSETS: Dict[str, str] = {
    "steam": "/launchers/steam.png",
    "epic games": "/launchers/epic-games.png",
    "epic": "/launchers/epic-games.png",
    "xbox": "/launchers/xbox.png",
    "xbox app": "/launchers/xbox.png",
    "ea app": "/launchers/ea.png",
    "ea desktop": "/launchers/ea.png",
    "ea": "/launchers/ea.png",
    "origin": "/launchers/origin.png",
    "ubisoft connect": "/launchers/ubisoft.png",
    "ubisoft": "/launchers/ubisoft.png",
    "gog galaxy": "/launchers/gog.svg",
    "gog": "/launchers/gog.svg",
    "battle.net": "/launchers/battlenet.svg",
    "rockstar games launcher": "/launchers/rockstar.png",
    "rockstar games": "/launchers/rockstar.png",
    "rockstar": "/launchers/rockstar.png",
    "riot client": "/launchers/riot.svg",
    "riot games": "/launchers/riot.svg",
    "heroic games launcher": "/launchers/heronite.png",
    "heroic": "/launchers/heronite.png",
    "heronite": "/launchers/heronite.png",
}


def _is_valid_local_art(path_str: Optional[str]) -> bool:
    if not path_str:
        return False
    s = str(path_str).strip()
    if not s or s.lower() in ("null", "none", "undefined"):
        return False
    if s.startswith("/games/") or s.startswith("/launchers/"):
        return True
    if s.startswith("http://") or s.startswith("https://"):
        return False
    return os.path.isfile(s)


def _is_valid_http_url(url: Optional[str]) -> bool:
    if not url:
        return False
    s = str(url).strip()
    return s.startswith("https://") or s.startswith("http://")


def _verify_image_url(url: Optional[str], timeout: float = 2.5) -> bool:
    """
    Verify that an HTTP(S) image URL actually exists (not 404/410) and cache the result.
    Avoids returning broken Steam CDN / store URLs that 404.
    """
    if not _is_valid_http_url(url):
        return False
    s = str(url).strip()
    with _URL_CACHE_LOCK:
        if s in _URL_CHECK_CACHE:
            return _URL_CHECK_CACHE[s]

    ok = False
    headers = {"User-Agent": "MissionControl/4.2"}
    try:
        req = urllib.request.Request(s, headers=headers, method="HEAD")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            ok = resp.status in (200, 206) and (not ctype or "image" in ctype)
    except urllib.error.HTTPError as exc:
        if exc.code == 405:
            try:
                req_get = urllib.request.Request(s, headers={**headers, "Range": "bytes=0-0"}, method="GET")
                with urllib.request.urlopen(req_get, timeout=timeout) as resp:
                    ctype = (resp.headers.get("Content-Type") or "").lower()
                    ok = resp.status in (200, 206) and (not ctype or "image" in ctype)
            except Exception:
                ok = False
        else:
            ok = False
    except Exception:
        # Offline or timeout: do not cache permanent failure, treat as unverified
        return False

    with _URL_CACHE_LOCK:
        _URL_CHECK_CACHE[s] = ok
    return ok


def _resolve_steam_store_artwork(steam_app_id: str) -> Optional[str]:
    """Try official Steam CDN endpoints in order and return the first non-404 image URL."""
    candidates = [
        f"https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/{steam_app_id}/header.jpg",
        f"https://cdn.cloudflare.steamstatic.com/steam/apps/{steam_app_id}/header.jpg",
        f"https://cdn.akamai.steamstatic.com/steam/apps/{steam_app_id}/header.jpg",
        f"https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/{steam_app_id}/capsule_616x353.jpg",
    ]
    for url in candidates:
        if _verify_image_url(url):
            return url
    return None


def resolve_launcher_artwork(name: str, platform: str) -> Optional[str]:
    """Return bundled local launcher asset path if available."""
    for candidate in (platform, name):
        key = (candidate or "").strip().lower()
        if key in LAUNCHER_ASSETS:
            return LAUNCHER_ASSETS[key]
        for k, asset in LAUNCHER_ASSETS.items():
            if k and k in key:
                return asset
    return None


def resolve_artwork(entry: Dict[str, Any], enriched_meta: Optional[Dict[str, Any]] = None) -> Dict[str, Optional[str]]:
    """
    Resolve artwork URLs according to strict priority without overwriting valid existing artwork.
    Returns {"cover_url": ..., "banner_url": ..., "artwork_source": ...}.
    """
    meta = enriched_meta or {}
    classification = str(entry.get("classification") or entry.get("type") or "GAME").upper()
    name = str(entry.get("name") or entry.get("title") or "")
    platform = str(entry.get("platform") or "")

    if classification == "LAUNCHER":
        launcher_art = resolve_launcher_artwork(name, platform)
        if launcher_art:
            return {
                "cover_url": launcher_art,
                "banner_url": launcher_art,
                "artwork_source": "bundled_launcher",
            }

    # 1. Valid local artwork (local_banner or local icon file on disk / bundled)
    for field in ("local_banner", "icon", "cover_url", "banner_url"):
        val = entry.get(field)
        if _is_valid_local_art(val):
            return {
                "cover_url": str(val),
                "banner_url": str(val),
                "artwork_source": "local",
            }

    # 2. Verified official store artwork (Steam CDN for verified numeric steam_app_id)
    steam_app_id = entry.get("steam_app_id")
    if not steam_app_id and platform.lower() == "steam" and str(entry.get("id", "")).isdigit():
        steam_app_id = str(entry["id"])

    if steam_app_id and str(steam_app_id).isdigit():
        verified_steam_url = _resolve_steam_store_artwork(str(steam_app_id))
        if verified_steam_url:
            return {
                "cover_url": verified_steam_url,
                "banner_url": verified_steam_url,
                "artwork_source": "official_store",
            }

    # Preserve existing valid HTTP artwork if verified non-404 (e.g. from Heronite/store)
    for field in ("cover", "banner_url", "cover_url"):
        val = entry.get(field)
        if _is_valid_http_url(val) and "dicebear.com" not in str(val) and _verify_image_url(val):
            return {
                "cover_url": str(val),
                "banner_url": str(val),
                "artwork_source": "official_store",
            }

    # 3. Cached / enriched SteamGridDB artwork
    sgdb_cover = meta.get("sgdb_hero_url") or meta.get("sgdb_cover_url")
    if _is_valid_http_url(sgdb_cover):
        return {
            "cover_url": str(sgdb_cover),
            "banner_url": str(meta.get("sgdb_hero_url") or sgdb_cover),
            "artwork_source": "steamgriddb",
        }

    # 4. Verified metadata-provider artwork (IGDB)
    igdb_cover = meta.get("igdb_cover_url")
    if _is_valid_http_url(igdb_cover):
        return {
            "cover_url": str(igdb_cover),
            "banner_url": str(igdb_cover),
            "artwork_source": "igdb",
        }

    # 5. Branded placeholder (rendered cleanly by UI; no random Dicebear SVG)
    return {
        "cover_url": None,
        "banner_url": None,
        "artwork_source": "placeholder",
    }
