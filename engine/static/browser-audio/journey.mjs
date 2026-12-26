/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { createBassPreservingDrive } from "./live-drive.mjs";
import { createBassFadeCompensation } from "./dsp-trials.mjs";
import { curveAt, earlyImpulse, globalEffects } from "./effects.mjs";
import { createEncoder } from "./encoder.mjs";
import { createCatalogEngine } from "./simple-drone.mjs";
import { convolver } from "./standard-export.mjs";

export const BLOCK = 16384;

export function timeline(steps, loop, rate) {
  const order = steps.map((_, i) => i);
  if (order.length > 1) {
    if (loop === "loop") order.push(0);
    if (loop === "pingpong") order.push(...order.slice(0, -1).reverse());
  }
  let position = 0, incoming = 0;
  const spans = order.map((index, i) => {
    const {hold_s, morph_s} = steps[index];
    if (![hold_s, morph_s].every(n => Number.isFinite(n) && n >= 0)) throw Error("Invalid journey");
    const hold = i === steps.length && loop === "loop" ? 0 : Math.round(hold_s * rate);
    const fade = i < order.length - 1 && morph_s ? Math.round(Math.max(3, morph_s) * rate) : 0;
    const start = position - incoming, full = position;
    const release = position + hold;
    position = release + fade;
    incoming = fade;
    return {index, start, full, release, end: position};
  });
  if (!position || !Number.isSafeInteger(position)) throw Error("Invalid journey duration");
  return {spans, frames: position};
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

export function gain(span, frame) {
  if (frame < span.start || frame >= span.end) return 0;
  if (frame < span.full) return smooth((frame - span.start) / (span.full - span.start));
  if (frame < span.release) return 1;
  return 1 - smooth((frame - span.release) / (span.end - span.release));
}

// Match the 0.2 Hz wet-path DelayNode in connectVoice, carrying history
// across block boundaries. Dry audio never passes through this delay.
function wetPath(channel, reverb, rate) {
  const apply = convolver(channel, BLOCK);
  const base = (reverb.pre_delay_ms || 0) * rate / 1000;
  const depth = (reverb.modulation_depth || 0) * rate * 0.003;
  if (![base, depth].every(n => Number.isFinite(n) && n >= 0) || base + 2 * depth > rate) {
    throw Error("Invalid journey delay");
  }
  if (!base && !depth) return apply;
  const size = Math.ceil(base + 2 * depth) + 2;
  const history = new Float32Array(size);
  let position = 0;
  return input => {
    for (let i = 0; i < input.length; i++, position++) {
      history[position % size] = input[i];
      const delay = base + depth * (1 + Math.sin(position * 0.4 * Math.PI / rate));
      const read = position + size - delay;
      const j = Math.floor(read);
      input[i] = history[j % size] * (1 - (read - j)) + history[(j + 1) % size] * (read - j);
    }
    return apply(input);
  };
}

function voice({snapshot, state, mix, impulse}, span, rate, bassAware, variants) {
  // A repeated preset gets fresh automation and DSP state.
  const preset = structuredClone(snapshot.synthesis_constructor.preset);
  const duration = span.end - span.start;
  preset.duration = Math.max(1, duration / rate);
  // Volume and width are ramped mix controls. Keep the oscillator's base
  // gain fixed and apply these curves through setMix instead of mutating it.
  const controls = structuredClone(mix);
  const ramps = [];
  const layers = state.layers.map((layer, i) => {
    const curves = {...layer.curves};
    for (const key of ["volume_db", "width"]) {
      if (!curves[key]) continue;
      ramps.push({control: controls[i], key, table: curves[key]});
      delete curves[key];
    }
    return {...layer, curves};
  });
  const drive = variants.includes("drive") && (preset.saturation || state.curves.saturation)
    ? createBassPreservingDrive(rate) : undefined;
  const engine = createCatalogEngine({
    synthesis_constructor: {...snapshot.synthesis_constructor, preset},
  }, {...state, layers}, rate, drive, variants);
  engine.setMix(mix, true);
  const post = globalEffects(preset, rate, state.curves.shimmer_wet);
  const effects = impulse?.map(channel => wetPath(channel, preset.reverb, rate));
  const decay = state.curves.reverb_decay_trim;
  const early = decay && impulse?.map(channel => wetPath(earlyImpulse(channel, rate), preset.reverb, rate));
  const curve = state.curves.reverb_mix;
  const low = new Float64Array(2);
  const lowCoefficient = 1 - Math.exp(-2 * Math.PI * 135 / rate);
  return (output, offset, bass) => {
    const first = Math.max(0, span.start - offset);
    const last = Math.min(output[0].length, span.end - offset);
    const dry = output.map(() => new Float32Array(last - first));
    if (!ramps.length) engine.render(...dry);
    else for (let j = 0; j < dry[0].length; j += 128) {
      const frame = offset + first + j - span.start;
      for (const {control, key, table} of ramps) {
        control[key] = table[Math.round(frame * (table.length - 1) / duration)];
      }
      engine.setMix(controls, frame === 0);
      engine.render(...dry.map(channel => channel.subarray(j, j + 128)));
    }
    // Align convolution history to the output grid even for a partial first block.
    const wet = effects?.map((apply, c) => {
      const input = new Float32Array(BLOCK);
      input.set(dry[c], first);
      return apply(input);
    });
    for (let i = first; i < last; i++) {
      const frame = offset + i;
      const weight = gain(span, frame);
      let amount = wet ? preset.reverb.mix : 0;
      if (wet && curve) {
        const t = (frame - span.start) * (curve.length - 1) / duration;
        const j = Math.floor(t);
        amount = curve[j] + (curve[j + 1] - curve[j]) * (t - j);
      }
      for (let c = 0; c < 2; c++) {
        let wetSample = wet ? wet[c][i] : 0;
        if (early) {
          const decayValue = curveAt(decay, frame - span.start, duration);
          wetSample = early[c][i] + (wetSample - early[c][i]) * decayValue;
        }
        let sample = dry[c][i - first] * (1 - amount)
          + (wet ? wetSample * amount * (state.liveReverbRmsGain ?? 0.04) : 0);
        if (post) sample = post[c](sample);
        if (!Number.isFinite(sample)) throw Error("Nonfinite journey audio");
        output[c][i] += weight * sample;
        if (bassAware) {
          low[c] += lowCoefficient * (sample - low[c]);
          if (weight < 1) {
            bass.sum[c][i] += weight * low[c];
            bass.power[c][i] += weight * low[c] ** 2;
          }
        }
      }
      if (bassAware && weight > 0) {
        bass.voices[i]++;
        bass.overlap[i] += weight * (1 - weight);
      }
    }
  };
}

export function* blocks({assets, spans, frames, rate, bassAware = false, variants = []}) {
  const active = new Map();
  const compensate = bassAware && createBassFadeCompensation(rate);
  let next = 0;
  for (let offset = 0; offset < frames; offset += BLOCK) {
    const length = Math.min(BLOCK, frames - offset);
    const output = [new Float32Array(length), new Float32Array(length)];
    const bass = bassAware && {
      voices: new Uint8Array(length), overlap: new Float32Array(length),
      sum: output.map(() => new Float32Array(length)), power: output.map(() => new Float32Array(length)),
    };
    while (next < spans.length && spans[next].start < offset + length) {
      const span = spans[next++];
      if (span.end > span.start) active.set(span, voice(assets[span.index], span, rate, bassAware, variants));
    }
    for (const [span, render] of active) {
      render(output, offset, bass);
      if (span.end <= offset + length) active.delete(span);
    }
    if (bassAware) for (let i = 0; i < length; i++) {
      const [left, right] = bass.sum;
      const overlap = bass.voices[i] > 1 ? 2 * bass.overlap[i] : 0;
      const power = left[i] ** 2 + right[i] ** 2;
      const reference = bass.power[0][i] + bass.power[1][i];
      const correction = compensate(1, reference, power, overlap);
      output[0][i] += left[i] * correction;
      output[1][i] += right[i] * correction;
    }
    yield output;
  }
}

export async function journeyWav(plan, progress) {
  const bits = plan.hires ? 24 : 16;
  const encoder = await createEncoder(plan.format || "wav", plan.frames, plan.rate, bits);
  const parts = [];
  let peak = 0, rendered = 0;
  for (const [left, right] of blocks(plan)) {
    const data = new Float32Array(2 * left.length);
    for (let i = 0; i < left.length; i++) {
      data[2*i] = left[i];
      data[2*i+1] = right[i];
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    }
    parts.push(new Blob([data]));
    rendered += left.length;
    progress(90 * rendered / plan.frames);
  }
  const scale = peak ? (2 ** (bits - 1) - 1) * 0.95 / peak : 0;
  for (let i = 0; i < parts.length; i++) {
    const data = new Float32Array(await parts[i].arrayBuffer());
    const pcm = new Int32Array(data.length);
    for (let j = 0; j < data.length; j++) pcm[j] = Math.round(data[j] * scale);
    parts[i] = null;
    encoder.write(pcm);
    progress(90 + 10 * i / parts.length);
  }
  return encoder.finish();
}
