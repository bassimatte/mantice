# Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
# https://github.com/bassimatte/mantice/blob/main/LICENSE
"""Preset operations shared by the FastAPI server and the Pages worker."""
from __future__ import annotations

import re

import yaml

from .generator import generate_preset, mutate_preset
from .preset_loader import load_preset_from_yaml_string


def _preset_to_ui_params(preset: dict) -> dict:
    """Extract editable parameters from a loaded preset for the UI."""
    layers_info = []
    for i, layer in enumerate(preset.get("layers", [])):
        layers_info.append({
            "index": i,
            "name": layer.get("name", f"Layer {i}"),
                "type": layer.get("type", "fm"),
                "source": layer.get("source", "singing_bowl.ogg"),
                "grain_size": layer.get("grain_size", 80),
                "density": layer.get("density", 15),
                "pitch_spread": layer.get("pitch_spread", 0.3),
                "position": layer.get("position", 0.5),
                "scatter": layer.get("scatter", 0.5),
                "envelope": layer.get("envelope", "hann"),
                "position_mode": layer.get("position_mode", "linear"),
                "position_chaos": layer.get("position_chaos", 0.3),
                "pitch_mode": layer.get("pitch_mode", "resample"),
                "pitch_semitones": layer.get("pitch_semitones", 0.0),
                "sample_root_hz": layer.get("sample_root_hz"),
                "stereo_width": layer.get("stereo_width", 0.8),
                "wavetable_source": layer.get("wavetable_source", ""),
                "wavetable_frame_size": layer.get("wavetable_frame_size", 2048),
                "wavetable_frames": layer.get("wavetable_frames", 256),
                "wavetable_position": layer.get("wavetable_position", 0.0),
                "wavetable_scan_start": layer.get("wavetable_scan_start", 0.0),
                "wavetable_scan_end": layer.get("wavetable_scan_end", 1.0),
                "wavetable_scan_rate": layer.get("wavetable_scan_rate", 0.01),
                "wavetable_scan_mode": layer.get("wavetable_scan_mode", "pingpong"),
                "wavetable_scan_shape": layer.get("wavetable_scan_shape", ""),
                "wavetable_scan_direction": layer.get("wavetable_scan_direction", ""),
                "wavetable_tremor_amount": layer.get("wavetable_tremor_amount", 0.0),
                "wavetable_tremor_rate": layer.get("wavetable_tremor_rate", 0.3),
                "wavetable_audio_rate_scan": bool(layer.get("wavetable_audio_rate_scan", False)),
                "wavetable_detune_cents": layer.get("wavetable_detune_cents", 7.0),
                "wavetable_unison_mode": layer.get("wavetable_unison_mode", "synthetic"),
                "wavetable_unison_spread": layer.get("wavetable_unison_spread", 0.8),
                "wavetable_unison_blend": layer.get("wavetable_unison_blend", 0.75),
                "wavetable_name": layer.get("wavetable_name", ""),
                "wavetable_sha256": layer.get("wavetable_sha256", ""),
                "wavetable_source_url": layer.get("wavetable_source_url", ""),
                "wavetable_creator": layer.get("wavetable_creator", ""),
                "wavetable_license": layer.get("wavetable_license", ""),
                "root": layer.get("root", 100),
                "tuning_degree": layer.get("tuning_degree", "unison"),
                "voices": layer.get("voices", 4),
                "ratios": layer.get("ratios", [1.0]),
                "fm_ratios": layer.get("fm_ratios", [1.0]),
                "fm_index": layer.get("fm_index", 0.5),
                "amp_min": layer.get("amp_min", 0.1),
                "amp_max": layer.get("amp_max", 0.4),
                "drift": layer.get("drift", 0.002),
                "volume_db": float(layer.get("volume_db", 0.0)),
                "band": layer.get("band", "mid"),
                "quadrant": layer.get("quadrant", "center"),
                "trajectory_x": layer.get("trajectory_x", "drift"),
                "trajectory_y": layer.get("trajectory_y", "none"),
                "speed": layer.get("speed", 0.01),
                "spatial_motion": {
                    "quadrant": layer.get("quadrant", "center"),
                    "trajectory_x": layer.get("trajectory_x", "drift"),
                    "trajectory_y": layer.get("trajectory_y", "none"),
                    "speed": layer.get("speed", 0.01),
                },
                "pan": float(layer.get("pan", 0.0)),
                "width": float(layer.get("width", 1.0)),
                "spread": float(layer.get("spread", 1.0)),
                "blend": float(layer.get("blend", 1.0)),
                "muted": bool(layer.get("muted", False)) or not bool(layer.get("enabled", True)),
                "harmonics": layer.get("harmonics", 4),
                "harmonic_decay": layer.get("harmonic_decay", 0.7),
                "noise_amount": layer.get("noise_amount", 0.0),
                "noise_color": layer.get("noise_color", "pink"),
                "elevation": layer.get("elevation", 0.0),
                "elevation_motion": layer.get("elevation_motion", "static"),
                "elevation_speed": layer.get("elevation_speed", 0.1),
                "elevation_range": layer.get("elevation_range", 60.0),
                "chorus_rate": layer.get("chorus_rate", 0.5),
                "chorus_depth": layer.get("chorus_depth", 0.005),
                "chorus_mix": layer.get("chorus_mix", 0.0),
                "chorus_voices": layer.get("chorus_voices", 2),
                "flanger_wet": layer.get("flanger_wet", 0.0),
                "flanger_rate": layer.get("flanger_rate", 0.25),
                "flanger_depth": layer.get("flanger_depth", 0.5),
                "flanger_feedback": layer.get("flanger_feedback", 0.4),
                "phaser_wet": layer.get("phaser_wet", 0.0),
                "phaser_rate": layer.get("phaser_rate", 0.5),
                "phaser_depth": layer.get("phaser_depth", 0.7),
                "phaser_center_hz": layer.get("phaser_center_hz", 800.0),
                "phaser_feedback": layer.get("phaser_feedback", 0.0),
                "phaser_stages": layer.get("phaser_stages", 4),
                "filter_type": layer.get("filter_type", "off"),
                "filter_cutoff": layer.get("filter_cutoff", 2000),
                "filter_resonance": layer.get("filter_resonance", 1.0),
                "filter_lfo_rate": layer.get("filter_lfo_rate", 0.1),
                "filter_lfo_depth": layer.get("filter_lfo_depth", 0.0),
                "filter_lfo_shape": layer.get("filter_lfo_shape", "sine"),
                "filter_vowel": layer.get("filter_vowel", "a"),
                "waveform": layer.get("waveform", "saw"),
                "detune_cents": layer.get("detune_cents", 8.0),
                "sub_mix": layer.get("sub_mix", 0.3),
                "distortion_drive": layer.get("distortion_drive", 0.0),
                "distortion_type": layer.get("distortion_type", "soft"),
                "position_mode": layer.get("position_mode", "linear"),
                "position_chaos": layer.get("position_chaos", 0.3),
                "automation": layer.get("automation") or {},
            })

    binaural = preset.get("binaural") or {}
    reverb = preset.get("reverb") or {}
    earth = preset.get("earth") or {}
    air = preset.get("air") or {}
    shimmer = preset.get("shimmer") or {}
    flanger = preset.get("flanger") or {}
    master = preset.get("master", {}) or {}
    eq = master.get("eq", {}) or {}
    comp = master.get("comp", {}) or {}

    return {
        "name": preset.get("meta", {}).get("name", "MANTICE"),
        "duration": preset.get("duration", 60),
        "spatial_depth": preset.get("spatial_depth", 1.0),
        "spatial_wet": preset.get("spatial_wet", 0.7),
        "saturation": preset.get("saturation", 0.3),
        "master": {
            "eq_low_cut_hz":  float(eq.get("low_cut_hz", 20.0)),
            "eq_bass_db":     float(eq.get("bass_db", 0.0)),
            "eq_bass_hz":     float(eq.get("bass_hz", 100.0)),
            "eq_lo_mid_db":   float(eq.get("lo_mid_db", eq.get("mid_db", 0.0))),
            "eq_lo_mid_hz":   float(eq.get("lo_mid_hz", 250.0)),
            "eq_lo_mid_q":    float(eq.get("lo_mid_q", 1.0)),
            "eq_hi_mid_db":   float(eq.get("hi_mid_db", 0.0)),
            "eq_hi_mid_hz":   float(eq.get("hi_mid_hz", 2500.0)),
            "eq_hi_mid_q":    float(eq.get("hi_mid_q", 1.0)),
            "eq_air_db":      float(eq.get("air_db", 0.0)),
            "eq_air_hz":      float(eq.get("air_hz", 10000.0)),
            "comp_threshold_db": float(comp.get("threshold_db", -18.0)),
            "comp_ratio":        float(comp.get("ratio", 2.5)),
            "comp_attack_ms":    float(comp.get("attack_ms", 50.0)),
            "comp_release_ms":   float(comp.get("release_ms", 200.0)),
            "comp_knee_db":      float(comp.get("knee_db", 3.0)),
            "comp_makeup_db":    float(comp.get("makeup_db", 4.0)),
            "output_gain_db":    float(master.get("output_gain_db", 0.0)),
        },
        "layers": layers_info,
        "binaural": {
            "enabled": binaural.get("enabled", False),
            "method": binaural.get("method", "detune"),
            "beat_hz": binaural.get("beat_hz", 6.0),
            "carrier_hz": binaural.get("carrier_hz", 200.0),
            "carrier_amplitude": binaural.get("carrier_amplitude", 0.15),
        },
        "reverb": {
            "enabled": reverb.get("enabled", False),
            "space": reverb.get("space", "cathedral"),
            "mix": reverb.get("mix", 0.3),
            "decay_trim": reverb.get("decay_trim", 1.0),
            "pre_delay_ms": reverb.get("pre_delay_ms", 0.0),
            "modulation_depth": reverb.get("modulation_depth", 0.0),
        },
        "earth": {
            "enabled": earth.get("enabled", False),
            "tectonic_frequency": earth.get("tectonic_frequency", 18),
            "pressure": earth.get("pressure", 0.4),
            "movement": earth.get("movement", 0.02),
        },
        "air": {
            "enabled": air.get("enabled", False),
            "intensity": air.get("intensity", 0.12),
            "movement": air.get("movement", 0.01),
            "turbulence": air.get("turbulence", 0.04),
        },
        "shimmer": {
            "wet":              float(shimmer.get("wet", 0.0)),
            "pitch_semitones":  float(shimmer.get("pitch_semitones", 12.0)),
            "feedback":         float(shimmer.get("feedback", 0.5)),
        },
        "flanger": {
            "wet":      float(flanger.get("wet", 0.0)),
            "rate":     float(flanger.get("rate", 0.25)),
            "depth":    float(flanger.get("depth", 0.5)),
            "feedback": float(flanger.get("feedback", 0.4)),
        },
        "automation": preset.get("automation") or {},
    }


def _ui_params_to_preset(params: dict) -> dict:
    """Convert UI parameter dict back to engine-compatible preset dict."""
    layers = []
    for l in params.get("layers", []):
        layers.append({
            "name": l.get("name", "Layer"),
            "muted": bool(l.get("muted", False)),
            "type": l.get("type", "fm"),
            "source": l.get("source", "singing_bowl.ogg"),
            "grain_size": float(l.get("grain_size", 80)),
            "density": float(l.get("density", 15)),
            "pitch_spread": float(l.get("pitch_spread", 0.3)),
            "position": float(l.get("position", 0.5)),
            "scatter": float(l.get("scatter", 0.5)),
            "envelope": l.get("envelope", "hann"),
            "position_mode": l.get("position_mode", "linear"),
            "position_chaos": float(l.get("position_chaos", 0.3)),
            "pitch_mode": l.get("pitch_mode", "resample"),
            "pitch_semitones": float(l.get("pitch_semitones", 0.0)),
            "sample_root_hz": l.get("sample_root_hz"),
            "stereo_width": float(l.get("stereo_width", 0.8)),
            "wavetable_source": l.get("wavetable_source", ""),
            "wavetable_frame_size": int(l.get("wavetable_frame_size", 2048)),
            "wavetable_frames": int(l.get("wavetable_frames", 256)),
            "wavetable_position": float(l.get("wavetable_position", 0.0)),
            "wavetable_scan_start": float(l.get("wavetable_scan_start", 0.0)),
            "wavetable_scan_end": float(l.get("wavetable_scan_end", 1.0)),
            "wavetable_scan_rate": float(l.get("wavetable_scan_rate", 0.01)),
            "wavetable_scan_mode": l.get("wavetable_scan_mode", "pingpong"),
            "wavetable_scan_shape": l.get("wavetable_scan_shape", ""),
            "wavetable_scan_direction": l.get("wavetable_scan_direction", ""),
            "wavetable_tremor_amount": float(l.get("wavetable_tremor_amount", 0.0)),
            "wavetable_tremor_rate": float(l.get("wavetable_tremor_rate", 0.3)),
            "wavetable_audio_rate_scan": bool(l.get("wavetable_audio_rate_scan", False)),
            "wavetable_detune_cents": float(l.get("wavetable_detune_cents", 7.0)),
            "wavetable_unison_mode": l.get("wavetable_unison_mode", "synthetic"),
            "wavetable_unison_spread": float(l.get("wavetable_unison_spread", 0.8)),
            "wavetable_unison_blend": float(l.get("wavetable_unison_blend", 0.75)),
            "wavetable_name": l.get("wavetable_name", ""),
            "wavetable_sha256": l.get("wavetable_sha256", ""),
            "wavetable_source_url": l.get("wavetable_source_url", ""),
            "wavetable_creator": l.get("wavetable_creator", ""),
            "wavetable_license": l.get("wavetable_license", ""),
            "root": float(l.get("root", 100)),
            "tuning_degree": l.get("tuning_degree", "unison"),
            "voices": int(l.get("voices", 4)),
            "ratios": l.get("ratios", [1.0]),
            "fm_ratios": l.get("fm_ratios", [1.0]),
            "fm_index": float(l.get("fm_index", 0.5)),
            "amp_min": float(l.get("amp_min", 0.1)),
            "amp_max": float(l.get("amp_max", 0.4)),
            "drift": float(l.get("drift", 0.002)),
            "volume_db": float(l.get("volume_db", 0.0)),
            "band": l.get("band", "mid"),
            "quadrant": (l.get("spatial_motion") or {}).get(
                "quadrant", l.get("quadrant", "center")
            ),
            "trajectory_x": (l.get("spatial_motion") or {}).get(
                "trajectory_x", l.get("trajectory_x", "drift")
            ),
            "trajectory_y": l.get("trajectory_y", "none"),
            "speed": float((l.get("spatial_motion") or {}).get(
                "speed", l.get("speed", 0.01)
            )),
            "pan": float(l.get("pan", 0.0)),
            "width": float(l.get("width", 1.0)),
            "spread": float(l.get("spread", 1.0)),
            "blend": float(l.get("blend", 1.0)),
            "flanger_wet":      float(l.get("flanger_wet", 0.0)),
            "flanger_rate":     float(l.get("flanger_rate", 0.25)),
            "flanger_depth":    float(l.get("flanger_depth", 0.5)),
            "flanger_feedback": float(l.get("flanger_feedback", 0.4)),
            "phaser_wet":       float(l.get("phaser_wet", 0.0)),
            "phaser_rate":      float(l.get("phaser_rate", 0.5)),
            "phaser_depth":     float(l.get("phaser_depth", 0.7)),
            "phaser_center_hz": float(l.get("phaser_center_hz", 800.0)),
            "phaser_feedback":  float(l.get("phaser_feedback", 0.0)),
            "phaser_stages":    int(l.get("phaser_stages", 4)),
            "harmonics": int(l.get("harmonics", 4)),
            "harmonic_decay": float(l.get("harmonic_decay", 0.7)),
            "noise_amount": float(l.get("noise_amount", 0.0)),
            "noise_color": l.get("noise_color", "pink"),
            "elevation": float(l.get("elevation", 0.0)),
            "elevation_motion": l.get("elevation_motion", "static"),
            "elevation_speed": float(l.get("elevation_speed", 0.1)),
            "elevation_range": float(l.get("elevation_range", 60.0)),
            "chorus_rate": float(l.get("chorus_rate", 0.5)),
            "chorus_depth": float(l.get("chorus_depth", 0.005)),
            "chorus_mix": float(l.get("chorus_mix", 0.0)),
            "chorus_voices": int(l.get("chorus_voices", 2)),
            "filter_type": l.get("filter_type", "off"),
            "filter_cutoff": float(l.get("filter_cutoff", 2000)),
            "filter_resonance": float(l.get("filter_resonance", 1.0)),
            "filter_lfo_rate": float(l.get("filter_lfo_rate", 0.1)),
            "filter_lfo_depth": float(l.get("filter_lfo_depth", 0.0)),
            "filter_lfo_shape": l.get("filter_lfo_shape", "sine"),
            "filter_vowel": l.get("filter_vowel", "a"),
            "waveform": l.get("waveform", "saw"),
            "detune_cents": float(l.get("detune_cents", 8.0)),
            "sub_mix": float(l.get("sub_mix", 0.3)),
            "distortion_drive": float(l.get("distortion_drive", 0.0)),
            "distortion_type": l.get("distortion_type", "soft"),
            "position_mode": l.get("position_mode", "linear"),
            "position_chaos": float(l.get("position_chaos", 0.3)),
            "automation": l.get("automation") or {},
        })
    binaural = params.get("binaural", {})
    reverb = params.get("reverb", {})
    earth = params.get("earth", {})
    air = params.get("air", {})
    shimmer_ui = params.get("shimmer", {})
    flanger_ui = params.get("flanger", {})
    master_ui = params.get("master", {})

    preset = {
        "meta": {
            "name": params.get("name", "Untitled"),
        },
        "seed": None,
        "duration": float(params.get("duration", 60)),
        "spatial_depth": float(params.get("spatial_depth", 1.0)),
        "spatial_wet": float(params.get("spatial_wet", 0.7)),
        "saturation": float(params.get("saturation", 0.3)),
        "master": {
            "eq": {
                "low_cut_hz": float(master_ui.get("eq_low_cut_hz", 20.0)),
                "bass_db":    float(master_ui.get("eq_bass_db", 0.0)),
                "bass_hz":    float(master_ui.get("eq_bass_hz", 100.0)),
                "lo_mid_db":  float(master_ui.get("eq_lo_mid_db", 0.0)),
                "lo_mid_hz":  float(master_ui.get("eq_lo_mid_hz", 250.0)),
                "lo_mid_q":   float(master_ui.get("eq_lo_mid_q", 1.0)),
                "hi_mid_db":  float(master_ui.get("eq_hi_mid_db", 0.0)),
                "hi_mid_hz":  float(master_ui.get("eq_hi_mid_hz", 2500.0)),
                "hi_mid_q":   float(master_ui.get("eq_hi_mid_q", 1.0)),
                "air_db":     float(master_ui.get("eq_air_db", 0.0)),
                "air_hz":     float(master_ui.get("eq_air_hz", 10000.0)),
            },
            "comp": {
                "threshold_db": float(master_ui.get("comp_threshold_db", -18.0)),
                "ratio":        float(master_ui.get("comp_ratio", 2.5)),
                "attack_ms":    float(master_ui.get("comp_attack_ms", 50.0)),
                "release_ms":   float(master_ui.get("comp_release_ms", 200.0)),
                "knee_db":      float(master_ui.get("comp_knee_db", 3.0)),
                "makeup_db":    float(master_ui.get("comp_makeup_db", 4.0)),
            },
            "output_gain_db": float(master_ui.get("output_gain_db", 0.0)),
        },
        "swarm_density": 0.5,
        "layers": layers,
        "tuning_mode":      params.get("tuning_mode", "free"),
        "tonic_hz":         float(params.get("tonic_hz", 432.0)),
        "tuning_system_ji": params.get("tuning_system_ji", "5limit_ji"),
        "pure_mode":        bool(params.get("pure_mode", False)),
        "binaural": binaural if binaural.get("enabled") else None,
        "reverb": reverb if reverb.get("enabled") else None,
        "earth": earth if earth.get("enabled") else None,
        "air": air if air.get("enabled") else None,
        "shimmer": {
            "wet":             float(shimmer_ui.get("wet", 0.0)),
            "pitch_semitones": float(shimmer_ui.get("pitch_semitones", 12.0)),
            "feedback":        float(shimmer_ui.get("feedback", 0.5)),
        } if (float(shimmer_ui.get("wet", 0.0)) > 0 or
              ((params.get("automation") or {}).get("shimmer_wet") or {}).get("enabled")) else None,
        "flanger": {
            "wet":      float(flanger_ui.get("wet", 0.0)),
            "rate":     float(flanger_ui.get("rate", 0.25)),
            "depth":    float(flanger_ui.get("depth", 0.5)),
            "feedback": float(flanger_ui.get("feedback", 0.4)),
        } if float(flanger_ui.get("wet", 0.0)) > 0 else None,
        "automation": params.get("automation") or {},
    }
    return preset


def browser_coefficients(preset, samples_dir, pitch_cache):
    """Supply coefficients and configuration only. No audio or oscillator state."""
    from scipy.signal import butter
    from .master_processing import _build_filter_chain
    from .vowel_formants import VOWEL_FORMANTS

    # The worklet supplies the moving shelf instead of stacking it on a static one.
    master = preset["master"]
    if preset["automation"].get("master_air_db", {}).get("enabled"):
        master = {**master, "eq": {**master["eq"], "air_db": 0}}
    rate = 22050
    bands = {"sub": 140, "mid": [140, 1500], "high": [1500, 7000]}
    layers = []
    for cfg in preset["layers"]:
        state = {}
        if cfg["type"] == "fm":
            band = cfg["band"]
            state["bandFilter"] = butter(4, bands[band], "low" if band == "sub" else "band",
                                         fs=rate, output="sos").tolist()
        elif cfg["type"] == "granular":
            if not (samples_dir / cfg["source"]).is_file():
                cfg["source"] = "singing_bowl.ogg"  # same missing-source fallback as Python
            pitch = cfg.get("sample_root_hz") or pitch_cache.get(cfg["source"])
            state["pitchRatio"] = (cfg["root"] / pitch if pitch else 1) * 2 ** (cfg["pitch_semitones"] / 12)
        elif cfg["type"] not in {"subtractive", "wavetable"}:
            return None
        if cfg["filter_type"] == "formant":
            state["formants"] = [
                butter(2, [min(f - w / 2, f + w / 2 - rate * .005), f + w / 2],
                       "band", fs=rate, output="sos").tolist()
                for f, w in VOWEL_FORMANTS[cfg["filter_vowel"]]
            ]
        layers.append(state)
    return {"preset": preset, "initial": {
        "sampleRate": rate, "layers": layers,
        "dcBlock": butter(4, 18, "high", fs=rate, output="sos").tolist(),
        "masterEq": [row.tolist() for section in _build_filter_chain(master, rate)
                     for row in section],
    }}


_GLOBAL_CURVES = {
    "reverb_mix": (0, 1), "reverb_decay_trim": (0, 1), "shimmer_wet": (0, 1),
    "binaural_beat_hz": (0.5, 40), "master_air_db": (-12, 12),
    "master_output_db": (-60, 12), "saturation": (0, 1),
}
_LAYER_CURVES = {
    "filter_cutoff": (20, 20000), "fm_index": (0, 20), "distortion_drive": (0, 5),
    "volume_db": (-60, 6), "width": (0, 2), "chorus_rate": (0, 20),
    "lfo_rate": (0, 5), "detune_cents": (0, 100), "granular_position": (0, 1),
}


def _valid_browser_curves(curves, ranges):
    """Bound work per control and accept partial timelines used by Quick Set."""
    def inside(value, low, high):
        return type(value) in (float, int) and low <= value <= high

    if not isinstance(curves, dict):
        return False
    for key, curve in curves.items():
        if not isinstance(curve, dict) or type(curve.get("enabled", False)) is not bool:
            return False
        if not curve.get("enabled"):
            continue
        if key not in ranges:
            return False
        low, high = ranges[key]
        mode = curve.get("mode", "breakpoints")
        if mode == "random_walk":
            if not (inside(curve.get("center"), low, high)
                    and inside(curve.get("depth"), 0, high - low)
                    and curve.get("speed", "med") in ("slow", "med", "fast")):
                return False
            continue
        if mode != "breakpoints":
            return False
        points = curve.get("breakpoints", [
            {"t": 0, "value": curve.get("start")},
            {"t": 1, "value": curve.get("end"), "shape": curve.get("shape", "linear")},
        ])
        if not isinstance(points, list) or not 2 <= len(points) <= 1024:
            return False
        previous = -1
        for point in points:
            if not (isinstance(point, dict) and inside(point.get("t"), 0, 1)
                    and point["t"] > previous and inside(point.get("value"), low, high)
                    and point.get("shape", "linear") in ("linear", "scurve", "exp")):
                return False
            previous = point["t"]
    return True


def _browser_validation(params, preset, samples_dir):
    """Return a fixed field and rule pair. Never echo untrusted keys or values."""
    for name in ("shimmer", "flanger"):
        if not 0 <= float(params.get(name, {}).get("wet", 0)) <= 1:
            return name + "_wet", "range"
    shimmer = preset["shimmer"]
    if shimmer:
        if not -48 <= shimmer["pitch_semitones"] <= 48:
            return "shimmer_pitch", "range"
        if not 0 <= shimmer["feedback"] <= 0.95:
            return "shimmer_feedback", "range"
    flanger = preset["flanger"]
    if flanger:
        if not 0 <= flanger["rate"] <= 20:
            return "flanger_rate", "range"
        if not 0 <= flanger["depth"] <= 1:
            return "flanger_depth", "range"
        if not abs(flanger["feedback"]) < 1:
            return "flanger_feedback", "range"
    if not 0 < preset["duration"] <= 86400:
        return "duration", "range"
    if not 0 <= preset["saturation"] <= 1:
        return "saturation", "range"
    comp = preset["master"]["comp"]
    if not 1 <= comp["ratio"] <= 20:
        return "comp_ratio", "range"
    if not 0 < comp["attack_ms"] <= 500:
        return "comp_attack_ms", "range"
    if not 0 < comp["release_ms"] <= 2000:
        return "comp_release_ms", "range"
    if not -60 <= preset["master"]["output_gain_db"] <= 12:
        return "output_gain_db", "range"
    reverb = preset["reverb"]
    if reverb:
        if reverb.get("space") not in {"hall", "plate", "cathedral", "infinite", "cave"}:
            return "reverb_space", "choice"
        if not 0 <= reverb["mix"] <= 1:
            return "reverb_mix", "range"
        if not 0 < reverb["decay_trim"] <= 1:
            return "reverb_decay_trim", "range"
    for obj, ranges in [(preset, _GLOBAL_CURVES)] + [(item, _LAYER_CURVES) for item in preset["layers"]]:
        curves = obj["automation"]
        if not isinstance(curves, dict):
            return "automation", "curve"
        for key, curve in curves.items():
            if not _valid_browser_curves({key: curve}, ranges):
                return key if key in ranges else "automation", "curve"
    for layer in preset["layers"]:
        kind = layer["type"]
        limits = {
            "phaser_wet": (0, 1), "distortion_drive": (0, 5),
            "voices": (1, 12 if kind == "wavetable" else 64), "harmonics": (1, 16),
            "root": (1, 20000), "chorus_depth": (0, 0.1), "chorus_voices": (1, 12),
            "filter_cutoff": (20, 20000), "volume_db": (-60, 6), "filter_lfo_depth": (0, 1),
            "filter_lfo_rate": (0, 5), "pan": (-1, 1), "width": (0, 2),
        }
        choices = {
            "distortion_type": ("soft", "hard"), "waveform": ("saw", "triangle", "square"),
            "filter_type": ("off", "lp", "lowpass", "hp", "bp", "comb", "formant"),
            "filter_lfo_shape": ("sine", "triangle", "square", "random"),
        }
        if layer["filter_type"] == "formant":
            choices["filter_vowel"] = ("a", "e", "i", "o", "u")
        if layer["phaser_wet"]:
            limits.update(phaser_stages=(2, 12), phaser_rate=(0, 20), phaser_depth=(0, 1),
                          phaser_center_hz=(20, 20000), phaser_feedback=(-0.95, 0.95))
        if not abs(layer["flanger_feedback"]) < 1:
            return "flanger_feedback", "range"
        for key in ("ratios", "fm_ratios"):
            ratios = layer[key]
            if not isinstance(ratios, list) or not 1 <= len(ratios) <= 64 or not all(
                    type(r) in (int, float) and 0 < r <= 128 for r in ratios):
                return key, "range"
        if kind == "granular":
            limits.update(density=(0.1, 200), grain_size=(1, 2000), pitch_spread=(0, 24),
                          pitch_semitones=(-48, 48))
            choices.update(position_mode=("linear", "random"), pitch_mode=("resample", "stretch", "energetic"),
                           envelope=("hann", "triangle", "trapezoid"))
        elif kind == "wavetable":
            choices.update(wavetable_frame_size=(256, 512, 1024, 2048, 4096),
                           wavetable_scan_mode=("static", "pingpong", "sine", "forward", "reverse", "smooth_random"))
            if not 0 <= layer["wavetable_scan_start"] <= layer["wavetable_scan_end"] <= 1:
                return "wavetable_scan_start", "scan_bounds"
        elif kind == "fm":
            choices["band"] = ("sub", "mid", "high")
        elif kind != "subtractive":
            return "type", "choice"
        for key, (low, high) in limits.items():
            if not low <= layer[key] <= high:
                return key, "range"
        for key, values in choices.items():
            if layer[key] not in values:
                return key, "choice"
        if kind in {"granular", "wavetable"}:
            key = "source" if kind == "granular" else "wavetable_source"
            source = layer[key]
            if not re.fullmatch(r"[\w-]+(?:/[\w.-]+)*\.(ogg|wav|flac|mp3)", source) or ".." in source:
                return key, "asset"
            asset = (samples_dir / source).resolve()
            if not asset.is_relative_to(samples_dir.resolve()) or (kind == "wavetable" and not asset.is_file()):
                return key, "asset"


def browser_config_response(params, samples_dir, pitch_cache):
    """Shared response contract for Pages and FastAPI."""
    try:
        if not isinstance(params.get("layers"), list) or not 1 <= len(params["layers"]) <= 12:
            return {"ok": False, "validation": {"field": "layers", "rule": "count"}}
        preset = _ui_params_to_preset(params)
        issue = _browser_validation(params, preset, samples_dir)
    except (AttributeError, ArithmeticError, KeyError, TypeError, ValueError):
        issue = ("preset", "malformed")
    if issue:
        return {"ok": False, "validation": {"field": issue[0], "rule": issue[1]}}
    config = browser_coefficients(preset, samples_dir, pitch_cache)
    if config:
        config["initial"]["curveLimits"] = {**_GLOBAL_CURVES, **_LAYER_CURVES}
    return {"ok": config is not None, "browser_live": config}


def browser_custom_config(params, samples_dir, pitch_cache):
    return browser_config_response(params, samples_dir, pitch_cache).get("browser_live")


def generate_from_request(body):
    mood = body.get("mood")
    seed = body.get("seed")
    allowed_types = body.get("allowed_types") if isinstance(body.get("allowed_types"), list) else None
    harmonic_mode = bool(body.get("harmonic_mode", False))
    harmonic_key = str(body.get("harmonic_key", "C"))
    harmonic_scale = str(body.get("harmonic_scale", "major"))
    intent = body.get("intent") if isinstance(body.get("intent"), dict) else None
    strategy = str(body.get("strategy") or "scratch")
    locks = {str(value) for value in (body.get("locks") or [])}
    base_params = body.get("base_params") if isinstance(body.get("base_params"), dict) else None
    import copy
    if mood == 'massive':
        from .massive_generator import generate_massive_candidates, ROLES, DESCRIPTIONS
        presets = generate_massive_candidates(seed, allowed_types, harmonic_mode,
                                              harmonic_key, harmonic_scale)
        candidates = []
        for role, description, raw in zip(ROLES, DESCRIPTIONS, presets):
            preset = load_preset_from_yaml_string(yaml.safe_dump(raw))
            params = _preset_to_ui_params(preset)
            candidates.append({'params': params, 'role': role,
                               'description': description, 'seed': raw['seed']})
        return {'ok': True, 'params': candidates[0]['params'], 'candidates': candidates}
    effective_intent = dict(intent or {})
    if strategy == "contrast":
        effective_intent = {key: 1.0 - float(value) for key, value in effective_intent.items()}

    if strategy == "variation" and base_params:
        preset_data = mutate_preset(_ui_params_to_preset(base_params), amount=0.24, seed=seed)
    else:
        preset_data = generate_preset(mood=mood, seed=seed, allowed_types=allowed_types,
                                      harmonic_mode=harmonic_mode,
                                      harmonic_key=harmonic_key,
                                      harmonic_scale=harmonic_scale,
                                      intent=effective_intent)
    preset = load_preset_from_yaml_string(yaml.safe_dump(preset_data))
    params = _preset_to_ui_params(preset)

    if base_params:
        effective_locks = set(locks)
        if strategy == "related":
            effective_locks.update({"harmony", "tuning"})

        base_layers = base_params.get("layers") or []
        generated_layers = params.get("layers") or []
        if "layers" in effective_locks and base_layers and generated_layers:
            structured_layers = []
            for index, base_layer in enumerate(base_layers):
                layer = copy.deepcopy(generated_layers[index % len(generated_layers)])
                layer["type"] = base_layer.get("type", layer.get("type", "fm"))
                layer["name"] = base_layer.get("name", layer.get("name"))
                if layer["type"] == "granular":
                    layer["source"] = base_layer.get("source", layer.get("source", "singing_bowl.ogg"))
                structured_layers.append(layer)
            params["layers"] = structured_layers
            generated_layers = structured_layers

        if "harmony" in effective_locks and base_layers and generated_layers:
            for index, layer in enumerate(generated_layers):
                base_layer = base_layers[index % len(base_layers)]
                for key in ("root", "ratios", "fm_ratios"):
                    if key in base_layer:
                        layer[key] = copy.deepcopy(base_layer[key])

        if "tuning" in effective_locks:
            for key in ("tuning_system", "tuning_mode", "tonic_hz", "tuning_system_ji", "pure_mode", "tuning_ref_a4"):
                if key in base_params:
                    params[key] = copy.deepcopy(base_params[key])

        if "space" in effective_locks:
            for key in ("spatial_depth", "spatial_wet", "reverb"):
                if key in base_params:
                    params[key] = copy.deepcopy(base_params[key])
            for index, layer in enumerate(generated_layers):
                if not base_layers:
                    break
                base_layer = base_layers[index % len(base_layers)]
                for key in ("pan", "width", "quadrant", "spatial_motion", "elevation", "elevation_motion", "elevation_speed", "elevation_range"):
                    if key in base_layer:
                        layer[key] = copy.deepcopy(base_layer[key])

        if "duration" in effective_locks and "duration" in base_params:
            params["duration"] = base_params["duration"]
    return {"ok": True, "params": params}
