import json
import os
import unittest
from unittest.mock import patch

from engine import web_server


class SentryConfigTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_public_dev_dsn_is_served(self):
        public = "https://" + "a" * 32 + "@o1.ingest.de.sentry.io/123"
        for branch, value, expected in [
            ("dev", public, public), ("main", public, None), ("dev", "", None),
            ("dev", public.replace("@", ":secret@"), None),
            ("dev", public.replace("sentry.io", "example.org"), None),
        ]:
            with self.subTest(branch=branch, value=value), patch.object(web_server, "GITHUB_BRANCH", branch):
                with patch.dict(os.environ, MANTICE_SENTRY_DSN=value):
                    response = await web_server.get_version()
                self.assertEqual(json.loads(response.body).get("sentryDsn"), expected)
