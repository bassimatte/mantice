import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { convolver, exportStandard } from "./engine/static/browser-audio/standard-export.mjs";
import { filters } from "./engine/static/browser-audio/export-filters.mjs";
import { createBassPreservingDrive, createOversampledDrive } from "./engine/static/browser-audio/live-drive.mjs";
import { createBassFadeCompensation, createBoundedGrainScan, createGestureSlew, dampLateImpulse, resolveDspVariants } from "./engine/static/browser-audio/dsp-trials.mjs";
import { createCatalogEngine, encodePilotWav, saturate, wavHeader } from "./engine/static/browser-audio/simple-drone.mjs";

const fixture = name => JSON.parse(readFileSync(new URL(
  "./documentation/browser_audio_reference/" + name + ".json", import.meta.url), "utf8"));

test("standard filters match the reference and the WAV header rejects RIFF overflow", () => {
  const initial = fixture("glacial-pressure-initial-state");
  for (const [key, values] of Object.entries(filters)) assert.deepEqual(values, initial[key]);
  const max = Math.floor((0xffffffff - 36) / 4);
  assert.equal(new DataView(wavHeader(max, 22050)).getUint32(40, true), max * 4);
  assert.throws(() => wavHeader(max + 1, 22050), RangeError);
});

test("partitioned reverb matches direct convolution including partial blocks", () => {
  const input = Float32Array.from({ length: 243 }, (_, i) => Math.sin(i * 0.21));
  const ir = Float32Array.from({ length: 86 }, (_, i) => Math.cos(i * 0.17) / (i + 1));
  const run = convolver(ir, 32);
  for (let i = 0; i < input.length; i += 32) {
    const output = run(input.subarray(i, i + 32));
    for (let j = 0; j < output.length; j++) {
      let expected = 0;
      for (let k = 0; k < ir.length && k <= i + j; k++) expected += ir[k] * input[i + j - k];
      assert.ok(Math.abs(output[j] - Math.fround(expected)) < 1e-12);
    }
  }
});

test("chunked saturation, loudness and peak processing match a contiguous stereo render", async () => {
  const snapshot = fixture("simple-drone");
  const preset = snapshot.synthesis_constructor.preset;
  const state = {...fixture("simple-drone-initial-state"), catalog: true, curves: {}};
  state.layers.forEach(layer => { layer.curves = {}; });
  const frames = 2 * 65536 + 3;
  preset.duration = frames / state.sampleRate;
  preset.saturation = 0.35;
  const result = await exportStandard({snapshot: structuredClone(snapshot), state: structuredClone(state),
    balanced: true}, () => {});
  const amount = preset.saturation;
  preset.saturation = 0;
  const engine = createCatalogEngine(snapshot, state, state.sampleRate);
  const channels = [new Float32Array(frames), new Float32Array(frames)];
  engine.render(...channels);
  channels.forEach(channel => saturate(channel, amount, filters));
  const reference = new Int16Array(encodePilotWav(channels, state), 44);
  const actual = new Int16Array(await result.arrayBuffer(), 44);
  assert.equal(actual.length, reference.length);
  for (let i = 0; i < actual.length; i++) {
    assert.ok(Math.abs(reference[i] - actual[i]) <= 1, 'PCM mismatch at sample ' + i);
  }
});

import { distortion, globalEffects, phaser } from "./engine/static/browser-audio/effects.mjs";

for (const rate of [22050, 44100, 48000]) {
  test("stereo effects at " + rate + " Hz change audio without channel leakage", () => {
    assert.equal(globalEffects({flanger:{wet:0}, shimmer:{wet:0}}, rate), null);
    const processors = [
      ...["soft", "hard"].map(distortion_type => distortion({distortion_type, distortion_drive:0.7}, rate)),
      phaser({phaser_stages:12, phaser_wet:0.7, phaser_rate:2, phaser_center_hz:800,
        phaser_depth:1, phaser_feedback:-0.95}, rate),
      globalEffects({flanger:{rate:2, depth:1, feedback:0.8, wet:0.5}}, rate),
      globalEffects({shimmer:{wet:1, pitch_semitones:12, feedback:0}}, rate),
    ];
    for (const [left, right] of processors) {
      let difference = 0, power = 0, crossings = 0, previous = 0;
      for (let i = 0; i < rate * 2; i++) {
        const input = Math.sin(2 * Math.PI * 220 * i / rate);
        const sample = left(input, i / rate);
        assert.equal(right(0, i / rate), 0);
        if (i >= rate) {
          if (previous < 0 && sample >= 0) crossings++;
          difference += (sample - input) ** 2;
          power += sample ** 2;
        }
        previous = sample;
      }
      assert.ok(difference > 1 && power > 1 && Number.isFinite(power));
      if (left === processors.at(-1)[0]) assert.ok(Math.abs(crossings - 440) < 6, crossings);
    }
  });
}

import { automation } from "./engine/static/browser-audio/catalog.mjs";
import { curveAt } from "./engine/static/browser-audio/effects.mjs";

test("walks are seeded, bounded and held beyond the preset duration", () => {
  const walk = seed => automation({shimmer_wet:{
    enabled:true, mode:"random_walk", center:0, depth:0.6, speed:"fast",
  }}, seed, {shimmer_wet:[0,1]}).shimmer_wet;
  const table = walk(42);
  assert.deepEqual(table, walk(42));
  assert.notDeepEqual(table, walk(41));
  assert.ok(table.every(x => x >= 0 && x <= 1));
  assert.ok(table.some(x => x > 0.1));
  assert.equal(curveAt(table, 8000, 1000), table.at(-1));
});

test("partial breakpoints, legacy curves and filter rate aliases", () => {
  const curves = automation({
    volume_db:{enabled:true, breakpoints:[{t:0.2,value:-40}, {t:0.5,value:0}, {t:0.7,value:-20}]},
    lfo_rate:{enabled:true, start:1, end:5, shape:"exp"},
    width:{enabled:false},
  }, 0);
  assert.equal(curveAt(curves.volume_db, 0, 100), -40);
  assert.ok(curveAt(curves.volume_db, 50, 100) > -0.1);
  assert.equal(curveAt(curves.volume_db, 90, 100), -20);
  assert.equal(curveAt(curves.filter_lfo_rate, 100, 100), 5);
  assert.ok(curveAt(curves.filter_lfo_rate, 50, 100) < 3);
  assert.equal(curves.width, undefined);
});

test("trial smoothing preserves the initial value and defers to automation", () => {
  const layer = {type:"fm", fm_index:0.1, filter_type:"lp", filter_cutoff:200, automation:{filter_cutoff:{enabled:true}}};
  const slew = createGestureSlew(layer, 48000);
  slew.set({fm_index:2, filter_cutoff:6000});
  assert.equal(layer.fm_index, 0.1);
  slew.step();
  assert.ok(layer.fm_index > 0.1 && layer.fm_index < 0.11);
  for (let i = 0; i < 10000; i++) slew.step();
  assert.ok(layer.fm_index > 1.99);
  assert.equal(layer.filter_cutoff, 200);
});

test("damping preserves early reflections and reduces late treble", () => {
  const rate = 48000;
  const impulse = Float32Array.from({length:rate}, (_, i) => Math.sin(2 * Math.PI * 8000 * i / rate));
  const result = dampLateImpulse(impulse, rate);
  assert.deepEqual(result.slice(0, 4800), impulse.slice(0, 4800));
  const power = input => input.subarray(38400).reduce((sum, v) => sum + v * v, 0);
  assert.ok(power(result) < 0.25 * power(impulse));
});

test("bounded grain drift is frozen at zero and cannot leave its region", () => {
  const center = 0.44;
  const scan = createBoundedGrainScan(center);
  for (let i = 0; i < 100; i++) assert.equal(scan(center, 0, 2, 0.1), center);
  for (let i = 0; i < 100; i++) {
    const position = scan(center, 0.5, 2, 0.1);
    assert.ok(position >= center && position <= center + 0.16);
  }
  for (let i = 0; i < 100; i++) scan(center, 0, 2, 0.1);
  assert.ok(Math.abs(scan(center, 0, 2, 0.1) - center) < 1e-6);
});

test("drive alternatives share a bypass delay and Journey correction stays bounded", () => {
  const stock = createOversampledDrive(), split = createBassPreservingDrive(48000);
  let largestError = 0;
  for (let i = 0; i < 4800; i++) {
    const signal = Math.sin(i * 2 * Math.PI * 70 / 48000);
    const a = [signal, 0], b = [signal, 0];
    stock(a, 0, 1);
    split(b, 0, 1);
    assert.equal(b[1], 0);
    if (i > 1200) largestError = Math.max(largestError, Math.abs(b[0] - a[0]));
  }
  assert.ok(largestError < 0.002, "split delay must align with the stock oversampling path");
  const compensate = createBassFadeCompensation(48000);
  assert.equal(compensate(1, 1, 0.2, 0), 0);
  for (let i = 0; i < 24000; i++) compensate(1, 1, 0.2, 1);
  const correction = compensate(1, 1, 0.2, 1);
  assert.ok(correction > 0.2 && correction <= 0.42);
});


test("the dev DSP profile combines the candidates while comparison overrides stay isolated", () => {
  assert.deepEqual(resolveDspVariants(null, "combined"), ["gestures", "drive", "reverb", "grains", "journey"]);
  assert.deepEqual(resolveDspVariants("stock", "combined"), []);
  assert.deepEqual(resolveDspVariants("drive", "combined"), ["drive"]);
  assert.deepEqual(resolveDspVariants(null), []);
});

import { createWavetableOscillator } from "./engine/static/browser-audio/wavetable-pilot.mjs";

test("Random filter motion follows the seed and Fall changes the elevation", () => {
  function render(shape, motion, seed = 321) {
    const snapshot = fixture("simple-drone");
    const state = {...fixture("simple-drone-initial-state"), catalog:true, curves:{}};
    state.layers.forEach(layer => { layer.curves = {}; });
    snapshot.synthesis_constructor.seed = seed;
    for (const layer of snapshot.synthesis_constructor.preset.layers) {
      Object.assign(layer, {filter_type:"lp", filter_cutoff:140, filter_lfo_depth:1,
        filter_lfo_rate:5, filter_lfo_shape:shape, elevation_motion:motion,
        elevation_range:120, elevation_speed:0.5});
    }
    const audio = new Float32Array(24000);
    createCatalogEngine(snapshot, state, 48000, undefined, ["gestures"]).render(audio, new Float32Array(audio.length));
    assert.ok(audio.every(Number.isFinite) && audio.some(x => Math.abs(x) > 1e-6));
    return audio;
  }
  const random = render("random", "static");
  assert.deepEqual(random, render("random", "static"));
  for (const other of [render("random", "static", 322), render("sine", "static"), render("random", "fall")]) {
    assert.ok(random.some((x,i) => Math.abs(x-other[i]) > 1e-5));
  }
});

test("Static wavetable holds the chosen frame even at the upper endpoint", () => {
  const initial = {frameCount:3, scanSeed:42, catalog:true,
    voices:[{harmonics:1, frequency:1, phase:0, left:1, right:1}],
    tables:new Map([[1, Float32Array.from([0,0,0,0,1,1,1,1,2,2,2,2])]])};
  for (const position of [0.5, 1]) {
    const next = createWavetableOscillator({wavetable_frame_size:4, volume_db:0,
      wavetable_scan_start:0.5, wavetable_scan_end:1, wavetable_scan_mode:"static",
      wavetable_position:position, wavetable_scan_rate:20, wavetable_tremor_rate:0,
      wavetable_tremor_amount:0}, initial, 48000);
    const pair = [0,0];
    for (let i=0; i<5000; i++) {
      next(pair);
      assert.equal(pair[0], position * 2);
    }
  }
});
