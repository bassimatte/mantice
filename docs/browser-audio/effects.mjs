/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
const TAU = 2 * Math.PI;

// Two second-order sections of a fourth-order Butterworth low pass.
function lowpass(rate, q) {
  const k = Math.tan(Math.PI * Math.min(5000 / rate, 0.4995));
  const scale = 1 / (1 + k / q + k * k);
  const b = k * k * scale;
  const a1 = 2 * (k * k - 1) * scale;
  const a2 = (1 - k / q + k * k) * scale;
  let z1 = 0, z2 = 0;
  return x => {
    const y = b * x + z1;
    z1 = 2 * b * x - a1 * y + z2;
    z2 = b * x - a2 * y;
    return y;
  };
}

export function distortion(cfg, rate) {
  let drive, d, norm;
  return [0, 1].map(() => {
    const first = lowpass(rate, 1 / (2 * Math.cos(Math.PI / 8)));
    const second = lowpass(rate, 1 / (2 * Math.cos(3 * Math.PI / 8)));
    return x => {
      if (drive !== cfg.distortion_drive) {
        drive = cfg.distortion_drive;
        d = 1 + 4 * drive;
        norm = Math.tanh(d);
      }
      const shaped = second(first(cfg.distortion_type === "hard"
        ? Math.max(-1, Math.min(1, x * d)) / d : Math.tanh(x * d) / norm));
      // Crossfade the first hundredth of automated drive to avoid a step at bypass.
      return drive >= 0.01 ? shaped : x + (shaped - x) * drive * 100;
    };
  });
}

export function phaser(cfg, rate) {
  return [0, 1].map(channel => {
    const x = new Float64Array(cfg.phaser_stages);
    const y = new Float64Array(x.length);
    let feedback = 0;
    return (input, time) => {
      const lfo = Math.sin(TAU * cfg.phaser_rate * time + channel * Math.PI / 2);
      const hz = cfg.phaser_center_hz * (1 + cfg.phaser_depth * lfo);
      const t = Math.tan(Math.PI * Math.max(20, Math.min(rate * 0.45, hz)) / rate);
      const a = (t - 1) / (t + 1);
      let value = input + cfg.phaser_feedback * feedback;
      for (let i = 0; i < x.length; i++) {
        y[i] = a * value + x[i] - a * y[i];
        x[i] = value;
        value = y[i];
      }
      feedback = value;
      return input + cfg.phaser_wet * (value - input);
    };
  });
}

export function flanger({wet, depth, rate: speed, feedback}, rate) {
  return [0, 1].map(() => {
    const buffer = new Float32Array(Math.ceil(rate * 0.012));
    let last = 0;
    return (value, frame, time) => {
      const delay = rate * (0.0055 + 0.005 * depth * Math.sin(TAU * speed * time));
      const pos = frame + buffer.length - delay;
      const i = Math.floor(pos);
      buffer[frame % buffer.length] = value + last * feedback;
      last = buffer[i % buffer.length] * (1 - (pos - i)) + buffer[(i + 1) % buffer.length] * (pos - i);
      return value + (last - value) * wet;
    };
  });
}

// Crossfade two fractional delay taps half a window apart. Window the delay
// relative to the write head so the tap wrapping through zero is always muted.
function shimmer({pitch_semitones, wet, feedback}, rate, curve, frames) {
  const size = 2 ** Math.ceil(Math.log2(rate * 0.2));
  const mask = size - 1;
  const step = 2 ** (pitch_semitones / 12) - 1;
  return [0, 1].map(() => {
    const buffer = new Float64Array(size);
    function tap(pos) {
      const i = Math.floor(pos);
      return buffer[i & mask] + (pos - i) * (buffer[(i + 1) & mask] - buffer[i & mask]);
    }
    let phase = size / 2;
    return (value, frame) => {
      const weight = Math.sin(Math.PI * phase / size) ** 2;
      const shifted = weight * tap(frame + phase) + (1 - weight) * tap(frame + phase + size / 2);
      buffer[frame & mask] = value + feedback * shifted;
      phase = (phase + step + size) % size;
      return value + (shifted - value) * (curve ? curveAt(curve, frame, frames) : wet);
    };
  });
}

export function globalEffects(preset, rate, curve) {
  const flange = preset.flanger?.wet > 0 && flanger(preset.flanger, rate);
  const shimmerConfig = preset.shimmer ?? {wet: 0, pitch_semitones: 12, feedback: 0.5};
  const shift = (shimmerConfig.wet > 0 || curve) &&
    shimmer(shimmerConfig, rate, curve, rate * (preset.duration ?? 1));
  if (!flange && !shift) return null;
  return [0, 1].map(c => {
    let frame = 0;
    return value => {
      if (flange) value = flange[c](value, frame, frame / rate);
      if (shift) value = shift[c](value, frame);
      frame++;
      return value;
    };
  });
}

// A table spans the preset duration. Live playback holds the final value.
export function curveAt(table, frame, frames) {
  const pos = Math.max(0, Math.min(1, frame / frames)) * (table.length - 1);
  const i = Math.floor(pos);
  return table[i] + (pos - i) * (table[Math.ceil(pos)] - table[i]);
}

// RBJ high shelf, matching the Air band in master_processing.py.
export function airShelf(hz, db, rate) {
  const w = TAU * Math.min(rate * 0.4995, Math.max(1, hz)) / rate;
  const a = 10 ** (db / 40);
  const cos = Math.cos(w);
  const k = Math.sqrt(2 * a) * Math.sin(w);
  const sum = a + 1, diff = a - 1;
  const den = sum - diff * cos + k;
  return [a * (sum + diff * cos + k) / den, -2 * a * (diff + sum * cos) / den,
    a * (sum + diff * cos - k) / den, 1, 2 * (diff - sum * cos) / den, (sum - diff * cos - k) / den];
}

// The short end of the decay control retains the early reflections.
export function earlyImpulse(samples, rate) {
  const early = samples.slice(0, Math.ceil(rate * 0.08));
  const fade = Math.ceil(early.length * 0.1);
  for (let i = 0; i < fade; i++) early[early.length - 1 - i] *= i / fade;
  return early;
}
