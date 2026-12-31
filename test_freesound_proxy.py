"""No live credentials or requests. Run with python -m unittest test_freesound_proxy."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock

from fastapi.testclient import TestClient
from engine import freesound as fs, web_server as web

PREVIEW = "https://cdn.freesound.org/previews/123/123456_99-hq.ogg"
SOUND = dict(id=123456, name="Rain", username="Demo", license=fs.CC0, duration=2.5,
             previews={"preview-hq-ogg": PREVIEW})


class Search(unittest.TestCase):
    def setUp(self):
        fs._cache.clear()
        fs._users.clear()
        fs._calls.clear()
        self.env = patch.dict(os.environ, {"FREESOUND_API_KEY": "test-key", "MANTICE_VST3_DATA": ""})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.client = TestClient(web.app)
        self.addCleanup(self.client.close)
        self.opener = MagicMock()
        self.response = self.opener.open.return_value.__enter__.return_value
        self.response.read.return_value = json.dumps({"results": [SOUND]}).encode()
        opener = patch.object(fs.request, "build_opener", return_value=self.opener)
        opener.start()
        self.addCleanup(opener.stop)

    def search(self, q="wind"):
        return self.client.get("/api/freesound/search", params={"q": q})

    def test_secret_only_in_header_and_cache(self):
        response = self.search("wind & rain")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["results"][0]["preview_url"], PREVIEW)
        self.assertNotIn("test-key", response.text)
        req = self.opener.open.call_args.args[0]
        self.assertEqual(req.get_header("Authorization"), "Token test-key")
        self.assertNotIn("test-key", req.full_url)
        self.assertIn("query=wind+%26+rain", req.full_url)
        self.assertIn("license%3A%22Creative+Commons+0%22", req.full_url)
        self.search("wind & rain")
        self.assertEqual(self.opener.open.call_count, 1)
        with patch.object(fs.time, "monotonic", return_value=fs.time.monotonic()+601):
            fs.lookup("demo", q="wind & rain")
        self.assertEqual(self.opener.open.call_count, 2)

    def test_unavailable_and_bad_inputs(self):
        self.assertEqual(self.search(" " * 30).status_code, 400)
        self.assertEqual(self.search("a" * 121).status_code, 400)
        self.assertEqual(self.client.get("/api/freesound/preview?id=bad").status_code, 400)
        os.environ.pop("FREESOUND_API_KEY")
        self.assertEqual(self.search().status_code, 503)
        self.opener.open.assert_not_called()

    def test_rate_limit_and_cache_hits(self):
        for i in range(10):
            self.assertEqual(self.search(str(i)).status_code, 200)
        self.assertEqual(self.search("more").status_code, 429)
        self.assertEqual(self.search("1").status_code, 200)
        self.assertEqual(self.opener.open.call_count, 10)
        for i in range(20):
            fs.lookup(str(i), q=f"sound{i}")
        with self.assertRaises(fs.Unavailable) as ctx:
            fs.lookup("other", q="next")
        self.assertEqual(ctx.exception.status, 429)

    def test_fail_closed_and_redact_errors(self):
        self.response.read.return_value = json.dumps({"results":[
            dict(SOUND, license="https://creativecommons.org/licenses/by/4.0/"),
            dict(SOUND, previews={"preview-hq-ogg":"https://example.org/a.ogg"})]}).encode()
        self.assertEqual(self.search().json()["results"], [])
        self.response.read.return_value = json.dumps(dict(SOUND, license=None)).encode()
        self.assertEqual(self.client.get("/api/freesound/preview?id=123456").status_code, 404)
        self.opener.open.side_effect = OSError("test-key")
        result = self.search("other")
        self.assertEqual(result.status_code, 503)
        self.assertNotIn("test-key", result.text)

    def test_metadata_only_on_railway(self):
        os.environ["RAILWAY_ENVIRONMENT_ID"] = "mock"
        self.response.read.return_value = json.dumps(SOUND).encode()
        blocked = self.client.get("/api/freesound/search?q=rain", headers={"Origin":"https://other.invalid"})
        self.assertEqual(blocked.status_code, 403)
        self.opener.open.assert_not_called()
        result = self.client.get("/api/freesound/preview?id=123456", headers={"Origin":"https://bassimatte.github.io"})
        self.assertEqual(result.json()["sound"]["preview_url"], PREVIEW)
        self.assertEqual(self.client.get("/api/freesound/load_by_id?id=123456").status_code, 403)
        self.assertEqual(self.client.post("/api/freesound/cache", json={"id":123456}).status_code, 403)
        self.assertEqual(self.opener.open.call_count, 1)

    def test_local_import_gets_url_from_validated_id(self):
        os.environ.pop("RAILWAY_ENVIRONMENT_ID", None)
        self.response.read.side_effect = [json.dumps(SOUND).encode(), b"audio"]
        with tempfile.TemporaryDirectory() as d, patch.object(web, "_FS_CACHE_DIR", Path(d)):
            r = self.client.post("/api/freesound/cache", json={"id":123456, "preview_url":"ignored"})
            self.assertTrue(r.json()["ok"])
            self.assertEqual((Path(d)/"123456.ogg").read_bytes(), b"audio")
            self.assertEqual(self.opener.open.call_args.args[0], PREVIEW)
            self.assertEqual(self.client.get("/api/freesound/load_by_id?id=123456").status_code, 200)
            self.assertEqual(self.opener.open.call_count, 2)
