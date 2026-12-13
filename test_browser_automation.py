import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock

from engine.preset_loader import load_preset_from_yaml_string
from engine.web_server import _browser_custom_config, save_preset_endpoint


class BrowserAutomationTests(unittest.IsolatedAsyncioTestCase):
    async def test_save_automated_preset(self):
        params = {
            "automation": {"shimmer_wet": {"enabled": True, "start": 0, "end": 0.6}},
            "shimmer": {"wet": 0, "pitch_semitones": 7},
            "layers": [{"automation": {"volume_db": {
                "enabled": True, "mode": "random_walk", "center": -12, "depth": 6, "speed": "slow",
            }}}],
        }
        config = _browser_custom_config(params)
        self.assertEqual(config["preset"]["shimmer"]["pitch_semitones"], 7)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "auto.yaml"
            request = AsyncMock()
            request.json.return_value = {"path": str(path), "params": params, "create_new": True}
            response = await save_preset_endpoint(request)
            self.assertEqual(response.status_code, 200)
            preset = load_preset_from_yaml_string(path.read_text())
        self.assertEqual(preset["automation"], params["automation"])
        self.assertEqual(preset["layers"][0]["automation"], params["layers"][0]["automation"])
        self.assertEqual(preset["shimmer"]["pitch_semitones"], 7)

    def test_invalid_controls_rejected(self):
        for curve in [
            {"start": 0, "end": 2}, {"start": 0, "end": float("nan")},
            {"breakpoints": [{"t": 0, "value": 0}, {"t": 0, "value": 1}]},
            {"breakpoints": [{"t": 0, "value": 0}] * 1025},
            {"mode": "random_walk", "center": 0.4, "depth": -0.2},
            {"mode": "random_walk", "center": 0.4, "depth": 0.1, "speed": "invalid"},
        ]:
            with self.subTest(curve=curve):
                self.assertIsNone(_browser_custom_config({
                    "layers": [{}], "automation": {"reverb_mix": {"enabled": True, **curve}},
                }))
        self.assertIsNone(_browser_custom_config({"layers": [{
            "automation": {"unknown": {"enabled": True, "start": 0, "end": 1}},
        }]}))
