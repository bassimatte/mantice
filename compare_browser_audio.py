"""Verify a Python WAV baseline and optionally check two browser exports."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly
import soundfile as sf

from engine.post_processing import integrated_loudness


MANIFEST = (
    Path(__file__).resolve().parent
    / "documentation/browser_audio_reference/measurement-manifest.json"
)


def verify_hash(path, expected):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"{path}: SHA-256 differs from the manifest")


def read_pcm(path, capture):
    with sf.SoundFile(path) as wav:
        expected = (
            "WAV",
            capture["wav_subtype"],
            capture["sample_rate_hz"],
            len(capture["channels"]),
            capture["frames"],
        )
        actual = (wav.format, wav.subtype, wav.samplerate, wav.channels, wav.frames)
        if actual != expected:
            raise ValueError(f"{path}: expected {expected}, got {actual}")
        pcm = wav.read(dtype="int16", always_2d=True)
    if not np.any(pcm, axis=0).all():
        raise ValueError(f"{path}: each channel must contain signal")
    return pcm


def measure(pcm, rate):
    audio = pcm.astype(np.float64) / 32768
    loudness = integrated_loudness(audio, rate)
    if not np.isfinite(loudness):
        raise ValueError("Integrated loudness is below the measurement gate")
    return {
        "integrated_lufs": float(loudness),
        "sample_peak_dbfs": float(20 * np.log10(np.max(np.abs(audio)))),
        "true_peak_dbtp_estimate": float(
            20 * np.log10(np.max(np.abs(resample_poly(audio, 4, 1, axis=0))))
        ),
        "channel_rms_dbfs": (10 * np.log10(np.mean(audio**2, axis=0))).tolist(),
    }


def compare(manifest_path, preset, reference, candidate, repeat):
    manifest = json.loads(manifest_path.read_text())
    entry = next((item for item in manifest["renders"] if item["preset"] == preset), None)
    if entry is None:
        raise ValueError(f"Preset not found in the measurement manifest: {preset}")

    verify_hash(manifest_path.parent / entry["parameter_snapshot"], entry["parameter_snapshot_sha256"])
    verify_hash(reference, entry["wav_sha256"])
    capture = manifest["capture"]
    rate = capture["sample_rate_hz"]
    baseline = measure(read_pcm(reference, capture), rate)
    for name, value in baseline.items():
        # The manifest stores six decimal places.
        if not np.allclose(value, entry[name], rtol=0, atol=1e-6):
            raise ValueError(f"Reference {name}: measured {value}, manifest has {entry[name]}")

    report = {"preset": preset, "seed": entry["seed"], "reference": baseline, "passed": True}
    if candidate is None:
        return report

    pcm = read_pcm(candidate, capture)
    measured = measure(pcm, rate)
    loudness_delta = measured["integrated_lufs"] - baseline["integrated_lufs"]
    peak = measured["true_peak_dbtp_estimate"]
    peak_delta = peak - baseline["true_peak_dbtp_estimate"]
    left, right = measured["channel_rms_dbfs"]
    ref_left, ref_right = baseline["channel_rms_dbfs"]
    balance_delta = (left - right) - (ref_left - ref_right)
    checks = {
        "loudness_within_1_lufs": abs(loudness_delta) <= 1,
        "true_peak_within_1_5_db": abs(peak_delta) <= 1.5,
        "true_peak_at_or_below_minus_0_9_dbtp": peak <= -0.9,
        "stereo_balance_within_1_db": abs(balance_delta) <= 1,
        "repeat_pcm_identical": bool(np.array_equal(pcm, read_pcm(repeat, capture))),
    }
    report.update(
        candidate=measured,
        deltas={
            "integrated_lufs": loudness_delta,
            "true_peak_db": peak_delta,
            "stereo_balance_db": balance_delta,
        },
        checks=checks,
        passed=all(checks.values()),
    )
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=MANIFEST)
    parser.add_argument("--preset", default="Simple Drone")
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--candidate", type=Path)
    parser.add_argument("--repeat", type=Path, help="Second export with identical settings")
    args = parser.parse_args()
    if (args.candidate is None) != (args.repeat is None):
        parser.error("--candidate and --repeat must be supplied together")

    try:
        report = compare(args.manifest, args.preset, args.reference, args.candidate, args.repeat)
    except (OSError, RuntimeError, ValueError, KeyError) as error:
        parser.exit(2, f"{error}\n")
    print(json.dumps(report, indent=2, allow_nan=False))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
