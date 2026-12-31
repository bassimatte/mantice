# Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
# https://github.com/bassimatte/mantice/blob/main/LICENSE
"""Dev ASGI entry point for Pages preset publishing with read-only Freesound search."""
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Skip the audio asset background scan in this process.
os.environ["MANTICE_SHARE_ONLY"] = "1"
from .web_server import freesound_search, freesound_preview, GITHUB_BRANCH, share_name_suggestion, share_preset_endpoint

if GITHUB_BRANCH != "dev":
    raise RuntimeError("The Pages sharing service requires GITHUB_BRANCH=dev")

app = FastAPI(title="Mantice preset publishing", docs_url=None, redoc_url=None, openapi_url=None)
origin = os.environ.get("MANTICE_PAGES_ORIGIN", "").rstrip("/")
if origin:
    app.add_middleware(
        CORSMiddleware, allow_origins=[origin],
        allow_methods=["GET", "POST"], allow_headers=["Content-Type"],
    )


@app.get("/health")
async def health():
    return {"ok": True, "branch": GITHUB_BRANCH}


app.add_api_route("/api/share-name-suggestion", share_name_suggestion, methods=["GET"])
app.add_api_route("/api/share", share_preset_endpoint, methods=["POST"])

app.add_api_route("/api/freesound/search", freesound_search, methods=["GET"])
app.add_api_route("/api/freesound/preview", freesound_preview, methods=["GET"])
