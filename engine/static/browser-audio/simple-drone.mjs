/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { createGestureSlew } from "./dsp-trials.mjs";
import { curveAt, airShelf, distortion, phaser, flanger as createFlanger } from "./effects.mjs";
import { createGranularOscillator, createGrainRandom } from "./granular-pilot.mjs";
// Fixed-seed browser synthesis for the pilot presets. State persists across render blocks.
import { createWavetableOscillator, prepareWavetableLayer, smoothRandom } from "./wavetable-pilot.mjs";

const TAU = 2 * Math.PI;
const amplitude = (db) => 10 ** (db / 20);

export function cascade(sections, initialState, edge = 0) {
  const state = sections.map((_, index) =>
    initialState ? initialState[index].map((value) => value * edge) : [0, 0]
  );
  return (input) => {
    let value = input;
    for (let i = 0; i < sections.length; i++) {
      const [b0, b1, b2, , a1, a2] = sections[i];
      const memory = state[i];
      const output = b0 * value + memory[0];
      memory[0] = b1 * value - a1 * output + memory[1];
      memory[1] = b2 * value - a2 * output;
      value = output;
    }
    return value;
  };
}

function createChorus(cfg, rate, automated) {
  let cycle = 0;
  const depth = cfg.chorus_depth * rate;
  const center = Math.max(Math.floor(0.015 * rate), Math.floor(depth) + 17);
  const buffer = new Float32Array(Math.ceil(center + depth) + 2);
  let head = 0;
  return (sample, time) => {
    if (cfg.chorus_mix < 0.001) return sample;
    buffer[head] = sample;
    let wet = 0;
    for (let voice = 0; voice < cfg.chorus_voices; voice++) {
      const phase = TAU * ((automated ? cycle : cfg.chorus_rate * time) + voice / cfg.chorus_voices);
      const delay = Math.max(center + depth * Math.sin(phase), 1);
      const position = head - delay + buffer.length;
      const index = Math.floor(position);
      const fraction = position - index;
      wet += buffer[index % buffer.length] * (1 - fraction)
        + buffer[(index + 1) % buffer.length] * fraction;
    }
    if (automated) cycle = (cycle + cfg.chorus_rate / rate) % 1;
    head = (head + 1) % buffer.length;
    return sample * (1 - cfg.chorus_mix) + wet * cfg.chorus_mix / cfg.chorus_voices;
  };
}

function polyblepSaw(phase, step) {
  if (phase < step) {
    const t = phase / step;
    return 2 * phase - 1 - (2 * t - t * t - 1);
  }
  if (phase > 1 - step) {
    const t = (phase - 1) / step;
    return 2 * phase - 1 - (t * t + 2 * t + 1);
  }
  return 2 * phase - 1;
}

function createSubtractiveOscillator(cfg, initial, rate) {
  const wave = !initial.catalog ? polyblepSaw : cfg.waveform === "triangle"
    ? phase => 4 * Math.abs(2 * phase - Math.floor(2 * phase + 0.5)) - 1
    : cfg.waveform === "square"
      ? (phase, step) => polyblepSaw((phase + 0.5) % 1, step) - polyblepSaw(phase, step)
      : polyblepSaw;
  const baseDetune = cfg.detune_cents;
  const sub = initial.voices.reduce((sum, voice) => sum + voice.amplitude, 0) / initial.voices.length;
  const voices = initial.voices.map(voice => ({
    ...voice,
    phase1: voice.phase1 / TAU,
    phase2: voice.phase2 / TAU,
    step1: voice.frequency1 / rate,
    step2: voice.frequency2 / rate,
  }));
  const gain = amplitude(cfg.volume_db);
  return (time) => {
    let output = 0;
    const detune = 2 ** ((cfg.detune_cents - baseDetune) / 1200);
    for (const voice of voices) {
      // The reference repeats the last drift-LFO sample at each export block boundary.
      const block = rate === 22050 ? Math.floor(Math.round(time * rate) / 4096) : 0;
      const drift = 1 + cfg.drift * Math.sin(
        voice.driftPhase + TAU * voice.driftRate * (time - block / rate),
      );
      voice.phase1 = (voice.phase1 + voice.step1 * drift * detune) % 1;
      voice.phase2 = (voice.phase2 + voice.step2 * drift / detune) % 1;
      output += voice.amplitude * 0.5 * (
        wave(voice.phase1, voice.step1) + wave(voice.phase2, voice.step2)
      );
    }
    if (initial.catalog) output = output * (1 - cfg.sub_mix) + sub * cfg.sub_mix * Math.sin((voices[0].subPhase ?? 0) + Math.PI * cfg.root * (time + 1 / rate));
    return output * gain;
  };
}

function createFmOscillator(cfg, initial, rate) {
  const voices = initial.voices.map((voice) => ({
    ...voice,
    nominal: voice.carrierPhase,
    modulator: 0,
    carrierStep: TAU * voice.carrierFrequency / rate,
    modulatorStep: TAU * voice.modulatorFrequency / rate,
    driftStep: TAU * voice.driftRate / rate,
    left: voice.amplitude * voice.blendWeight * Math.cos(voice.panAngle),
    right: voice.amplitude * voice.blendWeight * Math.sin(voice.panAngle),
  }));
  const partials = Array.from({ length: cfg.harmonics }, (_, i) => cfg.harmonic_decay ** i);
  const weightSum = partials.reduce((sum, weight) => sum + weight, 0);
  const gain = amplitude(cfg.volume_db) / weightSum;
  const noiseGain = cfg.noise_amount * weightSum * voices.reduce((sum, v) => sum + v.amplitude, 0) / voices.length;
  let noise = 0;
  const filterL = cascade(initial.bandFilter);
  const filterR = cascade(initial.bandFilter);
  return (pair) => {
    let left = 0;
    let right = 0;
    for (const voice of voices) {
      const fm = Math.sin(voice.modulator) * cfg.fm_index;
      voice.nominal += voice.carrierStep;
      voice.carrierPhase += voice.carrierStep * (1 + cfg.drift * Math.sin(voice.driftPhase));
      const drift = voice.carrierPhase - voice.nominal;
      let signal = 0;
      for (let i = 0; i < partials.length; i++) {
        const harmonic = i + 1;
        signal += partials[i] * Math.sin(harmonic * voice.nominal + drift + fm / harmonic);
      }
      if (voice.nominal >= TAU && rate !== 22050) {
        voice.nominal -= TAU;
      }
      if (rate !== 22050 && voice.carrierPhase >= TAU) voice.carrierPhase -= TAU;
      voice.modulator = (voice.modulator + voice.modulatorStep) % TAU;
      voice.driftPhase = (voice.driftPhase + voice.driftStep) % TAU;
      left += signal * voice.left;
      right += signal * voice.right;
    }
    if (initial.catalog && cfg.noise_amount) {
      const white = initial.random.normal();
      noise = cfg.noise_color === "pink" ? 0.94 * noise + 0.06 * white
        : cfg.noise_color === "brown" ? 0.998 * noise + 0.02 * white : white;
      const scale = cfg.noise_color === "pink" ? 5.68 : cfg.noise_color === "brown" ? 3.16 : 1;
      const sample = noise * scale * noiseGain;
      left = left * (1 - cfg.noise_amount) + sample;
      right = right * (1 - cfg.noise_amount) + sample;
    }
    pair[0] = filterL(left) * gain;
    pair[1] = filterR(right) * gain;
  };
}

function createToneFilter(control, rate, initial) {
  if (initial?.formants) {
    const banks = [0, 1].map(() => initial.formants.map(bank => cascade(bank)));
    const wet = Math.min(1, control.filter_resonance / 8);
    return pair => {
      for (let i = 0; i < 2; i++) {
        let sum = 0;
        for (const filter of banks[i]) sum += filter(pair[i]);
        pair[i] += wet * (sum / banks[i].length - pair[i]);
      }
    };
  }
  if (control.filter_type === "comb") {
    const length = Math.max(1, Math.round(rate / control.filter_cutoff));
    const buffers = [new Float32Array(length), new Float32Array(length)];
    const feedback = 0.97 * Math.min(1, control.filter_resonance / 8);
    return (pair, frame) => {
      const slot = frame % length;
      for (let i = 0; i < 2; i++) buffers[i][slot] = pair[i] += feedback * buffers[i][slot];
    };
  }
  const type = control.filter_type;
  if (type === "off") return null;
  const coefficients = (value, filterType = control.filter_type) =>
    butterworth(Math.min(value, rate * 0.495), rate, 2, filterType === "hp")[0];
  const band = type === "bp";
  const sections = band ? [butterworth(0.7 * control.filter_cutoff, rate, 2, true)[0], coefficients(1.4 * control.filter_cutoff)] : [coefficients(control.filter_cutoff)];
  const left = cascade(sections);
  const right = cascade(sections);
  let previousBlock = -1, phase = 0, cycles = 0;
  const blockSize = initial?.smoothGestures || initial?.curves?.filter_cutoff || initial?.curves?.filter_lfo_rate ? 128 : 4096;
  return (pair, frame) => {
    const block = Math.floor(frame / blockSize);
    if ((control.filter_lfo_depth > 0.001 || initial?.catalog) && block !== previousBlock) {
      const cycle = phase;
      const next = phase + control.filter_lfo_rate * blockSize / rate;
      const randomPhase = cycles + cycle;
      cycles += Math.floor(next);
      phase = next % 1;
      const position = cycle % 1;
      const lfo = control.filter_lfo_shape === "triangle" ? 1 - 2 * Math.abs(2 * position - 1)
        : control.filter_lfo_shape === "random" ? 2 * smoothRandom(randomPhase, initial?.lfoSeed ?? 0) - 1
        : control.filter_lfo_shape === "square" ? (position < 0.5 ? 1 : -1)
          : Math.sin(TAU * cycle);
      const fc = Math.min(rate * 0.495, control.filter_cutoff * 2 ** (2 * control.filter_lfo_depth * lfo));
      sections[0] = band ? butterworth(0.7 * fc, rate, 2, true)[0] : coefficients(fc);
      if (band) sections[1] = coefficients(1.4 * fc);
      previousBlock = block;
    }
    pair[0] = Math.fround(left(pair[0]));
    pair[1] = Math.fround(right(pair[1]));
  };
}

// Preserve the pre-live-edit filter path for the fixed 22,050 Hz export regressions.
function createStaticToneFilter(cfg, rate) {
  const tone = butterworth(cfg.filter_cutoff, rate, 2, cfg.filter_type === "hp");
  const toneL = cascade(tone);
  const toneR = cascade(tone);
  let filterBlock = -1;
  return (pair, frame) => {
    if (cfg.filter_type !== "off") {
      const block = Math.floor(frame / 4096);
      if (cfg.filter_lfo_depth > 0.001 && block !== filterBlock) {
        const cycle = cfg.filter_lfo_rate * block * 4096 / rate;
        const lfo = cfg.filter_lfo_shape === "triangle"
          ? 1 - 2 * Math.abs(2 * (cycle % 1) - 1)
          : Math.sin(TAU * cycle);
        const cutoff = cfg.filter_cutoff * 2 ** (2 * cfg.filter_lfo_depth * lfo);
        tone[0] = butterworth(cutoff, rate, 2, cfg.filter_type === "hp")[0];
        filterBlock = block;
      }
      pair[0] = Math.fround(toneL(pair[0]));
      pair[1] = Math.fround(toneR(pair[1]));
    }
  };
}

function createLayer(cfg, initial, rate, enableTone = true) {
  const slew = initial.smoothGestures ? createGestureSlew(cfg, rate) : null;
  const mono = cfg.type === "subtractive";
  const oscillator = mono
    ? createSubtractiveOscillator(cfg, initial, rate)
    : cfg.type === "wavetable"
      ? createWavetableOscillator(cfg, initial, rate)
      : cfg.type === "granular"
        ? createGranularOscillator(cfg, initial, rate)
        : createFmOscillator(cfg, initial, rate);
  const auto = initial.curves || {};
  const frames = initial.duration * rate;
  const drive = (cfg.distortion_drive > 0 || auto.distortion_drive) && distortion(cfg, rate);
  const phaseShift = cfg.phaser_wet > 0 && phaser(cfg, rate);
  const flanger = initial.catalog && cfg.flanger_wet && createFlanger({
    wet: cfg.flanger_wet, rate: cfg.flanger_rate, depth: cfg.flanger_depth, feedback: cfg.flanger_feedback,
  }, rate);
  const chorusL = createChorus(cfg, rate, initial.curves?.chorus_rate);
  const chorusR = createChorus(cfg, rate, initial.curves?.chorus_rate);
  const pair = new Float64Array(2);
  let filterConfig = cfg;
  let tone = enableTone ? createToneFilter(cfg, rate, initial) : createStaticToneFilter(cfg, rate);
  let incomingTone = null;
  let toneRamp = 0;
  const nextPair = new Float64Array(2);
  const quadrantPan = { front_left: 0.18, front_right: 0.82, rear_left: 0.25, rear_right: 0.75 }[cfg.quadrant] ?? 0.5;
  const resolvePan = pan => pan === 0 ? quadrantPan : (pan + 1) / 2;
  let basePan = resolvePan(cfg.pan ?? 0);
  let targetPan = basePan;
  let width = cfg.width;
  let targetWidth = width;
  let widthNorm = Math.sqrt((1 + width ** 2) * 0.5);
  let mixGain = initial.catalog && cfg.muted ? 0 : 1;
  let targetGain = mixGain;
  let rampRemaining = 0;
  const rampFrames = Math.max(1, Math.round(0.05 * rate));
  const elevation = cfg.elevation !== 0 || cfg.elevation_motion !== "static"
    ? createElevation(cfg, rate)
    : null;

  function render(frame, time, mix, peaks, index) {
    slew?.step();
    if (rampRemaining > 0) {
      mixGain += (targetGain - mixGain) / rampRemaining;
      basePan += (targetPan - basePan) / rampRemaining;
      if (width !== targetWidth) {
        width += (targetWidth - width) / rampRemaining;
        widthNorm = Math.sqrt((1 + width ** 2) * 0.5);
      }
      rampRemaining--;
    }
    if (auto.width) {
      width = curveAt(auto.width, frame, frames);
      widthNorm = Math.sqrt((1 + width ** 2) * 0.5);
    }
    if (mono) {
      pair[0] = pair[1] = oscillator(time);
    } else {
      oscillator(pair);
    }
    if (toneRamp > 0) {
      nextPair.set(pair);
      tone?.(pair, frame);
      incomingTone?.(nextPair, frame);
      const blend = 1 - (toneRamp - 1) / rampFrames;
      pair[0] += (nextPair[0] - pair[0]) * blend;
      pair[1] += (nextPair[1] - pair[1]) * blend;
      if (--toneRamp === 0) tone = incomingTone;
    } else {
      tone?.(pair, frame);
    }

    if (drive) {
      pair[0] = drive[0](pair[0]);
      pair[1] = drive[1](pair[1]);
    }
    const phase = TAU * cfg.speed * time;
    let pan = basePan;
    if (cfg.trajectory_x === "drift") pan = pan + 0.12 * Math.sin(phase) + 0.08 * Math.sin(1.7 * phase);
    else if (cfg.trajectory_x === "orbit") pan += 0.32 * Math.sin(phase);
    else if (cfg.trajectory_x === "pendulum") pan += 0.25 * Math.sin(phase);
    else if (cfg.trajectory_x === "spiral") pan += (0.215 + 0.165 * Math.sin(TAU * 0.008 * time)) * Math.sin(phase);
    pan = Math.max(0, Math.min(1, pan));
    let left = pair[0] * (mono ? Math.cos(pan * Math.PI / 2) : Math.min(1, 2 * (1 - pan)));
    let right = pair[1] * (mono ? Math.sin(pan * Math.PI / 2) : Math.min(1, 2 * pan));
    if (elevation) {
      pair[0] = left;
      pair[1] = right;
      elevation(frame, pair);
      [left, right] = pair;
    }
    if (Math.abs(width - 1) >= 0.01) {
      const mid = (left + right) * 0.5;
      const side = (left - right) * (0.5 * width);
      left = (mid + side) / widthNorm;
      right = (mid - side) / widthNorm;
    }
    left = chorusL(left, time);
    right = chorusR(right, time);
    if (flanger) {
      left = flanger[0](left, frame, time);
      right = flanger[1](right, frame, time);
    }
    const volume = auto.volume_db
      ? mixGain * amplitude(curveAt(auto.volume_db, frame, frames) - cfg.volume_db) : mixGain;
    const l = (phaseShift ? phaseShift[0](left, time) : left) * volume;
    const r = (phaseShift ? phaseShift[1](right, time) : right) * volume;
    if (peaks) peaks[index] = Math.max(peaks[index], Math.abs(l), Math.abs(r));
    mix[0] += l;
    mix[1] += r;
  }

  return {
    render,
    setMix(control, immediate) {
      if (slew && !immediate) slew.set(control);
      if (enableTone && !initial.catalog && (filterConfig.filter_type !== control.filter_type || filterConfig.filter_cutoff !== control.filter_cutoff ||
          filterConfig.filter_lfo_rate !== control.filter_lfo_rate || filterConfig.filter_lfo_depth !== control.filter_lfo_depth ||
          filterConfig.filter_lfo_shape !== control.filter_lfo_shape)) {
        filterConfig = control;
        if (toneRamp > 0 && toneRamp < rampFrames / 2) tone = incomingTone;
        incomingTone = createToneFilter(control, rate);
        toneRamp = immediate ? 0 : rampFrames;
        if (immediate) tone = incomingTone;
      }
      const gain = control.muted ? 0 : auto.volume_db ? 1 : amplitude(control.volume_db - cfg.volume_db);
      const pan = resolvePan(control.pan);
      if (targetGain === gain && targetPan === pan && targetWidth === control.width) return;
      targetGain = gain;
      targetPan = pan;
      targetWidth = control.width;
      rampRemaining = immediate ? 0 : rampFrames;
      if (immediate) {
        mixGain = targetGain;
        basePan = targetPan;
        width = targetWidth;
        widthNorm = Math.sqrt((1 + width ** 2) * 0.5);
      }
    },
  };
}

function createElevation(cfg, rate) {
  const low = butterworth(800, rate, 2);
  const high = butterworth(800, rate, 2, true);
  const lowFilters = [cascade(low), cascade(low)];
  const highFilters = [cascade(high), cascade(high)];
  let block = -1;
  let angle = cfg.elevation;
  return (frame, pair) => {
    const currentBlock = Math.floor(frame / 4096);
    if (currentBlock !== block) {
      block = currentBlock;
      const phase = block * 4096 * cfg.elevation_speed / rate;
      const halfRange = cfg.elevation_range / 2;
      if (cfg.elevation_motion === "rise") {
        angle = cfg.elevation - halfRange + cfg.elevation_range * (phase % 1);
      } else if (cfg.elevation_motion === "fall") {
        angle = cfg.elevation + halfRange - cfg.elevation_range * (phase % 1);
      } else if (cfg.elevation_motion === "float") {
        angle = cfg.elevation + Math.sin(TAU * phase) * halfRange;
      } else if (cfg.elevation_motion === "breathe") {
        const triangle = 1 - Math.abs(2 * (phase % 1) - 1);
        angle = cfg.elevation - halfRange + triangle * cfg.elevation_range;
      }
    }
    if (Math.abs(angle) <= 0.5) return;
    const amount = Math.max(-1, Math.min(1, angle / 90));
    for (let channel = 0; channel < 2; channel++) {
      const sample = pair[channel];
      pair[channel] = lowFilters[channel](sample) * (1 - 0.25 * amount)
        + highFilters[channel](sample) * (1 + 0.5 * amount);
    }
  };
}

// Bilinear-transform Butterworth sections for the fixed pilot signal path.
function butterworth(cutoff, rate, order, highpass = false) {
  const k = Math.tan(Math.PI * cutoff / rate);
  return Array.from({ length: order / 2 }, (_, index) => {
    const damping = 2 * Math.cos(Math.PI * (2 * index + 1) / (2 * order)) * k;
    const denominator = 1 + damping + k * k;
    const b0 = (highpass ? 1 : k * k) / denominator;
    return [
      b0, (highpass ? -2 : 2) * b0, b0, 1,
      2 * (k * k - 1) / denominator, (1 - damping + k * k) / denominator,
    ];
  });
}

export function createSimpleDrone(snapshot, initial, rate = initial.sampleRate, enableTone = true) {
  const { preset, seed } = snapshot.synthesis_constructor;
  if (preset.meta.name !== "Simple Drone" || seed !== initial.seed || initial.sampleRate !== 22050) {
    throw new Error("This pilot requires the fixed Simple Drone snapshot and initial state");
  }
  return createPilotEngine(preset, initial, rate, enableTone);
}

// Map the reference digital sections through the bilinear transform at the
// live rate, preserving their analog prototype without redesigning each EQ.
function retuneSections(sections, referenceRate, rate) {
  const ratio = (referenceRate - rate) / (referenceRate + rate);
  const transform = (a, b, c) => [
    a + b * ratio + c * ratio ** 2,
    2 * ratio * (a + c) + b * (1 + ratio ** 2),
    a * ratio ** 2 + b * ratio + c,
  ];
  return sections.map(([b0, b1, b2, a0, a1, a2]) => {
    const numerator = transform(b0, b1, b2);
    const denominator = transform(a0, a1, a2);
    return [...numerator, ...denominator].map(value => value / denominator[0]);
  });
}

function createEnvironment(preset, seed, rate) {
  const { earth, air } = preset;
  if (!earth?.enabled && !air?.enabled) return null;
  const earthDelay = new Float64Array(4);
  const alpha = 2 / (Math.floor(0.1 * rate) + 1);
  let airState = 0;
  const referenceAir = preset.meta.name === "Breathing Cathedral" ? createGrainRandom(seed) : null;
  let random = seed >>> 0;
  function uniform() {
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    return ((random >>> 0) + 1) / 4294967297;
  }
  return (frame, mix) => {
    if (earth?.enabled) {
      const time = frame / rate;
      const wobble = 0.5 * Math.sin(TAU * earth.movement * time);
      const phase = TAU * (earth.tectonic_frequency + wobble) * time;
      const sample = 0.5 * earth.pressure * (0.72 * Math.sin(phase) + 0.28 * Math.sin(2 * phase));
      const slot = frame % earthDelay.length;
      mix[0] += sample;
      mix[1] += earthDelay[slot];
      earthDelay[slot] = sample;
    }
    if (air?.enabled) {
      const noise = referenceAir
        ? referenceAir.normal()
        : Math.sqrt(-2 * Math.log(uniform())) * Math.cos(TAU * uniform());
      airState = alpha * noise * air.turbulence + (1 - alpha) * airState;
      if (referenceAir && frame % 4096 === 4095) airState = Math.fround(airState);
      const sample = referenceAir
        ? Math.fround(0.5 * Math.fround(Math.fround(airState) * air.intensity))
        : 0.5 * air.intensity * airState;
      mix[0] += sample;
      mix[1] += sample;
    }
  };
}

export function createCatalogEngine(snapshot, initial, rate, masterDrive, variants = []) {
  const { preset, seed } = snapshot.synthesis_constructor;
  const layers = initial.layers.map((layer, i) => ({
    ...layer, catalog: true, duration: preset.duration, live: true,
    smoothGestures: variants.includes("gestures"), boundedGrains: variants.includes("grains"),
    lfoSeed: ((seed + i) ^ 0x7f4a7c15) >>> 0,
    random: createGrainRandom((seed + i) >>> 0),
    formants: layer.formants?.map(bank => retuneSections(bank, initial.sampleRate, rate)),
  }));
  return createPilotEngine(preset, { ...initial, layers }, rate, true, masterDrive);
}

function createPilotEngine(preset, initial, rate, enableTone = true, masterDrive) {
  const standardRate = rate === initial.sampleRate;
  const layers = preset.layers.map((cfg, i) => {
    const layer = initial.layers[i];
    const { bandFilter } = layer;
    return createLayer(cfg, {
      ...layer,
      bandFilter: standardRate || !bandFilter ? bandFilter : (preset.meta.name === "Simple Drone"
        ? butterworth(140, rate, 4)
        : retuneSections(bandFilter, initial.sampleRate, rate)),
    }, rate, enableTone);
  });
  const masterEq = standardRate
    ? initial.masterEq
    : (preset.meta.name === "Simple Drone"
      ? butterworth(preset.master.eq.low_cut_hz, rate, 2, true)
      : retuneSections(initial.masterEq, initial.sampleRate, rate));
  const dcBlock = standardRate
    ? initial.dcBlock
    : butterworth(Math.max(18, rate * 0.0005), rate, 4, true);
  const environment = createEnvironment(preset, initial.seed, rate);
  const dcLeft = environment ? cascade(dcBlock) : null;
  const dcRight = environment ? cascade(dcBlock) : null;
  const global = initial.catalog ? initial.curves : {};
  const frames = rate * preset.duration;
  const masterFilters = environment ? [...masterEq] : [...dcBlock, ...masterEq];
  if (global.master_air_db) masterFilters.push(airShelf(preset.master.eq.air_hz, 0, rate));
  const leftFilter = cascade(masterFilters);
  const rightFilter = cascade(masterFilters);
  const curves = [];
  if (initial.catalog) {
    initial.layers.forEach((layer, i) => {
      for (const [key, table] of Object.entries(layer.curves)) {
        if (!["volume_db", "width", "granular_position"].includes(key)) {
          curves.push({ target: preset.layers[i], key, table });
        }
      }
    });
    if (preset.binaural && initial.curves.binaural_beat_hz) {
      curves.push({ target: preset.binaural, key: "beat_hz", table: initial.curves.binaural_beat_hz });
    }
  }
  let beatPhase = 0;
  const binaural = initial.catalog && preset.binaural?.enabled ? preset.binaural : null;
  let drive = initial.catalog && preset.saturation ? 1 + 3 * preset.saturation : 0;
  let norm = Math.tanh(drive);
  const comp = preset.master.comp;
  const threshold = amplitude(comp.threshold_db);
  const kneeLow = threshold * amplitude(-comp.knee_db / 2);
  const kneeHigh = threshold * amplitude(comp.knee_db / 2);
  const attack = Math.exp(-1000 / (rate * comp.attack_ms));
  const release = Math.exp(-1000 / (rate * comp.release_ms));
  const makeup = amplitude(comp.makeup_db + preset.master.output_gain_db);
  const mix = new Float64Array(2);
  let envelope = 0;
  let frame = 0;

  return {
    setMix(controls, immediate = false) {
      if (!Array.isArray(controls) || controls.length !== layers.length ||
          controls.some(control => typeof control?.muted !== "boolean" ||
            !Number.isFinite(control.volume_db) || control.volume_db < -60 || control.volume_db > 6 ||
            !Number.isFinite(control.pan) || Math.abs(control.pan) > 1 ||
            !Number.isFinite(control.width) || control.width < 0 || control.width > 2 ||
            !["off", "lp", "hp", "lowpass", "bp", "comb", "formant"].includes(control.filter_type) ||
            !Number.isFinite(control.filter_cutoff) || control.filter_cutoff < 20 || control.filter_cutoff > 20000 ||
            !Number.isFinite(control.filter_lfo_rate) || control.filter_lfo_rate < 0 || control.filter_lfo_rate > 5 ||
            !Number.isFinite(control.filter_lfo_depth) || control.filter_lfo_depth < 0 || control.filter_lfo_depth > 1 ||
            !["sine", "triangle", "square", "random"].includes(control.filter_lfo_shape))) return;
      controls.forEach((control, i) => layers[i].setMix(control, immediate));
    },

    render(left, right, peaks) {
      for (let i = 0; i < left.length; i++, frame++) {
        if (frame % 128 === 0) {
          for (const {target, key, table} of curves) target[key] = curveAt(table, frame, frames);
          if (global.master_air_db) {
            masterFilters[masterFilters.length - 1] = airShelf(preset.master.eq.air_hz,
              curveAt(global.master_air_db, frame, frames), rate);
          }
          if (global.saturation) {
            const amount = curveAt(global.saturation, frame, frames);
            drive = amount > 0 ? 1 + 3 * amount : 0;
            norm = Math.tanh(drive);
          }
        }
        mix.fill(0);
        for (let k = 0; k < layers.length; k++) layers[k].render(frame, frame / rate, mix, peaks, k);
        if (masterDrive) {
          masterDrive(mix, drive, norm);
        } else if (drive) {
          mix[0] = Math.tanh(mix[0] * drive) / norm;
          mix[1] = Math.tanh(mix[1] * drive) / norm;
        }
        if (environment) {
          mix[0] = dcLeft(mix[0]);
          mix[1] = dcRight(mix[1]);
          environment(frame, mix);
        }
        const l = leftFilter(mix[0]);
        const r = rightFilter(mix[1]);
        const peak = Math.max(Math.abs(l), Math.abs(r));
        const coefficient = peak > envelope ? attack : release;
        envelope = coefficient * envelope + (1 - coefficient) * peak;
        let gain = makeup;
        if (envelope > threshold) {
          gain *= (threshold / envelope) ** (1 - 1 / comp.ratio);
        } else if (envelope >= kneeLow) {
          const ratio = 1 + (comp.ratio - 1) * (envelope - kneeLow) / (kneeHigh - kneeLow);
          gain *= (threshold / envelope) ** (1 - 1 / ratio);
        }
        if (global.master_output_db) {
          gain *= amplitude(curveAt(global.master_output_db, frame, frames) - preset.master.output_gain_db);
        }
        left[i] = l * gain;
        right[i] = r * gain;
        if (binaural) {
          const t = TAU * frame / rate;
          const beat = global.binaural_beat_hz
            ? curveAt(global.binaural_beat_hz, frame, frames) : binaural.beat_hz;
          if (binaural.method === "carrier" && global.binaural_beat_hz) {
            left[i] += Math.sin(t * binaural.carrier_hz - beatPhase) * binaural.carrier_amplitude;
            right[i] += Math.sin(t * binaural.carrier_hz + beatPhase) * binaural.carrier_amplitude;
            beatPhase = (beatPhase + Math.PI * beat / rate) % TAU;
          } else if (binaural.method === "carrier") {
            left[i] += Math.sin(t * (binaural.carrier_hz - binaural.beat_hz / 2)) * binaural.carrier_amplitude;
            right[i] += Math.sin(t * (binaural.carrier_hz + binaural.beat_hz / 2)) * binaural.carrier_amplitude;
          } else {
            const tremolo = 0.85 + 0.15 * Math.cos(beatPhase);
            beatPhase = (beatPhase + TAU * beat / rate) % TAU;
            left[i] *= tremolo;
            right[i] *= tremolo;
          }
        }
      }
    },
  };
}

export function upsample(signal, kernel) {
  const output = new Float64Array(signal.length * 4);
  const center = (kernel.length - 1) / 2;
  for (let i = 0; i < output.length; i++) {
    for (let k = (i + center) % 4; k < kernel.length; k += 4) {
      const source = (i + center - k) / 4;
      if (source >= 0 && source < signal.length) output[i] += 4 * kernel[k] * signal[source];
    }
  }
  return output;
}

export function saturate(signal, amount, initial, curve, start, frames) {
  const kernel = initial.resampleKernel;
  const up = upsample(signal, kernel);
  const drive = 1 + 3 * amount;
  const norm = Math.tanh(drive);
  for (let i = 0; i < up.length; i++) {
    if (curve) {
      const current = curveAt(curve, start + i / 4, frames);
      const d = 1 + 3 * current;
      if (current > 0) up[i] = Math.tanh(up[i] * d) / Math.tanh(d);
    } else up[i] = Math.tanh(up[i] * drive) / norm;
  }

  // Match SciPy's odd extension and steady-state initialization for SOS filtfilt.
  const pad = 3 * (2 * initial.antialias.length + 1);
  const extended = new Float64Array(up.length + 2 * pad);
  extended.set(up, pad);
  for (let i = 0; i < pad; i++) {
    extended[i] = 2 * up[0] - up[pad - i];
    extended[extended.length - 1 - i] = 2 * up[up.length - 1] - up[up.length - 1 - pad + i];
  }
  const forward = cascade(initial.antialias, initial.antialiasInitialState, extended[0]);
  for (let i = 0; i < extended.length; i++) extended[i] = forward(extended[i]);
  const backward = cascade(initial.antialias, initial.antialiasInitialState, extended.at(-1));
  for (let i = extended.length - 1; i >= 0; i--) extended[i] = backward(extended[i]);

  const center = (kernel.length - 1) / 2;
  for (let i = 0; i < signal.length; i++) {
    let value = 0;
    for (let k = 0; k < kernel.length; k++) {
      const source = 4 * i + center - k;
      if (source >= 0 && source < up.length) value += kernel[k] * extended[pad + source];
    }
    signal[i] = value;
  }
}

function loudnessGain(left, right, initial) {
  const rate = initial.sampleRate;
  const filterL = cascade(initial.kWeighting);
  const filterR = cascade(initial.kWeighting);
  const sum = new Float64Array(left.length + 1);
  for (let i = 0; i < left.length; i++) {
    sum[i + 1] = sum[i] + filterL(left[i]) ** 2 + filterR(right[i]) ** 2;
  }
  const window = Math.round(0.4 * rate);
  const step = Math.round(0.1 * rate);
  const absoluteGate = 10 ** ((-70 + 0.691) / 10);
  const blocks = [];
  for (let i = 0; i + window <= left.length; i += step) {
    const energy = (sum[i + window] - sum[i]) / window;
    if (energy >= absoluteGate) blocks.push(energy);
  }
  if (!blocks.length) return 1;
  const mean = (values) => values.reduce((total, value) => total + value, 0) / values.length;
  const relativeGate = mean(blocks) / 10;
  const gated = blocks.filter((energy) => energy >= relativeGate);
  return amplitude(Math.min(9, -18 - (-0.691 + 10 * Math.log10(mean(gated)))));
}

export function renderSimpleDroneWav(snapshot, initial) {
  const channels = renderSaturated(snapshot, initial, createSimpleDrone(snapshot, initial, initial.sampleRate, false));
  return encodePilotWav(channels, initial);
}

export function createGlacialPressure(snapshot, initial, rate = initial.sampleRate, enableTone = true) {
  const { preset, seed } = snapshot.synthesis_constructor;
  if (preset.meta.name !== "Glacial Pressure" || seed !== initial.seed || initial.sampleRate !== 22050) {
    throw new Error("This pilot requires the fixed Glacial Pressure snapshot and initial state");
  }
  return createPilotEngine(preset, initial, rate, enableTone);
}

export function renderGlacialPressure(snapshot, initial) {
  return renderSaturated(snapshot, initial, createGlacialPressure(snapshot, initial, initial.sampleRate, false));
}

export function prepareTremorState(snapshot, initial, tables, rate = initial.sampleRate) {
  const { preset } = snapshot.synthesis_constructor;
  let index = 0;
  const layers = preset.layers.map((cfg, i) => cfg.type === "wavetable"
    ? prepareWavetableLayer(cfg, initial.layers[i], tables[index++], rate)
    : initial.layers[i]);
  return { ...initial, layers };
}

export function createTremorCartography(snapshot, initial, rate = initial.sampleRate, enableTone = true) {
  const { preset, seed } = snapshot.synthesis_constructor;
  if (preset.meta.name !== "Tremor Cartography" || seed !== initial.seed || initial.sampleRate !== 22050) {
    throw new Error("This pilot requires the fixed Tremor Cartography snapshot and initial state");
  }
  return createPilotEngine(preset, initial, rate, enableTone);
}

export function renderTremorCartography(snapshot, initial, tables) {
  const state = prepareTremorState(snapshot, initial, tables);
  return renderSaturated(snapshot, state, createTremorCartography(snapshot, state, state.sampleRate, false));
}

export function prepareGrainState(snapshot, initial, samples) {
  const { preset } = snapshot.synthesis_constructor;
  const sourceRate = initial.sampleRate;
  let sampleIndex = 0;
  const layers = preset.layers.map((cfg, i) => {
    const layer = initial.layers[i];
    if (cfg.type !== "granular") return layer;
    const decoded = samples[sampleIndex++];
    if (!initial.catalog && decoded.length !== layer.sourceFrames) {
      throw new Error(`Unexpected decoded length for ${cfg.name}: ${decoded.length} frames`);
    }
    const lowpass = cascade(butterworth(6000, sourceRate, 2));
    return { ...layer, source: Float64Array.from(decoded, value => lowpass(value)), sourceRate };
  });
  return { ...initial, layers };
}

export function createGrainCloud(snapshot, initial, rate = initial.sampleRate, live = true, enableTone = true) {
  const { preset, seed } = snapshot.synthesis_constructor;
  if (preset.meta.name !== "Grain Cloud" || seed !== initial.seed || initial.sampleRate !== 22050) {
    throw new Error("This pilot requires the fixed Grain Cloud snapshot and initial state");
  }
  const random = createGrainRandom(seed);
  const layers = initial.layers.map((layer, i) => preset.layers[i].type === "granular"
    ? { ...layer, random, duration: preset.duration, live }
    : layer);
  return createPilotEngine(preset, { ...initial, layers }, rate, enableTone);
}

export function renderGrainCloud(snapshot, initial, samples) {
  const state = prepareGrainState(snapshot, initial, samples);
  return renderSaturated(snapshot, state, createGrainCloud(snapshot, state, state.sampleRate, false, false));
}

export function createBreathingCathedral(snapshot, initial, rate = initial.sampleRate, enableTone = true) {
  const { preset, seed } = snapshot.synthesis_constructor;
  if (preset.meta.name !== "Breathing Cathedral" || seed !== initial.seed || initial.sampleRate !== 22050) {
    throw new Error("This pilot requires the fixed Breathing Cathedral snapshot and initial state");
  }
  return createPilotEngine(preset, initial, rate, enableTone);
}

export function renderBreathingCathedral(snapshot, initial) {
  return renderSaturated(snapshot, initial, createBreathingCathedral(snapshot, initial, initial.sampleRate, false));
}

function renderSaturated(snapshot, initial, engine) {
  const rate = initial.sampleRate;
  const frames = Math.round(snapshot.request.params.duration * rate);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  engine.render(left, right);
  const saturation = snapshot.resolved_export_preset.saturation;
  saturate(left, saturation, initial);
  saturate(right, saturation, initial);
  return [left, right];
}

export function encodePilotWav([left, right], initial) {
  const rate = initial.sampleRate;
  const frames = left.length;
  let truePeak = 0;
  for (const channel of [left, right]) {
    for (const sample of upsample(channel, initial.resampleKernel)) {
      truePeak = Math.max(truePeak, Math.abs(sample));
    }
  }
  const gain = Math.min(loudnessGain(left, right, initial), amplitude(-1) / truePeak);
  const data = new ArrayBuffer(44 + frames * 4);
  new Uint8Array(data).set(new Uint8Array(wavHeader(frames, rate)));
  const wav = new DataView(data);
  for (let i = 0; i < frames; i++) {
    wav.setInt16(44 + i * 4, Math.floor(left[i] * gain * 32768), true);
    wav.setInt16(46 + i * 4, Math.floor(right[i] * gain * 32768), true);
  }
  return data;
}

export function wavHeader(frames, rate, bits = 16) {
  const stride = bits / 4;
  if (!Number.isSafeInteger(frames) || frames < 1 || frames * stride + 36 > 0xffffffff) {
    throw new RangeError("Invalid RIFF duration");
  }
  const data = new ArrayBuffer(44);
  const wav = new DataView(data);
  function tag(offset, value) {
    for (let i = 0; i < value.length; i++) wav.setUint8(offset + i, value.charCodeAt(i));
  }
  tag(0, "RIFF");
  wav.setUint32(4, 36 + frames * stride, true);
  tag(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 2, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * stride, true);
  wav.setUint16(32, stride, true);
  wav.setUint16(34, bits, true);
  tag(36, "data");
  wav.setUint32(40, frames * stride, true);
  return data;
}
