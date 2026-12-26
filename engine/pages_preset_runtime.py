# Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
# https://github.com/bassimatte/mantice/blob/main/LICENSE
"""Preset worker entry point. The virtual filesystem contains only build assets."""
from __future__ import annotations

import json
from pathlib import Path
import re

import yaml

from .generator import mutate_ui_params
from .preset_client import (
    _preset_to_ui_params, _ui_params_to_preset, browser_custom_config, generate_from_request,
)
from .preset_loader import load_preset_from_yaml_string

SAMPLES = Path("/mantice/samples")
PITCHES = json.loads((SAMPLES / "pitch_cache.json").read_text(encoding="utf-8"))


def dispatch(path, body):
    if path == "/api/browser-audio/config":
        config = browser_custom_config(body, SAMPLES, PITCHES)
        return {"ok": config is not None, "browser_live": config}
    if path == "/api/generate":
        return generate_from_request(body)
    if path == "/api/mutate" and isinstance(body.get("params"), dict):
        amount = float(body.get("amount", .3))
        return {"ok": True, "params": mutate_ui_params(body["params"], amount)}
    if path == "/api/preset/load-yaml":
        preset = load_preset_from_yaml_string(body["yaml"])
        params = _preset_to_ui_params(preset)
        return {"ok": True, "params": params, "name": params.get("name", "")}
    if path == "/api/export-preset":
        preset = _ui_params_to_preset(body["params"])
        return {"ok": True, "yaml": yaml.safe_dump(preset, allow_unicode=True, sort_keys=False)}
    return {"ok": False, "error": "Unsupported preset operation"}


def request(path, json_body, assets_json="[]"):
    try:
        if len(json_body.encode()) > 256 * 1024:
            raise ValueError("Preset input exceeds 256 KB")
        assets = json.loads(assets_json)
        if path == "/api/browser-audio/config":
            for source in assets[:12]:
                if re.fullmatch(r"(?:wavetables/local/[a-f0-9-]{36}|shared/wavetables/[a-f0-9]{64})\.wav|freesound_cache/browser-\d{1,12}\.(?:ogg|mp3)", source):
                    asset = SAMPLES / source
                    asset.parent.mkdir(parents=True, exist_ok=True)
                    asset.touch()
        result = dispatch(path, json.loads(json_body))
        return json.dumps(result, allow_nan=False)
    except (AttributeError, ArithmeticError, KeyError, TypeError, ValueError, OSError, yaml.YAMLError) as exc:
        return json.dumps({"ok": False, "error": str(exc)})
