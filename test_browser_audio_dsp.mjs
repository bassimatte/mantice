import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { convolver, exportStandard } from "./engine/static/browser-audio/standard-export.mjs";
import { filters } from "./engine/static/browser-audio/export-filters.mjs";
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
