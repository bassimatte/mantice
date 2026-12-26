/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { filters } from "./export-filters.mjs";

const kernel = filters.resampleKernel;
const phases = Array.from({length: 4}, (_, phase) =>
  kernel.filter((_, i) => i % 4 === phase).map(coefficient => coefficient * 4));
// Each 81-tap FIR adds 40 oversampled frames. Align the native-rate path.
const delay = (kernel.length - 1) / 4;

// The app only needs B. Keeping the A switch in the trial avoids rendering it in the instrument.
export function createOversampledDrive() {
  const sources = [new Float64Array(32), new Float64Array(32)];
  const shaped = [new Float64Array(128), new Float64Array(128)];
  let index = 0;
  return (mix, drive, norm) => {
    const high = index * 4;
    for (let c = 0; c < 2; c++) {
      const input = sources[c], over = shaped[c];
      input[index] = mix[c];
      for (let phase = 0; phase < 4; phase++) {
        const coefficients = phases[phase];
        let sample = 0;
        for (let i = 0; i < coefficients.length; i++) sample += coefficients[i] * input[(index - i) & 31];
        over[high + phase] = drive ? Math.tanh(sample * drive) / norm : sample;
      }
      let filtered = 0;
      for (let i = 0; i < kernel.length; i++) filtered += kernel[i] * over[(high - i) & 127];
      mix[c] = filtered;
    }
    index = (index + 1) & 31;
  };
}

// Keep the low branch aligned with the two FIR stages in the oversampler.
export function createBassPreservingDrive(rate) {
  const oversample = createOversampledDrive();
  const low = new Float64Array(2);
  const history = [new Float64Array(32), new Float64Array(32)];
  const coefficient = 1 - Math.exp(-2 * Math.PI * 135 / rate);
  let frame = 0;
  return (mix, drive, norm) => {
    const write = frame & 31;
    const read = (frame - delay) & 31;
    for (let c = 0; c < 2; c++) {
      low[c] += coefficient * (mix[c] - low[c]);
      history[c][write] = low[c];
      mix[c] -= low[c];
    }
    oversample(mix, drive, norm);
    const bassGain = drive ? Math.min(1.4, drive / norm) : 1;
    for (let c = 0; c < 2; c++) mix[c] += history[c][read] * bassGain;
    frame++;
  };
}

export function createLiveDrive(rate) {
  const oversample = createOversampledDrive();
  const native = [new Float64Array(32), new Float64Array(32)];
  const slew = 1 - Math.exp(-1 / (0.020 * rate));
  let index = 0;
  let blend = 0;
  let target = 0;
  return {
    select(mode) { target = mode === "B" ? 1 : 0; },
    process(mix, drive, norm) {
      blend += (target - blend) * slew;
      for (let c = 0; c < 2; c++) {
        native[c][index] = drive ? Math.tanh(mix[c] * drive) / norm : mix[c];
      }
      oversample(mix, drive, norm);
      for (let c = 0; c < 2; c++) {
        const a = native[c][(index - delay) & 31];
        mix[c] = a + blend * (mix[c] - a);
      }
      index = (index + 1) & 31;
    },
  };
}
