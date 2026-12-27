# Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
# https://github.com/bassimatte/mantice/blob/main/LICENSE
"""Prepare browser-compatible PCM alternatives without runtime conversion."""
from pathlib import Path

import soundfile as sf


def build_fallbacks(samples: Path, destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=True)
    for source in sorted(samples.glob("*.ogg")):
        audio, rate = sf.read(source, dtype="float32")
        sf.write(destination / (source.name + ".wav"), audio, rate, subtype="PCM_24")


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    build_fallbacks(root / "samples", root / "engine/static/browser-audio/pcm")
