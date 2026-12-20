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
