/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { audioFailure } from "./audio-decode.mjs";
import { initializePilotVoices, initializeWavetablePhases } from "./pilot-seed.mjs";
import { createGrainRandom, decodeGrainSamples } from "./granular-pilot.mjs";
import { decodePilotWavetables } from "./wavetable-pilot.mjs";
import { prepareGrainState, prepareTremorState } from "./simple-drone.mjs";

export function automation(curves, seed, limits) {
  const values = {};
  const random = createGrainRandom(seed);
  for (const [key, curve] of Object.entries(curves || {})) {
    if (!curve.enabled) continue;
    const table = new Float32Array(1024);
    if (curve.mode === "random_walk") {
      const cycles = { slow: 0.25, med: 0.85, fast: 2.5 }[curve.speed] ?? 0.85;
      for (let k = 1; k <= 6; k++) {
        const frequency = cycles * k * (0.75 + 0.5 * random.uniform());
        const phase = random.uniform();
        for (let i = 0; i < table.length; i++) {
          table[i] += Math.sin(2 * Math.PI * (frequency * i / (table.length - 1) + phase)) / k;
        }
      }
      const peak = Math.max(1e-8, ...table.map(Math.abs));
      const [min, max] = limits?.[key] ?? [-Infinity, Infinity];
      for (let i = 0; i < table.length; i++) {
        table[i] = Math.max(min, Math.min(max, curve.center + curve.depth * table[i] / peak));
      }
    } else {
      const points = curve.breakpoints ?? [
        {t: 0, value: curve.start}, {t: 1, value: curve.end, shape: curve.shape},
      ];
      let j = 1;
      for (let i = 0; i < table.length; i++) {
        const t = i / (table.length - 1);
        while (j < points.length - 1 && t > points[j].t) j++;
        const a = points[j - 1], b = points[j];
        const x = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
        const blend = b.shape === "scurve" ? x * x * (3 - 2 * x)
          : b.shape === "exp" ? Math.expm1(4 * x) / Math.expm1(4) : x;
        table[i] = a.value + (b.value - a.value) * blend;
      }
    }
    values[key === "lfo_rate" ? "filter_lfo_rate" : key] = table;
  }
  return values;
}

function unison(cfg, seed, index) {
  const count = Math.max(1, Math.min(12, cfg.voices));
  const positions = Array.from({ length: count }, (_, i) => count === 1 ? 0 : 2 * i / (count - 1) - 1);
  const weights = positions.map(x => 1 - (1 - cfg.wavetable_unison_blend) * Math.abs(x));
  const scale = (cfg.amp_min + cfg.amp_max) / 2 * Math.sqrt(3) / Math.max(1e-8, Math.hypot(...weights));
  const voices = positions.map((x, i) => {
    const angle = (1 + x * cfg.wavetable_unison_spread) * Math.PI / 4;
    return {
      frequency: cfg.root * 2 ** (x * cfg.wavetable_detune_cents / 1200),
      left: weights[i] * scale * Math.cos(angle), right: weights[i] * scale * Math.sin(angle),
      harmonics: cfg.wavetable_frame_size / 2 - 1,
    };
  });
  return initializeWavetablePhases(cfg, { voices }, seed, index);
}

export async function prepareCatalog(config, seed, rate, cache = {}) {
  const { preset, initial } = config;
  const snapshot = { synthesis_constructor: { preset, seed } };
  const voices = initializePilotVoices(preset.layers, seed);
  const layers = preset.layers.map((cfg, i) => ({
    ...initial.layers[i],
    curves: automation(cfg.automation, seed + i, initial.curveLimits),
    ...(cfg.type === "wavetable" ? unison(cfg, seed, i) : { voices: voices[i] }),
  }));
  let state = { ...initial, layers, seed, catalog: true, curves: automation(preset.automation, seed, initial.curveLimits) };
  if (preset.layers.some(l => l.type === "wavetable")) {
    const tables = await (cache.tables ??= decodePilotWavetables(snapshot, import.meta.url)
      .catch(error => { delete cache.tables; throw audioFailure(error, "wavetable_load"); }));
    state = prepareTremorState(snapshot, state, tables, rate);
  }
  if (preset.layers.some(l => l.type === "granular")) {
    const samples = await (cache.samples ??= decodeGrainSamples(snapshot, import.meta.url)
      .catch(error => { delete cache.samples; throw audioFailure(error, "sample_load"); }));
    state = prepareGrainState(snapshot, state, samples);
  }
  return { snapshot, initial, state, reverb: preset.reverb };
}
