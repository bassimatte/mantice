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
  const d = 1 + 4 * cfg.distortion_drive;
  const norm = Math.tanh(d);
  return [0, 1].map(() => {
    const first = lowpass(rate, 1 / (2 * Math.cos(Math.PI / 8)));
    const second = lowpass(rate, 1 / (2 * Math.cos(3 * Math.PI / 8)));
    return x => second(first(cfg.distortion_type === "hard"
      ? Math.max(-1, Math.min(1, x * d)) / d : Math.tanh(x * d) / norm));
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
function shimmer({pitch_semitones, wet, feedback}, rate) {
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
      return value + (shifted - value) * wet;
    };
  });
}

export function globalEffects(preset, rate) {
  const flange = preset.flanger?.wet > 0 && flanger(preset.flanger, rate);
  const shift = preset.shimmer?.wet > 0 && shimmer(preset.shimmer, rate);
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
