"""Regression checks for the browser wavetable publishing boundary."""
import base64
import struct
import unittest
from unittest.mock import patch

from engine import web_server


class PagesSharingTests(unittest.TestCase):
    def setUp(self):
        self.source = "wavetables/local/11111111-2222-3333-4444-555555555555.wav"
        payload = bytes(2048 * 4)
        self.wav = struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + len(payload),
                               b"WAVE", b"fmt ", 16, 3, 1, 44100, 176400, 4, 32,
                               b"data", len(payload)) + payload
        self.patch = {"layers":[{"type":"wavetable","wavetable_source":self.source}]}

    def test_browser_table_is_validated_and_published_by_digest(self):
        tables = web_server._decode_browser_share_tables(
            self.patch, {self.source:base64.b64encode(self.wav).decode()})
        with patch.object(web_server,"_github_put_content") as publish:
            assets = web_server._publish_shared_wavetables(self.patch,tables)
        self.assertEqual(len(assets),1)
        self.assertTrue(assets[0]["path"].startswith("shared/wavetables/"))
        self.assertEqual(publish.call_args.args[1],self.wav)
        self.assertEqual(self.patch["layers"][0]["wavetable_source"],assets[0]["path"])

    def test_malformed_or_unreferenced_table_is_rejected(self):
        with self.assertRaises(ValueError):
            web_server._decode_browser_share_tables(self.patch,{self.source:"AAAA"})
        with self.assertRaises(ValueError):
            web_server._decode_browser_share_tables({"layers":[]},{self.source:base64.b64encode(self.wav).decode()})


class ManifestBranchTests(unittest.TestCase):
    def test_conflict_retry_reads_the_target_branch_and_preserves_new_entries(self):
        import io
        import json
        from urllib.error import HTTPError

        def response(sha, values):
            contents = base64.b64encode(json.dumps(values).encode()).decode()
            return io.BytesIO(json.dumps({"sha":sha,"content":contents}).encode())

        conflict = HTTPError("https://api.github.com/",409,"Conflict",{},None)
        with patch.object(web_server,"GITHUB_BRANCH","dev"), patch.object(web_server,"GITHUB_TOKEN","test"), \
                patch.object(web_server.urllib.request,"urlopen",side_effect=[
                    response("first",{"before":"Existing"}), conflict,
                    response("second",{"before":"Existing","other":"Concurrent"}), io.BytesIO(b"{}"),
                ]) as requests:
            web_server._update_shared_manifest({"new":{"name":"Test"}})

        for index in (0,2):
            self.assertTrue(requests.call_args_list[index].args[0].full_url.endswith("manifest.json?ref=dev"))
        payload = json.loads(requests.call_args_list[3].args[0].data)
        self.assertEqual(payload["sha"],"second")
        self.assertEqual(payload["branch"],"dev")
        self.assertEqual(json.loads(base64.b64decode(payload["content"])),
                         {"before":"Existing","other":"Concurrent","new":{"name":"Test"}})

    def test_gallery_lists_files_from_target_branch(self):
        import asyncio
        import io
        import json

        listed = [{"name":"test-dev.yaml"}]
        with patch.object(web_server,"GITHUB_BRANCH","dev"), \
                patch.object(web_server,"_fetch_shared_manifest",return_value={"test-dev":{"name":"Dev test"}}), \
                patch.object(web_server.urllib.request,"urlopen",return_value=io.BytesIO(json.dumps(listed).encode())) as request:
            response = asyncio.run(web_server.get_gallery_manifest())

        self.assertTrue(request.call_args.args[0].full_url.endswith("/shared?ref=dev"))
        self.assertEqual(json.loads(response.body)["presets"][0]["id"],"test-dev")
