/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
const VARIANTS = ["gestures", "drive", "reverb", "grains", "journey"];

export function resolveDspVariants(requested, profile) {
  if (requested === "stock") return [];
  if (VARIANTS.includes(requested)) return [requested];
  return profile === "combined" ? [...VARIANTS] : [];
}

const LANTERN_MIN_INDEX = 0.05;
const LANTERN_INDEX_RANGE = 3.15;
const LANTERN_CURVE = 2.4;

export function lanternBrightness(amount) {
  return {
    fm_index: Number((LANTERN_MIN_INDEX + LANTERN_INDEX_RANGE * amount ** LANTERN_CURVE).toFixed(3)),
    volume_db: Number((-18 + 21 * amount ** 0.4).toFixed(2)),
  };
}

export function lanternBrightnessPosition(index) {
  return Math.min(1, Math.max(0, (index - LANTERN_MIN_INDEX) / LANTERN_INDEX_RANGE)) ** (1 / LANTERN_CURVE);
}

export const GESTURE_FIELDS = {
  fm_index: [0, 20],
  filter_cutoff: [20, 20000],
  position: [0, 1],
  position_chaos: [0, 1],
  scatter: [0, 1],
};

export function canSlewGesture(layer, key) {
  const automated = key === "position" ? "granular_position" : key;
  if (layer.automation?.[automated]?.enabled) return false;
  if (key === "filter_cutoff") return ["lp", "hp", "bp"].includes(layer.filter_type);
  if (key === "fm_index") return layer.type === "fm";
  return ["position", "position_chaos", "scatter"].includes(key) && layer.type === "granular";
}

export function createGestureSlew(config, rate) {
  const targets = new Map();
  const coefficient = 1 - Math.exp(-1 / (0.025 * rate));
  return {
    set(values) {
      for (const [key, [min, max]] of Object.entries(GESTURE_FIELDS)) {
        const value = values[key];
        if (Number.isFinite(value) && value >= min && value <= max &&
            canSlewGesture(config, key) && value !== (targets.get(key) ?? config[key])) {
          targets.set(key, value);
        }
      }
    },
    step() {
      for (const [key, target] of targets) {
        config[key] += coefficient * (target - config[key]);
        if (Math.abs(config[key] - target) < 1e-6) {
          config[key] = target;
          targets.delete(key);
        }
      }
    },
  };
}

export function dampLateImpulse(samples, rate, amount = 0.65) {
  const result = samples.slice();
  const coefficient = 1 - Math.exp(-2 * Math.PI * 2000 / rate);
  let low = 0;
  for (let i = 0; i < samples.length; i++) {
    low += coefficient * (samples[i] - low);
    const lateTime = Math.max(0, i / rate - 0.10);
    const damp = 1 - Math.exp(-6 * amount * lateTime);
    result[i] = samples[i] + damp * (low - samples[i]);
  }
  return result;
}

// A mean-reverting walk keeps the selected region audible. The launch point
// follows it with inertia, while the existing grain windows overlap at playback.
export function createBoundedGrainScan(position) {
  let wander = 0, center = position;
  return (position, motion, noise, seconds) => {
    const radius = 0.32 * motion;
    const relax = Math.exp(-seconds / 1.8);
    wander = Math.max(-radius, Math.min(radius, wander * relax + noise * radius * Math.sqrt(1 - relax ** 2) * 0.42));
    const target = Math.max(0, Math.min(1, position + wander));
    center += (target - center) * (1 - Math.exp(-seconds / 0.22));
    return center;
  };
}

export function createBassFadeCompensation(rate) {
  const inertia = 1 - Math.exp(-1 / (0.12 * rate));
  let expected = 0, actual = 0;
  return (low, referencePower, mixedPower, overlap) => {
    expected += inertia * (referencePower - expected);
    actual += inertia * (mixedPower - actual);
    const correction = Math.min(1.42, Math.max(0.79, Math.sqrt((expected + 1e-8) / (actual + 1e-8))));
    return low * (correction - 1) * overlap;
  };
}
