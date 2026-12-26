/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { globalEffects, curveAt, earlyImpulse } from "./effects.mjs";
import { createEncoder } from "./encoder.mjs";
import { cascade, createCatalogEngine, saturate, upsample } from "./simple-drone.mjs";
import { fft } from "./wavetable-pilot.mjs";
import { filters } from "./export-filters.mjs";

const RATE = 22050;
const BLOCK = 65536;
const stereo = fn => [fn(0), fn(1)];

// Uniform partitioned convolution. Keep one spectrum per impulse partition
// and carry the second half of each inverse transform into the next block.
export function convolver(impulse, size = BLOCK) {
  function spectrum(input) {
    const real = new Float64Array(2 * size);
    const imag = new Float64Array(2 * size);
    real.set(input);
    fft(real, imag);
    return { real, imag };
  }
  const parts = [];
  for (let i = 0; i < impulse.length; i += size) parts.push(spectrum(impulse.subarray(i, i + size)));
  const history = [];
  const tail = new Float64Array(size);
  return input => {
    history.unshift(spectrum(input));
    if (history.length > parts.length) history.pop();
    const real = new Float64Array(2 * size);
    const imag = new Float64Array(2 * size);
    for (let p = 0; p < history.length; p++) {
      const x = history[p], h = parts[p];
      for (let i = 0; i < real.length; i++) {
        real[i] += x.real[i] * h.real[i] - x.imag[i] * h.imag[i];
        imag[i] += x.real[i] * h.imag[i] + x.imag[i] * h.real[i];
      }
    }
    fft(real, imag, true);
    const out = new Float32Array(input.length);
    for (let i = 0; i < out.length; i++) out[i] = real[i] + tail[i];
    tail.set(real.subarray(size));
    return out;
  };
}

// Read ahead one block so zero-phase saturation and true-peak interpolation
// see real samples on both sides of each interior boundary.
async function* windows(next, overlap) {
  let block = await next(), previous;
  while (block) {
    const following = await next();
    const offset = previous ? overlap : 0;
    const padded = stereo(c => {
      const right = following?.[c].subarray(0, overlap);
      const data = new Float32Array(offset + block[c].length + (right?.length || 0));
      if (previous) data.set(previous[c].subarray(-overlap));
      data.set(block[c], offset);
      if (right) data.set(right, offset + block[c].length);
      return data;
    });
    yield { padded, offset, length: block[0].length };
    previous = block;
    block = following;
  }
}

// K-weighted 400 ms windows at 100 ms hops, with one gain for the whole file.
export function loudnessMeter(rate = RATE) {
  // 48 kHz biquads from engine.post_processing._k_weighting_coefficients.
  const sections = rate === RATE ? filters.kWeighting : [
    [1.5351248595869702,-2.6916961894063807,1.19839281085285,1,-1.6906592931824103,0.7324807742158501],
    [0.9950299263000474,-1.9900598526000948,0.9950299263000474,1,-1.9900474548339797,0.9900722503662099],
  ];
  const left = cascade(sections), right = cascade(sections);
  const energies = [], recent = new Float64Array(4);
  const hop = rate / 10;
  let frames = 0, sum = 0, index = 0;
  return {
    add(l, r) {
      for (let i = 0; i < l.length; i++) {
        sum += left(l[i]) ** 2 + right(r[i]) ** 2;
        if (++frames % hop) continue;
        recent[index++ % 4] = sum;
        sum = 0;
        if (index < 4) continue;
        const energy = (recent[0] + recent[1] + recent[2] + recent[3]) / (4 * hop);
        if (energy >= 10 ** ((-70 + 0.691) / 10)) energies.push(energy);
      }
    },
    gain(maxBoost = 9) {
      if (!energies.length) return 1;
      const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
      const threshold = mean(energies) / 10;
      const lufs = -0.691 + 10 * Math.log10(mean(energies.filter(e => e >= threshold)));
      return 10 ** (Math.min(maxBoost, -18 - lufs) / 20);
    },
  };
}

function energy(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] ** 2;
  return sum;
}

export async function exportStandard({snapshot, state, mix, impulse, balanced, rate = RATE, format = "wav"}, progress) {
  const { preset } = snapshot.synthesis_constructor;
  const frames = Math.round(preset.duration * rate);
  const bits = rate === RATE ? 16 : 24;
  const encoder = await createEncoder(format, frames, rate, bits);
  const amount = preset.saturation;
  preset.saturation = 0; // Apply saturation after synthesis at 4x, as in the server export.
  const {saturation, reverb_decay_trim: decay, shimmer_wet} = state.curves;
  const engine = createCatalogEngine(snapshot, {
    ...state, curves: {...state.curves, saturation: null},
  }, rate);
  engine.setMix(mix, true);
  let remaining = frames;
  function synthesize() {
    if (!remaining) return null;
    const pair = stereo(() => new Float32Array(Math.min(BLOCK, remaining)));
    engine.render(...pair);
    remaining -= pair[0].length;
    return pair;
  }

  const post = globalEffects(preset, rate, shimmer_wet);
  const early = decay && impulse?.map(channel => convolver(earlyImpulse(channel, rate)));
  const reverbs = impulse?.map(channel => convolver(channel));
  const blocks = [];
  let dryEnergy = 0, wetEnergy = 0, rendered = 0;
  for await (const {padded, offset, length} of windows(synthesize, 256)) {
    const dry = padded.map(channel => {
      if (saturation || amount > 0.01) saturate(channel, amount, filters, saturation, rendered - offset, frames);
      return channel.subarray(offset, offset + length);
    });
    const wet = reverbs ? stereo(c => reverbs[c](dry[c])) : [];
    if (early) {
      for (let c = 0; c < 2; c++) {
        const short = early[c](dry[c]);
        for (let i = 0; i < length; i++) {
          wet[c][i] = short[i] + (wet[c][i] - short[i]) * curveAt(decay, rendered + i, frames);
        }
      }
    }
    if (reverbs) {
      dryEnergy += energy(dry[0]) + energy(dry[1]);
      wetEnergy += energy(wet[0]) + energy(wet[1]);
    }
    // Browser-managed blobs can spill to disk. Release each as soon as it is consumed.
    blocks.push(new Blob([...dry, ...wet]));
    rendered += length;
    progress(80 * rendered / frames);
  }

  const rms = sum => Math.sqrt(sum / (frames * 2)) + 1e-10;
  const wetGain = rms(dryEnergy) / rms(wetEnergy);
  const curve = state.curves.reverb_mix;
  let index = 0, position = 0;
  async function readMix() {
    if (index >= blocks.length) return null;
    const data = new Float32Array(await blocks[index].arrayBuffer());
    blocks[index++] = null;
    const n = data.length / (reverbs ? 4 : 2);
    const pair = stereo(c => data.subarray(c * n, (c + 1) * n));
    if (reverbs) {
      for (let i = 0; i < n; i++) {
        let amount = preset.reverb.mix;
        if (curve) {
          const t = (position + i) * (curve.length - 1) / frames;
          const j = Math.floor(t);
          amount = curve[j] + (curve[j + 1] - curve[j]) * (t - j);
        }
        for (let c = 0; c < 2; c++) {
          pair[c][i] = (1 - amount) * pair[c][i] + amount * wetGain * data[(c + 2) * n + i];
        }
      }
    }
    if (post) {
      for (let c = 0; c < 2; c++) {
        for (let i = 0; i < n; i++) pair[c][i] = post[c](pair[c][i]);
      }
    }
    position += n;
    return pair;
  }

  const meter = loudnessMeter(rate);
  const mixed = [];
  let peak = 0;
  for await (const {padded, offset, length} of windows(readMix, 16)) {
    const pair = padded.map(channel => {
      const up = upsample(channel, filters.resampleKernel);
      for (let i = offset * 4; i < (offset + length) * 4; i++) peak = Math.max(peak, Math.abs(up[i]));
      return channel.subarray(offset, offset + length);
    });
    if (!Number.isFinite(peak)) throw new Error("Nonfinite audio");
    if (balanced) meter.add(...pair);
    mixed.push(new Blob(pair));
    progress(80 + 15 * mixed.length / blocks.length);
  }

  const gain = Math.min(balanced ? meter.gain() : 1, 10 ** (-1 / 20) / peak);
  if (!Number.isFinite(gain)) throw new Error("Invalid WAV gain");
  const scale = 2 ** (bits - 1);
  for (let i = 0; i < mixed.length; i++) {
    const data = new Float32Array(await mixed[i].arrayBuffer());
    mixed[i] = null;
    const pcm = new Int32Array(data.length);
    const n = data.length / 2;
    for (let j = 0; j < n; j++) {
      pcm[j*2] = Math.floor(data[j] * gain * scale);
      pcm[j*2+1] = Math.floor(data[n+j] * gain * scale);
    }
    encoder.write(pcm);
    progress(95 + 5 * (i + 1) / mixed.length);
  }
  return encoder.finish();
}
