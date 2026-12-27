"""Keep recording credits and grants aligned with the release files."""
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from engine import web_server

ROOT = Path(__file__).parent


class AudioRights(unittest.IsolatedAsyncioTestCase):
    def test_inventory(self):
        manifest = json.loads((ROOT / "samples/manifest.json").read_text())
        credits = (ROOT / "AUDIO-CREDITS.md").read_text()
        page = (ROOT / "docs/index.html").read_text()
        self.assertEqual(page, (ROOT / "engine/static/index.html").read_text())
        self.assertNotIn("All samples are licensed", page)
        self.assertNotIn("18 CC0", page)
        files = {f.name for f in (ROOT / "samples").iterdir()
                 if f.suffix in (".ogg", ".wav", ".mp3", ".flac")}
        self.assertEqual(files, {e["file"] for e in manifest})
        for entry in manifest:
            data = (ROOT / "samples" / entry["file"]).read_bytes()
            self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"])
            self.assertIn(entry["source_url"], credits)
            self.assertIn(entry["source_url"], page)
        self.assertIn("CC BY 4.0", page)
        self.assertIn("xpoki", page)
        samples = {e["file"]: e for e in manifest}
        self.assertTrue(samples["chime.ogg"]["composition_review"])
        metal = samples["metal_resonance.ogg"]
        self.assertEqual(metal["license"], "https://creativecommons.org/publicdomain/zero/1.0/")
        self.assertIn(metal["previous_notice"], credits)
        self.assertIn("original listing deleted", page)

    async def test_unconfirmed_share_does_not_publish(self):
        class Request:
            async def stream(self):
                yield b'{"params":{"layers":[]}}'

        with patch.object(web_server, "GITHUB_TOKEN", "test"), \
                patch.object(web_server, "_fetch_shared_manifest") as fetch:
            result = await web_server.share_preset_endpoint(Request())
            self.assertEqual(result.status_code, 400)
            self.assertIn(b"sharing rights", result.body)
            fetch.assert_not_called()
