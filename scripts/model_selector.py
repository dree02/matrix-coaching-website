"""
Auto-discovers the newest free-tier Gemini Flash & Flash-Lite models using
client.models.list(), cached for 24 hours so grading has zero extra latency.
Falls back cleanly to verified defaults if listing fails or cache is stale.
"""
import json
import os
import re
import threading
import time
from google import genai

_cache_lock = threading.Lock()

CACHE_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "data",
    ".gemini_model_cache.json",
)
CACHE_TTL_SEC = 24 * 60 * 60

EXCLUDE_TOKENS = (
    "image",
    "tts",
    "audio",
    "live",
    "transcribe",
    "robotics",
    "computer-use",
    "nano-banana",
    "omni",
    "embedding",
    "aqa",
    "vision-only",
)

FALLBACK_FAST = [
    "gemini-flash-lite-latest",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
]

FALLBACK_ACCURATE = [
    "gemini-3.5-flash",
    "gemini-flash-latest",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.6-flash",
    "gemini-flash-lite-latest",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
]


def _parse_version(model_name):
    m = re.match(r"^gemini-(\d+(?:\.\d+)?)-flash", model_name)
    if not m:
        return (0.0,)
    try:
        return (float(m.group(1)),)
    except ValueError:
        return (0.0,)


def _is_eligible(model_name):
    low = model_name.lower()
    if not low.startswith("gemini-"):
        return False
    if "flash" not in low:
        return False
    if any(tok in low for tok in EXCLUDE_TOKENS):
        return False
    # Skip preview suffixes when stable version is usually present, keep if needed later
    return True


def _rank_models(names):
    clean = sorted({n.replace("models/", "").strip() for n in names if _is_eligible(n.replace("models/", "").strip())})

    flash_lite_stable = sorted(
        [n for n in clean if "flash-lite" in n and "preview" not in n and n != "gemini-flash-lite-latest"],
        key=lambda n: (_parse_version(n), n),
        reverse=True,
    )
    flash_full_stable = sorted(
        [n for n in clean if "flash-lite" not in n and "preview" not in n and n != "gemini-flash-latest"],
        key=lambda n: (_parse_version(n), n),
        reverse=True,
    )
    flash_lite_preview = sorted(
        [n for n in clean if "flash-lite" in n and "preview" in n],
        key=lambda n: (_parse_version(n), n),
        reverse=True,
    )
    flash_full_preview = sorted(
        [n for n in clean if "flash-lite" not in n and "preview" in n],
        key=lambda n: (_parse_version(n), n),
        reverse=True,
    )

    fast = []
    if "gemini-flash-lite-latest" in clean:
        fast.append("gemini-flash-lite-latest")
    for m in flash_lite_stable + flash_lite_preview:
        if m not in fast:
            fast.append(m)
    for m in FALLBACK_FAST:
        if m not in fast:
            fast.append(m)

    # Accurate mode: prefer newest full Flash (skip deprecated 2.x), then auto-latest alias, then Flash-Lite
    accurate = []
    if "gemini-flash-latest" in clean:
        accurate.append("gemini-flash-latest")
    for m in flash_full_stable + flash_full_preview:
        # Deprioritize legacy 2.x models behind 3.x+
        if _parse_version(m)[0] < 3.0:
            continue
        if m not in accurate:
            accurate.append(m)
    for m in fast:
        if m not in accurate:
            accurate.append(m)
    for m in FALLBACK_ACCURATE:
        if m not in accurate:
            accurate.append(m)

    return {
        "fast": fast[:6],
        "accurate": accurate[:8],
        "updated_at": time.time(),
    }


def get_model_lists(api_key):
    """Return {'fast': [...], 'accurate': [...]} cached for 24h."""
    with _cache_lock:
        try:
            if os.path.isfile(CACHE_FILE):
                data = json.load(open(CACHE_FILE, "r"))
                if (
                    time.time() - float(data.get("updated_at", 0)) < CACHE_TTL_SEC
                    and data.get("fast")
                    and data.get("accurate")
                ):
                    return data
        except Exception:
            pass

        try:
            client = genai.Client(api_key=api_key)
            names = []
            for m in client.models.list():
                name = getattr(m, "name", "")
                acts = getattr(m, "supported_actions", []) or []
                if name and ("generateContent" in acts or not acts):
                    names.append(name)
            ranked = _rank_models(names)
            os.makedirs(os.path.dirname(CACHE_FILE), exist_ok=True)
            tmp_path = f"{CACHE_FILE}.{os.getpid()}.tmp"
            with open(tmp_path, "w") as f:
                json.dump(ranked, f, indent=2)
            os.replace(tmp_path, CACHE_FILE)
            return ranked
        except Exception:
            return {"fast": list(FALLBACK_FAST), "accurate": list(FALLBACK_ACCURATE), "updated_at": 0}


def get_schedule(api_key, fast_mode=False):
    lists = get_model_lists(api_key)
    models = lists["fast"] if fast_mode else lists["accurate"]
    schedule = []
    for idx, m in enumerate(models):
        # Give primary & reliable flash-lite generous retries; congested aliases get 2 tries
        if fast_mode:
            tries = 4 if idx < 2 else 2
        else:
            tries = 2 if ("latest" in m or idx < 2) else (4 if "3.5-flash" in m or "flash-lite" in m else 2)
        schedule.append((m, tries))
    return schedule
