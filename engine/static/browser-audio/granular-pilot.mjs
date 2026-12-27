/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { createBoundedGrainScan } from "./dsp-trials.mjs";
import { curveAt } from "./effects.mjs";
import { assetUrl } from "./asset-url.mjs";
import { cachedSample } from "./sample-cache.mjs";
import { decodeSample } from "./audio-decode.mjs";
import { createMt19937 } from "./seeded-random.mjs";

const TAU = 2 * Math.PI;
const EXPORT_BLOCK = 4096;

// NumPy RandomState uses MT19937 with a cached polar Box-Muller draw.
export function createGrainRandom(seed) {
  const { uniform } = createMt19937(seed);
  let spare;

  return {
    uniform,
    normal() {
      if (spare !== undefined) {
        const result = spare;
        spare = undefined;
        return result;
      }
      let x, y, radius;
      do {
        x = 2 * uniform() - 1;
        y = 2 * uniform() - 1;
        radius = x * x + y * y;
      } while (radius >= 1 || radius === 0);
      const scale = Math.sqrt(-2 * Math.log(radius) / radius);
      spare = scale * x;
      return scale * y;
    },
  };
}

function besselI0(x) {
  let total = 1;
  let term = 1;
  for (let k = 1; k <= 18; k++) {
    term *= (x / (2 * k)) ** 2;
    total += term;
  }
  return total;
}

function sourceKernel(up, down) {
  const half = 10 * Math.max(up, down);
  const cutoff = 1 / Math.max(up, down);
  const windowScale = besselI0(5);
  const taps = new Float64Array(2 * half + 1);
  let total = 0;
  for (let i = -half; i <= half; i++) {
    const x = Math.PI * cutoff * i;
    const window = besselI0(5 * Math.sqrt(1 - (i / half) ** 2)) / windowScale;
    const weight = cutoff * (x === 0 ? 1 : Math.sin(x) / x) * window;
    taps[i + half] = weight;
    total += weight;
  }
  return taps.map(weight => up * Math.fround(weight / total));
}

export async function decodeGrainSamples(snapshot, baseUrl) {
  const decoder = new OfflineAudioContext(2, 1, 48000);
  const layers = snapshot.synthesis_constructor.preset.layers.filter(layer => layer.type === "granular");
  const up = 147;
  const down = 320;
  const taps = sourceKernel(up, down);
  const center = (taps.length - 1) / 2;

  return Promise.all(layers.map(async layer => {
    const url = assetUrl("/samples/" + layer.source, baseUrl);
    return cachedSample("grain:" + url.href, async () => {
      let bytes;
      if (globalThis.MANTICE_STATIC_BASE && layer.source.startsWith("freesound_cache/browser-")) {
        const {readFreesoundSample} = await import("./pages-freesound.mjs");
        const sample = await readFreesoundSample(layer.source);
        if (!sample) throw new Error("Load the original Freesound sample in this browser.");
        bytes = await sample.arrayBuffer();
      } else {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not load ${url.pathname} (HTTP ${response.status})`);
        bytes = await response.arrayBuffer();
      }
      const audio = await decodeSample(decoder, bytes, layer.source);
      const left = audio.getChannelData(0);
      const right = audio.numberOfChannels === 1 ? left : audio.getChannelData(1);
      const mono = left.map((sample, index) => (sample + right[index]) / 2);
      const output = new Float32Array(Math.ceil(mono.length * up / down));
      for (let frame = 0; frame < output.length; frame++) {
        const position = frame * down + center;
        let sample = 0;
        for (let tap = position % up; tap < taps.length; tap += up) {
          const source = (position - tap) / up;
          if (source >= 0 && source < mono.length) sample += taps[tap] * mono[source];
        }
        output[frame] = sample;
      }
      return output;
    });
  }));
}

function grainPosition(cfg, progress) {
  const curve = cfg.automation.granular_position;
  if (!curve?.enabled) return cfg.position;
  const [start, end] = curve.breakpoints;
  const t = Math.max(0, Math.min(1, (progress - start.t) / (end.t - start.t)));
  const shaped = end.shape === "scurve" ? t * t * (3 - 2 * t)
    : end.shape === "exp" ? Math.expm1(4 * t) / Math.expm1(4)
      : t;
  return start.value + (end.value - start.value) * shaped;
}

export function createGranularOscillator(cfg, initial, rate) {
  const { source, sourceRate, random, pitchRatio, duration, live } = initial;
  const originalLength = Math.max(64, Math.min(Math.floor(cfg.grain_size * sourceRate / 1000), source.length - 1));
  const energetic = initial.catalog && cfg.pitch_mode === "energetic";
  const spreadFrames = energetic ? 2 * originalLength : source.length * 0.5;
  const scan = initial.boundedGrains && createBoundedGrainScan(cfg.position);
  let lastGrain = 0;
  let walk = cfg.position, basePosition = cfg.position;
  const transients = [];
  if (energetic) {
    const flux = [];
    let last = 0, peak = 0;
    for (let i = 0; i + 512 <= source.length; i += 256) {
      let energy = 0;
      for (let k = i; k < i + 512; k++) energy += source[k] ** 2;
      flux.push(energy - last);
      peak = Math.max(peak, energy - last);
      last = energy;
    }
    for (let i = 1; i < flux.length - 1; i++) {
      if (flux[i] > peak / 4 && flux[i] > flux[i - 1] && flux[i] >= flux[i + 1]) transients.push(i * 256);
    }
  }
  const interval = rate / cfg.density;
  const active = [];
  let frame = 0;
  let next = 0;

  function schedule() {
    next += Math.floor(interval + interval * 0.3 * (random.uniform() - 0.5));
  }

  function spawn(position) {
    if (initial.catalog && !initial.curves?.granular_position && cfg.position_mode === "random") {
      const noise = random.normal();
      if (scan) walk = scan(position, cfg.position_chaos, noise, (next - lastGrain) / rate);
      else walk = Math.max(0.05, Math.min(0.95, walk + (position - basePosition) + noise * cfg.position_chaos * 0.04));
      basePosition = position;
      lastGrain = next;
      position = walk;
    }
    let center = Math.floor(position * source.length);
    let distance = sourceRate * 0.05;
    const target = center;
    for (const onset of transients) {
      const delta = Math.abs(onset - target);
      if (delta < distance) { center = onset; distance = delta; }
    }
    const scatter = Math.floor(cfg.scatter * (scan ? Math.min(spreadFrames, originalLength * 1.5) : spreadFrames));
    const offset = Math.max(0, Math.min(source.length - originalLength,
      center + Math.trunc(-scatter + 2 * scatter * random.uniform())));
    const ratio = pitchRatio * 2 ** (random.normal() * cfg.pitch_spread / 12);
    const sourceLength = !(initial.catalog && cfg.pitch_mode === "stretch") && Math.abs(ratio - 1) > 0.001
      ? Math.max(10, Math.floor(originalLength / ratio)) : originalLength;
    const length = Math.max(2, Math.floor(sourceLength * rate / sourceRate));
    const gain = 0.6 + 0.4 * random.uniform();
    const pan = (-0.9 + 1.8 * random.uniform()) * cfg.stereo_width;
    const angle = (pan + 1) * Math.PI / 4;
    active.push({ start: next, length, offset, left: gain * Math.cos(angle), right: gain * Math.sin(angle) });
  }

  const block = initial.smoothGestures ? 128 : EXPORT_BLOCK;
  schedule();
  return (pair) => {
    if (frame % block === 0) {
      const table = initial.curves?.granular_position;
      const end = live ? frame + block : Math.min(frame + block, duration * rate);
      while (next < end) {
        spawn(table ? curveAt(table, next, duration * rate)
          : grainPosition(cfg, frame / (duration * rate)));
        schedule();
      }
    }
    while (active.length && frame >= active[0].start + active[0].length) active.shift();
    let left = 0;
    let right = 0;
    for (const grain of active) {
      const elapsed = frame - grain.start;
      if (elapsed < 0 || elapsed >= grain.length) continue;
      const phase = elapsed / (grain.length - 1);
      const position = phase * (originalLength - 1);
      const index = Math.floor(position);
      const fraction = position - index;
      const a = source[grain.offset + index];
      const b = source[grain.offset + Math.min(index + 1, originalLength - 1)];
      const envelope = initial.catalog && cfg.envelope === "triangle"
        ? 1 - Math.abs(2 * phase - 1) : 0.5 - 0.5 * Math.cos(TAU * phase);
      const sample = (a + fraction * (b - a)) * envelope;
      left += sample * grain.left;
      right += sample * grain.right;
    }
    pair[0] = Math.fround(left);
    pair[1] = Math.fround(right);
    frame++;
  };
}
