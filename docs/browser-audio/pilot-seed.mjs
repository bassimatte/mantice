/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { createMt19937, createNumpyPcg64 } from "./seeded-random.mjs";

const TAU = 2 * Math.PI;
const f32 = Math.fround;

// The Mantice UI seed range fits in one unsigned MT19937 seed word.
export function initializePilotVoices(layers, seed) {
  const { uniform, word } = createMt19937(seed, true);
  function choice(values) {
    const shift = Math.clz32(values.length);
    let index;
    do index = word() >>> shift; while (index >= values.length);
    return values[index];
  }

  return layers.map(cfg => {
    const count = cfg.voices;
    const generate = fn => Array.from({ length: count }, fn);
    if (cfg.type === "granular" || cfg.type === "wavetable") return null;
    if (cfg.type === "subtractive") {
      const frequency1 = generate(() => f32(cfg.root * choice(cfg.ratios) * 2 ** (cfg.detune_cents / 1200)));
      const frequency2 = generate(() => f32(cfg.root * choice(cfg.ratios) * 2 ** (-cfg.detune_cents / 1200)));
      const amplitudes = generate(() => f32(cfg.amp_min + uniform() * (cfg.amp_max - cfg.amp_min)));
      const phase1 = generate(() => f32(uniform() * TAU));
      const phase2 = generate(() => f32(uniform() * TAU));
      const subPhase = uniform() * TAU;
      const driftPhases = generate(() => f32(uniform() * TAU));
      const driftRates = generate(() => f32(0.001 + uniform() * 0.004));
      return generate((_, i) => ({
        frequency1: frequency1[i], frequency2: frequency2[i],
        phase1: phase1[i], phase2: phase2[i], subPhase, amplitude: amplitudes[i],
        driftPhase: driftPhases[i], driftRate: driftRates[i],
      }));
    }
    const ratios = generate(() => choice(cfg.ratios));
    const fmRatios = generate(() => choice(cfg.fm_ratios));
    const amplitudes = generate(() => f32(cfg.amp_min + uniform() * (cfg.amp_max - cfg.amp_min)));
    const driftRates = generate(() => f32(0.001 + uniform() * 0.005));
    const groups = new Map();
    for (const ratio of ratios) {
      if (!groups.has(ratio)) groups.set(ratio, { count: 0, index: 0, start: 0 });
      groups.get(ratio).count++;
    }
    for (const group of groups.values()) group.start = uniform() * TAU;
    const driftPhases = generate(() => f32(uniform() * TAU));
    const center = f32(Math.PI / 4);
    const spread = f32(Math.max(0, Math.min(Math.PI / 4, cfg.spread * Math.PI / 8)));
    const start = f32(center - spread);
    const end = f32(center + spread);
    return ratios.map((ratio, i) => {
      const group = groups.get(ratio);
      const phaseOffset = group.index++ * (Math.PI / 2) / Math.max(1, group.count - 1);
      const carrierFrequency = f32(cfg.root * ratio);
      const position = count === 1 ? 0 : f32(2 * i / (count - 1) - 1);
      return {
        carrierFrequency,
        modulatorFrequency: f32(carrierFrequency * f32(fmRatios[i])),
        amplitude: amplitudes[i],
        driftRate: driftRates[i],
        carrierPhase: f32(f32(group.start + phaseOffset) % f32(TAU)),
        driftPhase: driftPhases[i],
        panAngle: count === 1 ? center : f32(start + (end - start) * i / (count - 1)),
        blendWeight: Math.max(0, f32(1 - f32(f32(1 - cfg.blend) * Math.abs(position)))),
      };
    });
  });
}

export function initializeWavetablePhases(cfg, layer, seed, index) {
  const scanSeed = (seed + Math.imul(index, 0x9E3779B9)) >>> 0;
  const uniform = createNumpyPcg64((scanSeed ^ 0x51F15EED) >>> 0);
  const commonPhase = f32(uniform());
  const count = layer.voices.length;
  const voices = layer.voices.map((voice, i) => {
    let phase = commonPhase;
    if (count > 1 && cfg.wavetable_detune_cents > 1e-6) {
      if (cfg.wavetable_unison_mode === "smooth") phase = f32(uniform());
      else if (cfg.wavetable_unison_mode !== "hard") phase = f32(commonPhase + f32(i / count)) % 1;
    }
    return { ...voice, phase };
  });
  return { ...layer, scanSeed, voices };
}
