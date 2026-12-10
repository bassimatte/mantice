const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const reference = path.join(__dirname, "documentation", "browser_audio_reference");
const read = name => JSON.parse(fs.readFileSync(path.join(reference, name + ".json"), "utf8"));

test("browser seed initialization preserves the five Python voice fixtures", async () => {
  const { initializePilotVoices, initializeWavetablePhases } =
    await import("./engine/static/browser-audio/pilot-seed.mjs");

  for (const slug of [
    "simple-drone", "glacial-pressure", "tremor-cartography", "grain-cloud", "breathing-cathedral",
  ]) {
    const { preset, seed } = read(slug).synthesis_constructor;
    const fixture = read(slug + "-initial-state");
    const generated = initializePilotVoices(preset.layers, seed);
    for (const [index, layer] of preset.layers.entries()) {
      if (layer.type === "granular") continue;
      const expected = fixture.layers[index];
      const checkFields = layer.type === "wavetable" ? ["phase"] : Object.keys(expected.voices[0]);
      const actual = layer.type === "wavetable"
        ? initializeWavetablePhases(layer, expected, seed, index)
        : { voices: generated[index] };
      if (layer.type === "wavetable") assert.equal(actual.scanSeed, expected.scanSeed);
      assert.equal(actual.voices.length, expected.voices.length);
      for (const [voiceIndex, voice] of actual.voices.entries()) {
        for (const field of checkFields) {
          const difference = Math.abs(voice[field] - expected.voices[voiceIndex][field]);
          assert.ok(difference <= 2e-7, `${slug} layer ${index}, voice ${voiceIndex}, ${field}: ${difference}`);
        }
      }
    }
  }
});

test("browser seed generators match the Python and NumPy streams", async () => {
  const { createMt19937, createNumpyPcg64 } =
    await import("./engine/static/browser-audio/seeded-random.mjs");
  const { createGrainRandom } = await import("./engine/static/browser-audio/granular-pilot.mjs");

  const python = createMt19937(42, true);
  assert.equal(python.uniform(), 0.6394267984578837);
  assert.equal(python.uniform(), 0.025010755222666936);
  assert.equal(createNumpyPcg64(0)(), 0.6369616873214543);
  assert.equal(createNumpyPcg64(0xffffffff)(), 0.2519435680449965);

  const numpy = createGrainRandom(41004);
  assert.equal(numpy.uniform(), 0.04320191906595894);
  assert.equal(numpy.uniform(), 0.8813530739920452);
  assert.ok(Math.abs(numpy.normal() - 1.849463044264112) < 1e-14);
});
