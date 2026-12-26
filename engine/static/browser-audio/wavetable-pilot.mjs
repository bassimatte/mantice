/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { assetUrl } from "./asset-url.mjs";
import { cachedSample } from "./sample-cache.mjs";
const TAU = 2 * Math.PI;

export function fft(real, imag, inverse = false) {
  const size = real.length;
  for (let i = 1, reversed = 0; i < size; i++) {
    let bit = size >> 1;
    while (reversed & bit) {
      reversed ^= bit;
      bit >>= 1;
    }
    reversed ^= bit;
    if (i < reversed) {
      [real[i], real[reversed]] = [real[reversed], real[i]];
      [imag[i], imag[reversed]] = [imag[reversed], imag[i]];
    }
  }
  for (let width = 2; width <= size; width *= 2) {
    const half = width / 2;
    for (let k = 0; k < half; k++) {
      const angle = (inverse ? TAU : -TAU) * k / width;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      for (let i = k; i < size; i += width) {
        const j = i + half;
        const r = real[j] * cos - imag[j] * sin;
        const m = real[j] * sin + imag[j] * cos;
        real[j] = real[i] - r;
        imag[j] = imag[i] - m;
        real[i] += r;
        imag[i] += m;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < size; i++) real[i] /= size;
  }
}

function prepareTables(samples, size, harmonics) {
  const frameCount = Math.min(256, Math.floor(samples.length / size));
  if (frameCount === 0 || (size & (size - 1)) !== 0) {
    throw new Error("Pilot wavetables require complete power-of-two frames");
  }
  const normalized = new Float32Array(samples.subarray(0, frameCount * size));
  let peak = 0;
  for (let start = 0; start < normalized.length; start += size) {
    let total = 0;
    for (let i = start; i < start + size; i++) total += normalized[i];
    const mean = Math.fround(total / size);
    for (let i = start; i < start + size; i++) {
      normalized[i] -= mean;
      peak = Math.max(peak, Math.abs(normalized[i]));
    }
  }
  if (peak > 1e-8) {
    for (let i = 0; i < normalized.length; i++) normalized[i] /= peak;
  }

  const tables = new Map(harmonics.map(limit => [limit, new Float32Array(normalized.length)]));
  const spectrumR = new Float64Array(size);
  const spectrumI = new Float64Array(size);
  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  for (let start = 0; start < normalized.length; start += size) {
    spectrumR.set(normalized.subarray(start, start + size));
    spectrumI.fill(0);
    fft(spectrumR, spectrumI);
    for (const [limit, table] of tables) {
      real.set(spectrumR);
      imag.set(spectrumI);
      real.fill(0, limit + 1, size - limit);
      imag.fill(0, limit + 1, size - limit);
      fft(real, imag, true);
      table.set(real, start);
    }
  }
  return { tables, frameCount };
}

function randomUnit(seed, index) {
  let value = (seed + Math.imul(index, 0x9E3779B9)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7FEB352D);
  value = Math.imul(value ^ (value >>> 15), 0x846CA68B);
  return ((value ^ (value >>> 16)) >>> 0) / 0xFFFFFFFF;
}

export function smoothRandom(phase, seed) {
  const index = Math.floor(phase);
  const ease = 0.5 - 0.5 * Math.cos(Math.PI * (phase - index));
  const start = randomUnit(seed, index);
  return Math.fround(start + (randomUnit(seed, index + 1) - start) * ease);
}

export function prepareWavetableLayer(cfg, initial, samples, rate) {
  const size = cfg.wavetable_frame_size;
  const guard = Math.max(100, 2 * cfg.wavetable_scan_rate, 2 * cfg.wavetable_tremor_rate);
  const voices = initial.voices.map(voice => ({
    ...voice,
    harmonics: Math.min(voice.harmonics, Math.max(1, Math.floor(
      Math.max(voice.frequency, 0.5 * rate - guard) * 0.9 / voice.frequency,
    ))),
  }));
  const prepared = prepareTables(samples, size, [...new Set(voices.map(voice => voice.harmonics))]);
  return { ...initial, ...prepared, voices };
}

export async function decodePilotWavetables(snapshot, baseUrl) {
  const decoder = new OfflineAudioContext(1, 1, 44100);
  const layers = snapshot.synthesis_constructor.preset.layers.filter(layer => layer.type === "wavetable");
  return Promise.all(layers.map(async layer => {
    if (globalThis.MANTICE_STATIC_BASE && layer.wavetable_source.startsWith("wavetables/local/")) {
      const {readLocalTable} = await import("./pages-local-wavetable.mjs");
      const table = await readLocalTable(layer.wavetable_source);
      if (!table) throw new Error("Import the original wavetable in this browser.");
      return table.samples;
    }
    const url = assetUrl("/samples/" + layer.wavetable_source, baseUrl);
    return cachedSample("table:" + url.href, async () => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load ${url.pathname} (HTTP ${response.status})`);
      const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
      if (buffer.numberOfChannels !== 1) throw new Error("Expected a mono pilot wavetable");
      return buffer.getChannelData(0);
    });
  }));
}

export function createWavetableOscillator(cfg, initial, rate) {
  const size = cfg.wavetable_frame_size;
  const { tables, frameCount } = initial;
  const voices = initial.voices.map(voice => ({
    ...voice,
    table: tables.get(voice.harmonics),
    step: Math.fround(voice.frequency / rate),
  }));
  const maxFrame = frameCount - 1;
  const scanSeed = initial.scanSeed;
  const tremorSeed = scanSeed ^ 0xA5A5A5A5;
  const gain = Math.fround(10 ** (cfg.volume_db / 20));
  const low = cfg.wavetable_scan_start * maxFrame;
  const high = cfg.wavetable_scan_end * maxFrame;
  const f32 = Math.fround;
  let frame = 0;

  return (pair) => {
    const time = frame / rate;
    const phase = cfg.wavetable_position + cfg.wavetable_scan_rate * time;
    const wrapped = phase - Math.floor(phase);
    let curve = wrapped;
    if (cfg.wavetable_scan_mode === "smooth_random") curve = smoothRandom(phase, scanSeed);
    else if (initial.catalog && cfg.wavetable_scan_mode === "pingpong") curve = 1 - Math.abs(2 * wrapped - 1);
    else if (cfg.wavetable_scan_mode === "reverse") curve = 1 - wrapped;
    else if (cfg.wavetable_scan_mode === "sine") curve = 0.5 - 0.5 * Math.cos(TAU * wrapped);
    const tremor = (2 * smoothRandom(time * cfg.wavetable_tremor_rate, tremorSeed) - 1)
      * cfg.wavetable_tremor_amount;
    const center = cfg.wavetable_scan_mode === "static"
      ? cfg.wavetable_position * maxFrame : low + (high - low) * curve;
    const position = f32(Math.max(low, Math.min(high, center + tremor)));
    const first = Math.floor(position);
    const next = Math.min(first + 1, maxFrame);
    const frameMix = position - first;
    const offset = frame % 4096;
    let left = 0;
    let right = 0;

    for (const voice of voices) {
      const voicePhase = f32(voice.phase + f32(offset * voice.step)) % 1;
      const sample = voicePhase * size;
      const index = Math.floor(sample);
      const following = (index + 1) % size;
      const blend = sample - index;
      const { table } = voice;
      const a = table[first * size + index] * (1 - blend) + table[first * size + following] * blend;
      const b = table[next * size + index] * (1 - blend) + table[next * size + following] * blend;
      const value = a * (1 - frameMix) + b * frameMix;
      left = f32(left + value * voice.left);
      right = f32(right + value * voice.right);
      if (offset === 4095) voice.phase = f32((f32(voicePhase + voice.step)) % 1);
    }
    pair[0] = f32(left * gain);
    pair[1] = f32(right * gain);
    frame++;
  };
}
