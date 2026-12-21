import { globalEffects } from "./effects.mjs";
import { assetUrl } from "./asset-url.mjs";
import { prepareCatalog } from "./catalog.mjs";
import { dampLateImpulse, lanternBrightness } from "./dsp-trials.mjs";
import { blocks, timeline } from "./journey.mjs";
import { createBassPreservingDrive, createOversampledDrive } from "./live-drive.mjs";
import { matchImpulseRate, prepareLiveImpulse } from "./playback.mjs";
import { createCatalogEngine, wavHeader } from "./simple-drone.mjs";
import { convolver, loudnessMeter } from "./standard-export.mjs";

export const rate = 48000;
const seed = 42517;
const block = 16384;
const base = new URL("../", import.meta.url);
const staticCatalog = await fetch(new URL("data/presets.json", base)).then(response =>
  response.ok && response.headers.get("content-type")?.includes("json") ? response.json() : null);
if (staticCatalog) globalThis.MANTICE_STATIC_BASE = base.href;

export const trials = [
  {id:"gesture-fm", title:"Harmonic Lantern · Brightness sweep", mode:"gestures", name:"Harmonic Lantern", hint:"Listen for little resets or bumps as the overtones open and close."},
  {id:"gesture-grains", title:"Tidal Glass · Motion sweep", mode:"gestures", name:"Tidal Glass", hint:"Follow the texture through a fast back-and-forth sweep. Listen for interruptions."},
  {id:"drive-reese", title:"Reese Protocol · High drive", mode:"drive", name:"Reese Protocol", hint:"Listen for a distinct bass note under the driven upper texture."},
  {id:"drive-glacial", title:"Glacial Pressure · High drive", mode:"drive", name:"Glacial Pressure", hint:"Compare the weight of the low end and the grain of the distorted mids."},
  {id:"decay-cathedral-full", title:"Breathing Cathedral · Full mix", mode:"reverb", name:"Breathing Cathedral", hint:"Listen as the source stops. Does the brightness fade without the space collapsing?"},
  {id:"decay-cathedral-wet", title:"Breathing Cathedral · Wet only", mode:"reverb", name:"Breathing Cathedral", wet:true, hint:"The dry source is muted. Listen to the high frequencies late in the tail."},
  {id:"decay-copper-full", title:"Copper Room · Full mix", mode:"reverb", name:"Copper Room", hint:"Listen to the plate around the metallic edge after the source stops."},
  {id:"decay-copper-wet", title:"Copper Room · Wet only", mode:"reverb", name:"Copper Room", wet:true, hint:"Focus on the decay of the metallic reflections."},
  {id:"granular-tidal", title:"Tidal Glass · Bounded drift", mode:"grains", name:"Tidal Glass", hint:"Compare how far the glass wanders from its starting texture at the same Motion setting."},
  {id:"journey-crossings", title:"Night Crossing · Both crossfades", mode:"journey", hint:"Listen to the low D across each transition. The two excerpts play with a short gap."},
];

async function fetchFile(url, type) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`Could not load comparison data (HTTP ${response.status})`);
  return response[type]();
}

const catalog = staticCatalog || await fetchFile(new URL("api/presets", base), "json");
const assetsByName = new Map();
const stereo = frames => [new Float32Array(frames), new Float32Array(frames)];
const mixFor = layers => layers.map(layer => ({
  ...layer,
  muted: Boolean(layer.muted),
  pan: layer.pan ?? 0, width: layer.width ?? 1, volume_db: layer.volume_db ?? 0,
}));

async function presetData(name) {
  const entry = catalog.find(preset => preset.name === name && preset.source === "official");
  if (!entry) throw Error("Missing factory preset " + name);
  return staticCatalog
    ? fetchFile(new URL("data/preset/" + entry.path.replace(/\.yaml$/, ".json"), base), "json")
    : fetchFile(new URL("api/preset/load?path=" + encodeURIComponent(entry.path), base), "json");
}

async function assets(name) {
  if (!assetsByName.has(name)) assetsByName.set(name, (async () => {
    const {browser_live: config, params} = await presetData(name);
    const prepared = await prepareCatalog(config, seed, rate);
    const reverb = config.preset.reverb;
    let impulse;
    if (reverb?.enabled) {
      const wav = await fetchFile(assetUrl("/api/browser-audio/impulse/" + reverb.space), "arrayBuffer");
      const ir = await matchImpulseRate({sampleRate:rate}, await prepareLiveImpulse(wav, reverb.decay_trim));
      impulse = [ir.getChannelData(0), ir.getChannelData(ir.numberOfChannels - 1)];
    }
    return {...prepared, params, impulse, mix:mixFor(params.layers)};
  })().catch(error => {
    assetsByName.delete(name);
    throw error;
  }));
  return assetsByName.get(name);
}

function engineFor(asset, trial, overrides = {}, layerChange) {
  const preset = structuredClone(asset.snapshot.synthesis_constructor.preset);
  Object.assign(preset, overrides);
  if (layerChange) Object.assign(preset.layers[layerChange.index], layerChange.values);
  const snapshot = {synthesis_constructor:{preset, seed}};
  const drive = preset.saturation || asset.state.curves.saturation
    ? (trial === "drive" ? createBassPreservingDrive(rate) : createOversampledDrive()) : null;
  const engine = createCatalogEngine(snapshot, asset.state, rate, drive, trial ? [trial] : []);
  engine.setMix(layerChange ? asset.mix.map((layer, i) => i === layerChange.index ? {...layer, ...layerChange.values} : layer) : asset.mix, true);
  return engine;
}

function renderSweep(asset, candidate, name) {
  const grain = name === "Tidal Glass";
  const index = 1;
  const hop = rate / 4;
  const output = stereo(14 * rate);
  let current = null, last = null;
  const smooth = candidate && engineFor(asset, "gestures");
  for (let offset = 0; offset < output[0].length; offset += hop) {
    const t = offset / rate;
    const value = t < 2 ? 0.18 : 0.55 - 0.42 * Math.cos((t - 2) * Math.PI / 1.65);
    const values = grain ? {position_chaos:0.6 * value, scatter:0.06 + 0.6 * value} : lanternBrightness(value);
    const target = output.map(channel => channel.subarray(offset, offset + hop));
    if (smooth) {
      const mix = asset.mix.map((layer, i) => i === index ? {...layer, ...values} : layer);
      smooth.setMix(mix);
      smooth.render(...target);
    } else {
      const previous = current;
      if (value !== last) current = engineFor(asset, null, {}, {index, values});
      current.render(...target);
      if (previous && previous !== current) {
        const fade = Math.round(0.05 * rate);
        const old = stereo(fade);
        previous.render(...old);
        for (let c = 0; c < 2; c++) {
          for (let i = 0; i < fade; i++) target[c][i] = old[c][i] + (target[c][i] - old[c][i]) * i / fade;
        }
      }
    }
    last = value;
  }
  return output;
}

function renderReverb(asset, candidate, wetOnly) {
  const source = stereo(12 * rate);
  const burst = 4 * rate;
  engineFor(asset, null).render(...source.map(channel => channel.subarray(0, burst)));
  const fade = Math.round(0.07 * rate);
  for (const channel of source) for (let i = 0; i < fade; i++) channel[burst - fade + i] *= 1 - i / fade;
  const preset = asset.snapshot.synthesis_constructor.preset;
  const post = globalEffects(preset, rate, asset.state.curves.shimmer_wet);
  if (post) for (let c = 0; c < 2; c++) {
    for (let i = 0; i < source[c].length; i++) source[c][i] = post[c](source[c][i]);
  }
  const {mix} = preset.reverb;
  const wetScale = asset.state.liveReverbRmsGain ?? 0.04;
  return source.map((channel, c) => {
    const impulse = candidate ? dampLateImpulse(asset.impulse[c], rate) : asset.impulse[c];
    const apply = convolver(impulse, block);
    const output = new Float32Array(channel.length);
    for (let offset = 0; offset < output.length; offset += block) {
      const padded = new Float32Array(block);
      padded.set(channel.subarray(offset, offset + block));
      const wet = apply(padded);
      for (let i = 0; i < Math.min(block, output.length - offset); i++) {
        output[offset + i] = wetOnly ? wet[i] : (1 - mix) * padded[i] + mix * wetScale * wet[i];
      }
    }
    return output;
  });
}

async function renderJourney(candidate) {
  const scenes = await Promise.all(["Slow Beating Study", "Tidal Glass", "Copper Room"].map(assets));
  const {spans} = timeline([{hold_s:18,morph_s:9}, {hold_s:18,morph_s:12}, {hold_s:24,morph_s:0}], "none", rate);
  const excerpts = [[15, 30], [42, 60]];
  const output = stereo(34 * rate);
  let offset = 0;
  for (const channels of blocks({assets:scenes, spans, frames:60 * rate, rate, bassAware:candidate})) {
    let destination = 0;
    for (const [start, end] of excerpts) {
      const first = Math.max(start * rate, offset), last = Math.min(end * rate, offset + channels[0].length);
      if (first < last) {
        for (let c = 0; c < 2; c++) {
          for (let i = first; i < last; i++) {
            const edge = Math.min(1, (i - start * rate) / (rate * 0.10), (end * rate - i) / (rate * 0.10));
            output[c][destination + i - start * rate] = channels[c][i - offset] * edge;
          }
        }
      }
      destination += (end - start + 1) * rate;
    }
    offset += channels[0].length;
  }
  return output;
}

async function render(trial, candidate) {
  if (trial.mode === "journey") return renderJourney(candidate);
  const asset = await assets(trial.name);
  if (trial.mode === "gestures") return renderSweep(asset, candidate, trial.name);
  if (trial.mode === "reverb") return renderReverb(asset, candidate, trial.wet);
  const output = stereo(14 * rate);
  const overrides = trial.mode === "drive" ? {saturation:0.9} : {};
  engineFor(asset, candidate ? trial.mode : null, overrides).render(...output);
  return output;
}

function measure(channels) {
  const meter = loudnessMeter(rate);
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      if (!Number.isFinite(channel[i])) throw Error("Nonfinite comparison sample");
      const fade = Math.min(1, i / (rate * 0.025), (channel.length - 1 - i) / (rate * 0.025));
      channel[i] *= fade;
      peak = Math.max(peak, Math.abs(channel[i]));
    }
  }
  meter.add(...channels);
  const gain = meter.gain(Infinity);
  return {peak, gain, lufs:-18 - 20 * Math.log10(gain)};
}

function wav(channels, gain) {
  const pcm = new Int16Array(channels[0].length * 2);
  for (let i = 0; i < channels[0].length; i++) {
    pcm[2 * i] = Math.round(channels[0][i] * gain * 32767);
    pcm[2 * i + 1] = Math.round(channels[1][i] * gain * 32767);
  }
  return new Blob([wavHeader(channels[0].length, rate), pcm], {type:"audio/wav"});
}

export async function renderPair(id) {
  const trial = trials.find(row => row.id === id);
  if (!trial) throw Error("Unknown comparison");
  const pair = [await render(trial, false), await render(trial, true)];
  const levels = pair.map(measure);
  const peak = Math.max(...levels.map(({peak, gain}) => peak * gain));
  const adjustment = Math.min(1, 0.89 / Math.max(peak, 1e-8));
  return {
    blobs: pair.map((channels, i) => wav(channels, levels[i].gain * adjustment)),
    stats: {seed, rate, seconds:pair[0][0].length / rate,
      lufs:-18 + 20 * Math.log10(adjustment),
      peaks:levels.map(level => level.peak * level.gain * adjustment),
      sourceLufs:levels.map(level => level.lufs)},
  };
}
