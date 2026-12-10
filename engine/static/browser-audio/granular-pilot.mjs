const TAU = 2 * Math.PI;
const EXPORT_BLOCK = 4096;

// NumPy RandomState uses MT19937 with a cached polar Box-Muller draw.
export function createGrainRandom(seed) {
  const size = 624;
  const state = new Uint32Array(size);
  state[0] = seed;
  for (let i = 1; i < size; i++) {
    state[i] = Math.imul(1812433253, state[i - 1] ^ (state[i - 1] >>> 30)) + i;
  }
  let index = size;
  let spare;

  function word() {
    if (index === size) {
      for (let i = 0; i < size; i++) {
        const joined = (state[i] & 0x80000000) | (state[(i + 1) % size] & 0x7fffffff);
        state[i] = state[(i + 397) % size] ^ (joined >>> 1) ^ ((joined & 1) ? 0x9908b0df : 0);
      }
      index = 0;
    }
    let value = state[index++];
    value ^= value >>> 11;
    value ^= (value << 7) & 0x9d2c5680;
    value ^= (value << 15) & 0xefc60000;
    return (value ^ (value >>> 18)) >>> 0;
  }

  function uniform() {
    return ((word() >>> 5) * 67108864 + (word() >>> 6)) / 9007199254740992;
  }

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
    const url = new URL("../../samples/" + layer.source, baseUrl);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url.pathname} (HTTP ${response.status})`);
    const audio = await decoder.decodeAudioData(await response.arrayBuffer());
    if (audio.numberOfChannels !== 2) throw new Error("Expected a stereo Grain Cloud source");
    const left = audio.getChannelData(0);
    const right = audio.getChannelData(1);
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
  const scatter = Math.floor(cfg.scatter * source.length * 0.5);
  const interval = rate / cfg.density;
  const active = [];
  let frame = 0;
  let next = 0;

  function schedule() {
    next += Math.floor(interval + interval * 0.3 * (random.uniform() - 0.5));
  }

  function spawn(position) {
    const center = Math.floor(position * source.length);
    const offset = Math.max(0, Math.min(source.length - originalLength,
      center + Math.trunc(-scatter + 2 * scatter * random.uniform())));
    const ratio = pitchRatio * 2 ** (random.normal() * cfg.pitch_spread / 12);
    const sourceLength = Math.abs(ratio - 1) > 0.001
      ? Math.max(10, Math.floor(originalLength / ratio)) : originalLength;
    const length = Math.max(2, Math.floor(sourceLength * rate / sourceRate));
    const gain = 0.6 + 0.4 * random.uniform();
    const pan = (-0.9 + 1.8 * random.uniform()) * cfg.stereo_width;
    const angle = (pan + 1) * Math.PI / 4;
    active.push({ start: next, length, offset, left: gain * Math.cos(angle), right: gain * Math.sin(angle) });
  }

  schedule();
  return (pair) => {
    if (frame % EXPORT_BLOCK === 0) {
      const position = grainPosition(cfg, frame / (duration * rate));
      const end = live ? frame + EXPORT_BLOCK : Math.min(frame + EXPORT_BLOCK, duration * rate);
      while (next < end) {
        spawn(position);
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
      const sample = (a + fraction * (b - a)) * (0.5 - 0.5 * Math.cos(TAU * phase));
      left += sample * grain.left;
      right += sample * grain.right;
    }
    pair[0] = Math.fround(left);
    pair[1] = Math.fround(right);
    frame++;
  };
}
