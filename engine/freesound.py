"""CC0 Freesound metadata. Never put an application key in a client or URL."""
from collections import OrderedDict, deque
import json
import math
import os
import re
import threading
import time
from urllib import error, parse, request

API = "https://freesound.org/apiv2"
FIELDS = "id,name,username,duration,license,previews"
CC0 = "https://creativecommons.org/publicdomain/zero/1.0/"
_cache = OrderedDict()
_users = OrderedDict()
_calls = deque()
_lock = threading.Lock()
_slots = threading.BoundedSemaphore(4)


class Unavailable(Exception):
    def __init__(self, status=503, message="Freesound search unavailable. Please try again later."):
        super().__init__(message)
        self.status = status


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def _fetch(url, token):
    req = request.Request(url, headers={"User-Agent": "Mantice/1.0"})
    if token:
        req.add_unredirected_header("Authorization", "Token " + token)
    try:
        with request.build_opener(NoRedirect()).open(req, timeout=10 if token else 25) as r:
            return json.loads(r.read(512 * 1024))
    except error.HTTPError as exc:
        if exc.code == 429:
            raise Unavailable(429, "Search limit reached. Try again later.") from None
        if exc.code == 404:
            raise Unavailable(404, "Sound unavailable.") from None
        raise Unavailable() from None
    except (OSError, ValueError):
        raise Unavailable() from None


def _reserve(client):
    # Per-process rolling windows for the single Railway worker. No persistent IP logs.
    now = time.monotonic()
    while _calls and _calls[0] <= now - 86400:
        _calls.popleft()
    while _users:
        oldest = next(iter(_users.values()))
        if oldest and oldest[-1] > now - 60:
            break
        _users.popitem(last=False)
    recent = _users.pop(client, deque())
    while recent and recent[0] <= now - 60:
        recent.popleft()
    _users[client] = recent
    if len(_users) > 512:
        _users.popitem(last=False)
    if len(recent) >= 10 or len(_calls) >= 1500 or (len(_calls) >= 30 and _calls[-30] > now - 60):
        raise Unavailable(429, "Search limit reached. Try again later.")
    recent.append(now)
    _calls.append(now)


def _cached(key, client, load):
    with _lock:
        item = _cache.get(key)
        if item and item[0] > time.monotonic():
            _cache.move_to_end(key)
            return item[1]
        if not _slots.acquire(blocking=False):
            raise Unavailable(429, "Search is busy. Try again shortly.")
        try:
            _reserve(client)
        except Exception:
            _slots.release()
            raise
    try:
        data = load()
        with _lock:
            _cache[key] = (time.monotonic() + 600, data)
            _cache.move_to_end(key)
            if len(_cache) > 128:
                _cache.popitem(last=False)
        return data
    finally:
        _slots.release()


def _preview(sound):
    if not isinstance(sound, dict) or sound.get("license") not in (CC0, CC0.replace("https:", "http:")):
        return None
    sid = str(sound.get("id", ""))
    previews = sound.get("previews") or {}
    if not re.fullmatch(r"[1-9][0-9]{0,11}", sid) or not isinstance(previews, dict):
        return None
    url = previews.get("preview-hq-ogg") or previews.get("preview-hq-mp3")
    if not isinstance(url, str) or not re.fullmatch(
            rf"https://cdn\.freesound\.org/previews/[0-9]+/{sid}_[0-9]+-hq\.(ogg|mp3)", url):
        return None
    try:
        duration = float(sound.get("duration", 0))
        if not math.isfinite(duration):
            return None
    except (ValueError, TypeError, OverflowError):
        return None
    return {"id": int(sid), "name": str(sound.get("name") or sid)[:100],
            "username": str(sound.get("username") or "")[:100], "duration": round(duration, 1),
            "license": CC0, "preview_url": url}


def lookup(client, *, q=None, size=10, sid=None):
    if sid is not None:
        if not re.fullmatch(r"[1-9][0-9]{0,11}", sid):
            raise Unavailable(400, "Invalid Freesound ID.")
        path, params = "/sounds/" + sid + "/", {"fields": FIELDS}
    else:
        q = (q or "").strip()
        if not q or len(q) > 120 or not 1 <= size <= 15:
            raise Unavailable(400, "Use a search of 1–120 characters and up to 15 results.")
        path = "/search/"
        params = dict(query=q, filter='license:"Creative Commons 0"', fields=FIELDS,
                      sort="rating_desc", page_size=size)
    token = os.environ.get("FREESOUND_API_KEY", "").strip()
    if not token:
        raise Unavailable()
    url = API + path + "?" + parse.urlencode(params)

    def load():
        data = _fetch(url, token)
        if not isinstance(data, dict):
            raise Unavailable()
        if sid is not None:
            result = _preview(data)
            if not result or str(result["id"]) != sid:
                raise Unavailable(404, "Only available CC0 previews can be imported.")
            return result
        rows = data.get("results")
        if not isinstance(rows, list):
            raise Unavailable()
        return [r for s in rows[:size] if (r := _preview(s))]

    return _cached(url, client, load)
