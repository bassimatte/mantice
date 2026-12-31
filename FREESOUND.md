# Freesound search on Mantice Pages

In a granular layer, open Freesound and search or paste a sound link. Search terms and pasted IDs go to Mantice’s server and Freesound. Only CC0 previews are offered. The browser requests audio directly from Freesound and caches imports in IndexedDB. Browser-only imports still cannot be published with shared presets.

The first search may take a few seconds while the service wakes. If the hosted service is unavailable, expand the personal token option. A personal token is kept in memory and sent only to Freesound. Clear it to go back to hosted search. Using a personal token bypasses Railway for search.

## Enable the existing Railway service

1. Revoke the exposed application credential at [Freesound](https://freesound.org/apiv2/apply/). Earlier published files and source history can still contain it. Check the [API terms](https://freesound.org/help/tos_api/) for the intended use.
2. Store the new credential as a sealed Railway variable named `FREESOUND_API_KEY` on the production Mantice service. Keep it out of Pages, GitHub Actions, plugins and URLs. Development may use its own key. If hosting on a different Pages origin set `MANTICE_PAGES_ORIGIN` to that HTTPS origin.
3. Deploy the backend and Pages build. The build reuses the configured sharing origin. Verify a search for rain, a preview, an import and a pasted CC0 ID. Browser requests to Mantice must contain no API credentials. With no server key the hosted search returns 503. Existing playback and the optional personal token path remain available.

The two read-only routes are `GET /api/freesound/search?q=rain` and `GET /api/freesound/preview?id=123456`. The plugin can use the same service. The older audio-writing routes are for local editors only. On Railway use the Pages player for imports.

A single process retains up to 128 metadata responses for ten minutes. Uncached requests are limited to four concurrent calls, ten per minute per observed client address, 30 per minute overall and 1,500 in 24 hours. Limits are local to the worker and reset on restart or sleep. Shared addresses can share a limit. This protects the API quota on a best-effort basis. It cannot guarantee the monthly hosting budget. No keepalive, extra service, database or volume is required. Review Free usage for both dev and production.

## Test

Run `python -m unittest test_freesound_proxy` with the server dependencies and httpx. Run `node test_freesound_pages.cjs` with Playwright, Chromium and MANTICE_PAGES_TEST_URL pointing to the built Pages site. Both tests mock external requests.
