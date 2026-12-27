# Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
# https://github.com/bassimatte/mantice/blob/main/LICENSE
"""Build the Mantice dev experiment for a plain static host."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import asyncio
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import urlparse
from urllib.request import urlopen
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import yaml

os.environ["MANTICE_PAGES_BUILD"] = "1"
from engine import web_server as server
from scripts.build_sample_fallbacks import build_fallbacks


def tracked(pattern: str) -> list[Path]:
    result = subprocess.check_output(["git", "ls-files", "-z", "--", pattern], cwd=ROOT, text=True)
    return [ROOT / path for path in result.split("\0") if path]


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")


def copy_file(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, destination)


def bundle_preset_runtime(out: Path) -> None:
    data = out / "data"
    root = data / "pyodide"
    root.mkdir()
    manifest = json.loads((ROOT / "scripts/pyodide-files.json").read_text(encoding="utf-8"))
    version = manifest["version"]

    def download(item):
        name, digest = item
        with urlopen(f"https://cdn.jsdelivr.net/pyodide/v{version}/full/{name}", timeout=60) as response:
            content = response.read()
        if hashlib.sha256(content).hexdigest() != digest:
            raise ValueError(f"Unexpected digest for {name}")
        (root / name).write_bytes(content)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(download, manifest["files"].items()))
    modules = ("__init__", "config", "generator", "massive_generator", "master_processing",
               "pages_preset_runtime", "preset_client", "preset_loader", "vowel_formants")
    license_url = f"https://raw.githubusercontent.com/pyodide/pyodide/{version}/LICENSE"
    with urlopen(license_url, timeout=60) as response:
        license_bytes = response.read()
    if hashlib.sha256(license_bytes).hexdigest() != manifest["license_sha256"]:
        raise ValueError("Unexpected Pyodide license digest")
    (root / "LICENSE").write_bytes(license_bytes)
    (root / "SOURCE.txt").write_text(f"https://github.com/pyodide/pyodide/tree/{version}\n", encoding="utf-8")
    with ZipFile(data / "preset-runtime.zip", "w", ZIP_DEFLATED) as bundle:
        for name in modules:
            path = ROOT / "engine" / f"{name}.py"
            bundle.write(path, path.relative_to(ROOT))
        for path in (ROOT / "presets/experimental").glob("Massive *.yaml"):
            bundle.write(path, path.relative_to(ROOT))
        bundle.writestr("samples/pitch_cache.json", json.dumps(server._pitch_cache))
        for asset in (out / "samples").rglob("*"):
            if asset.is_file():
                # Python only needs file existence. Web Audio fetches the actual audio data.
                bundle.writestr(asset.relative_to(out).as_posix(), b"")


def build(out: Path, share_origin: str, branch: str) -> None:
    # Copy the committed site entry points. The active HTML comes from the
    # instrument source so an old copy under docs can't silently change the build.
    copy_file(ROOT / "LICENSE", out / "LICENSE.txt")
    copy_file(ROOT / "AUDIO-CREDITS.md", out / "AUDIO-CREDITS.md")
    for path in tracked("docs"):
        copy_file(path, out / path.relative_to(ROOT / "docs"))
    modules = ROOT / "engine/static/browser-audio"
    for path in modules.iterdir():
        if path.suffix in {".mjs", ".html", ".css"}:
            copy_file(path, out / "browser-audio" / path.name)
    index = (ROOT / "engine/static/index.html").read_text(encoding="utf-8")
    config = json.dumps({"shareOrigin": share_origin, "sharedBranch": branch})
    assert index.count("</head>") == 1
    index = index.replace("</head>", f'<script>window.MANTICE_PAGES = {config};</script>\n</head>')
    (out / "index.html").write_text(index, encoding="utf-8")
    (out / ".nojekyll").touch()

    data = out / "data"
    catalog = []
    for path in tracked("presets"):
        if path.suffix != ".yaml" or path.relative_to(ROOT / "presets").parts[0] == "generated":
            continue
        rel = path.relative_to(ROOT)
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
        meta = raw.get("meta") or {}
        params = server._preset_to_ui_params(server.load_preset(str(path)))
        audio = server._browser_live_config(path, params)
        if not audio:
            raise ValueError(f"No browser configuration for {rel}")
        result = {"ok": True, "params": params, "browser_live": audio}
        preset_id = server._browser_audio_preset_id(str(path), params)
        if preset_id:
            result["browser_audio"] = preset_id
            snapshot = server._browser_audio_snapshot(preset_id)
            result["browser_audio_seed"] = snapshot["synthesis_constructor"]["seed"]
            initial = json.loads((server._BROWSER_AUDIO_REFERENCE / f"{preset_id}-initial-state.json").read_text(encoding="utf-8"))
            write_json(data / "reference" / f"{preset_id}.json", {"snapshot": snapshot, "initial": initial})
        write_json(data / "preset" / rel.with_suffix(".json"), result)
        catalog.append({"name": raw.get("name") or meta.get("name") or path.stem,
                        "category": rel.parts[1], "tags": meta.get("tags", []),
                        "path": rel.as_posix(), "filename": path.name, "source": "official"})

    gallery = []
    shared = ROOT / "shared"
    manifest = json.loads((shared / "manifest.json").read_text(encoding="utf-8"))
    for path in tracked("shared"):
        if path.parent != shared or path.suffix != ".yaml" or not re.fullmatch(r"[a-zA-Z0-9_-]{1,120}", path.stem):
            continue
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
        for layer in raw.get("layers", []):
            source = layer.get("wavetable_source", "")
            match = re.fullmatch(r"shared/wavetables/([a-f0-9]{64})\.wav", source or "")
            if match:
                asset = ROOT / source
                if hashlib.sha256(asset.read_bytes()).hexdigest() != match[1]:
                    raise ValueError(f"Incorrect shared wavetable digest for {path.name}")
                new_source = f"wavetables/shared/{match[1]}.wav"
                layer["wavetable_source"] = new_source
                copy_file(asset, out / "samples" / new_source)
        params = server._preset_to_ui_params(raw)
        audio = server._browser_coefficients(server._ui_params_to_preset(params))
        write_json(data / "shared" / f"{path.stem}.json", {"ok": True, "params": params, "browser_live": audio})
        entry = manifest.get(path.stem, {})
        if isinstance(entry, str):
            entry = {"name": entry}
        name = entry.get("name") or re.sub(r"_\d{8}_[a-f0-9]+$", "", path.stem).replace("_", " ")
        gallery.append({"id": path.stem, "name": name, "author": entry.get("author", "Anonymous"),
                        "plays": entry.get("plays", 0), "created": entry.get("created"),
                        "parent_id": entry.get("parent_id"), "layer_count": len(params["layers"])})
        catalog.append({"id": path.stem, "name": name, "category": "community",
                        "source": "community", "path": f"shared/{path.name}", "filename": path.name, "tags": []})

    for path in tracked("samples"):
        if path.suffix in {".wav", ".ogg", ".flac", ".mp3"} and "freesound_cache" not in path.parts:
            copy_file(path, out / path.relative_to(ROOT))
    build_fallbacks(out / "samples", out / "browser-audio/pcm")
    for space in ("plate", "hall", "cave", "cathedral", "infinite"):
        copy_file(ROOT / "engine/impulse_responses" / f"{space}.wav", data / "impulse" / f"{space}.wav")

    samples = asyncio.run(server.list_samples())["samples"]
    samples = [sample for sample in samples if (out / "samples" / sample["file"]).is_file()]
    tables = [table for table in server._available_wavetables() if (out / "samples" / table["source"]).is_file()]
    write_json(data / "presets.json", catalog)
    write_json(data / "gallery.json", {"ok": True, "presets": gallery})
    write_json(data / "samples.json", {"samples": samples})
    write_json(data / "wavetables.json", {"ok": True, "wavetables": tables})
    for sample in samples:
        name = sample["file"]
        pitch = server._pitch_cache.get(name)
        write_json(data / "sample-pitch" / f"{name}.json", {"hz": pitch, "cached": pitch is not None})
    for path in (out / "samples/wavetables").rglob("*.wav"):
        source = path.relative_to(out / "samples").as_posix()
        # The existing scope function is file-based and needs the built-in or
        # materialized path. Read it against the build's independent sample tree.
        samples_root = server._SAMPLES_DIR
        try:
            server._SAMPLES_DIR = out / "samples"
            for frame_size in (512, 1024, 2048, 4096):
                scope = server._wavetable_scope_data(source, frame_size)
                write_json(data / "wavetable-scope" / source / f"{frame_size}.json", {"ok": True, **scope})
        finally:
            server._SAMPLES_DIR = samples_root
    sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    version = {"sha": sha, "repo": "https://github.com/bassimatte/mantice"}
    if branch == "dev":
        version["liveMasterDrive"] = "4x"
    elif branch == "main":
        # Public browser ingestion key for Mantice, never a Sentry API token.
        version["sentryDsn"] = "https://0f030865cc69d7f303839fe4a9d20132@o4512627276316672.ingest.de.sentry.io/4512628402487376"
        version["sentryEnvironment"] = "production"
    version["dspProfile"] = "combined"
    version["inlineExportSupport"] = True
    write_json(data / "version.json", version)
    bundle_preset_runtime(out)
    print(f"Built {len(catalog) - len(gallery)} official and {len(gallery)} shared presets in {out}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="New output directory")
    parser.add_argument("--share-origin", default="")
    parser.add_argument("--branch", choices=("dev", "main"), default="dev")
    args = parser.parse_args()
    if args.share_origin:
        parsed = urlparse(args.share_origin)
        if parsed.scheme != "https" or not parsed.hostname or parsed.netloc != parsed.hostname or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
            parser.error("--share-origin must be an HTTPS origin")
    out = args.out.resolve()
    if out.exists():
        parser.error("--out must be a new directory")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        staging = Path(temp) / "site"
        staging.mkdir()
        build(staging, args.share_origin.rstrip("/"), args.branch)
        staging.rename(out)


if __name__ == "__main__":
    main()
