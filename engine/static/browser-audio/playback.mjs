import { initializePilotVoices, initializeWavetablePhases } from "./pilot-seed.mjs";
import { decodeGrainSamples } from "./granular-pilot.mjs";
import { prepareGrainState, prepareTremorState } from "./simple-drone.mjs";
import { decodePilotWavetables } from "./wavetable-pilot.mjs";
import {
  renderSimpleDroneWav,
  renderGlacialPressure,
  renderTremorCartography,
  renderGrainCloud,
  renderBreathingCathedral,
  encodePilotWav,
} from "./simple-drone.mjs";
import { renderConvolvedWav, renderGlacialPressureWav } from "./glacial-pressure.mjs";

const workletUrl = new URL("./simple-drone-worklet.mjs", import.meta.url);

export async function prepareLiveImpulse(wav, trim) {
  const decoder = new OfflineAudioContext(2, 1, 44100);
  const decoded = await decoder.decodeAudioData(wav);
  if (!(trim > 0 && trim < 1)) return decoded;
  const frames = Math.floor(decoded.length * trim);
  const buffer = decoder.createBuffer(decoded.numberOfChannels, frames, decoded.sampleRate);
  const fade = Math.floor(frames * 0.1);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    buffer.copyToChannel(decoded.getChannelData(channel).subarray(0, frames), channel);
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < fade; i++) samples[frames - fade + i] *= 1 - i / (fade - 1);
  }
  return buffer;
}

export async function matchImpulseRate(context, impulse) {
  if (impulse.sampleRate === context.sampleRate) return impulse;
  const render = new OfflineAudioContext(
    impulse.numberOfChannels,
    Math.ceil(impulse.duration * context.sampleRate),
    context.sampleRate,
  );
  const source = render.createBufferSource();
  source.buffer = impulse;
  source.connect(render.destination);
  source.start();
  return render.startRendering();
}

export function connectVoice(context, node, output, impulse, reverb, wetRmsGain) {
  if (!impulse) {
    node.connect(output);
    return [];
  }
  const dry = context.createGain();
  const wet = context.createGain();
  const convolver = context.createConvolver();
  dry.gain.value = 1 - reverb.mix;
  wet.gain.value = reverb.mix * wetRmsGain;
  convolver.normalize = false;
  convolver.buffer = impulse;
  node.connect(dry).connect(output);
  node.connect(convolver).connect(wet).connect(output);
  return [dry, wet, convolver];
}

async function fetchAsset(url, format) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Browser Audio asset returned HTTP ${response.status}`);
  return response[format]();
}

const assetsByPreset = new Map();

async function loadPresetAssets(presetId) {
  const { snapshot, initial } = await fetchAsset("/api/browser-audio/preset/" + presetId, "json");
  const reverb = snapshot.resolved_export_preset.reverb;
  let samples = null;
  let tables = null;
  const [impulse, state] = await Promise.all([
    reverb?.enabled
      ? fetchAsset("/api/browser-audio/impulse/" + reverb.space, "arrayBuffer")
        .then(wav => prepareLiveImpulse(wav, reverb.decay_trim))
      : null,
    (async () => {
      if (presetId === "grain-cloud") {
        samples = await decodeGrainSamples(snapshot, import.meta.url);
        return prepareGrainState(snapshot, initial, samples);
      }
      if (presetId === "tremor-cartography") {
        tables = await decodePilotWavetables(snapshot, import.meta.url);
        return { ...prepareTremorState(snapshot, initial, tables), originalSamples: tables };
      }
      return initial;
    })(),
  ]);
  return { snapshot, initial, state, impulse, reverb, samples, tables };
}

function getAssets(presetId) {
  if (!assetsByPreset.has(presetId)) {
    const pending = loadPresetAssets(presetId).catch(error => {
      assetsByPreset.delete(presetId);
      throw error;
    });
    assetsByPreset.set(presetId, pending);
  }
  return assetsByPreset.get(presetId);
}

export async function startBrowserVoice(context, presetId, destination, callbacks, requestedSeed) {
  const [assets] = await Promise.all([
    getAssets(presetId),
    context.audioWorklet.addModule(workletUrl),
  ]);
  if (!callbacks.active()) return null;
  const { initial, state, impulse, reverb } = assets;
  let { snapshot } = assets;
  const decoded = impulse ? await matchImpulseRate(context, impulse) : null;
  if (!callbacks.active()) return null;
  const { originalSamples, ...prepared } = state;
  let processorState = originalSamples && context.sampleRate < initial.sampleRate
    ? prepareTremorState(snapshot, initial, originalSamples, context.sampleRate)
    : prepared;
  if (requestedSeed !== undefined && requestedSeed !== state.seed) {
    const constructor = snapshot.synthesis_constructor;
    const voices = initializePilotVoices(constructor.preset.layers, requestedSeed);
    processorState = {
      ...processorState,
      seed: requestedSeed,
      layers: processorState.layers.map((layer, i) => {
        const cfg = constructor.preset.layers[i];
        if (cfg.type === "wavetable") return initializeWavetablePhases(cfg, layer, requestedSeed, i);
        return voices[i] ? { ...layer, voices: voices[i] } : layer;
      }),
    };
    snapshot = {
      ...snapshot,
      synthesis_constructor: { ...constructor, seed: requestedSeed },
    };
  }
  const layerMix = callbacks.layerMix();
  const node = new AudioWorkletNode(context, "mantice-drone-pilot", {
    numberOfInputs: 0,
    outputChannelCount: [2],
    processorOptions: { snapshot, initial: processorState, volume: 1, layerMix },
  });
  let nodes = [];
  function stop() {
    node.port.postMessage({ type: "dispose" });
    node.port.close();
    node.disconnect();
    for (const effect of nodes) effect.disconnect();
  }
  node.port.onmessage = ({ data }) => {
    if (data.type === "started") callbacks.started();
  };
  node.addEventListener("processorerror", callbacks.failed, { once: true });
  try {
    nodes = connectVoice(context, node, destination, decoded, reverb, state.liveReverbRmsGain);
    return {
      stop,
      seed: processorState.seed,
      setMix(controls) { node.port.postMessage({ type: "layer-mix", controls }); },
    };
  } catch (error) {
    stop();
    throw error;
  }
}

export async function renderBrowserStandardWav(presetId) {
  const assets = await getAssets(presetId);
  const { snapshot, initial, impulse, samples, tables } = assets;
  if (snapshot.request?.params?.duration !== 30 || initial.sampleRate !== 22050) {
    throw new Error("Browser standard export requires the fixed 30-second reference snapshot");
  }
  switch (presetId) {
    case "simple-drone":
      return renderSimpleDroneWav(snapshot, initial);
    case "glacial-pressure":
      return renderGlacialPressureWav(snapshot, initial, await fetchAsset("/api/browser-audio/impulse/cathedral", "arrayBuffer"));
    case "tremor-cartography":
      return encodePilotWav(renderTremorCartography(snapshot, initial, tables), initial);
    case "grain-cloud":
      return encodePilotWav(renderGrainCloud(snapshot, initial, samples), initial);
    case "breathing-cathedral":
      return renderConvolvedWav(
        renderBreathingCathedral(snapshot, initial), snapshot, initial,
        await fetchAsset("/api/browser-audio/impulse/cathedral", "arrayBuffer"),
      );
    default:
      throw new Error(`Unsupported Browser Audio export preset: ${presetId}`);
  }
}

async function renderBrowserJourneySegment(presetId, duration) {
  const assets = await getAssets(presetId);
  const snapshot = {
    ...assets.snapshot,
    request: { ...assets.snapshot.request, params: { ...assets.snapshot.request.params, duration } },
  };
  const { initial, samples, tables } = assets;
  switch (presetId) {
    case "simple-drone":
      return renderSimpleDroneWav(snapshot, initial);
    case "glacial-pressure":
      return renderGlacialPressureWav(snapshot, initial, await fetchAsset("/api/browser-audio/impulse/cathedral", "arrayBuffer"));
    case "tremor-cartography":
      return encodePilotWav(renderTremorCartography(snapshot, initial, tables), initial);
    case "grain-cloud":
      return encodePilotWav(renderGrainCloud(snapshot, initial, samples), initial);
    case "breathing-cathedral":
      return renderConvolvedWav(renderBreathingCathedral(snapshot, initial), snapshot, initial,
        await fetchAsset("/api/browser-audio/impulse/cathedral", "arrayBuffer"));
    default:
      throw new Error(`Unsupported Browser Audio journey preset: ${presetId}`);
  }
}

export async function renderBrowserJourneyWav(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > 20) {
    throw new Error("Browser journey requires 1–20 steps");
  }
  const totalSeconds = steps.reduce((sum, step) => sum + Number(step.hold_s || 0), 0);
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0 || totalSeconds > 600 ||
      steps.some(step => !Number.isFinite(Number(step.hold_s)) || Number(step.hold_s) <= 0 || Number(step.morph_s || 0) !== 0)) {
    throw new Error("Browser journeys require positive holds, no morph overlap, and at most ten minutes");
  }
  const leftParts = [];
  const rightParts = [];
  let firstInitial = null;
  for (const step of steps) {
    const duration = Number(step.hold_s);
    const wav = await renderBrowserJourneySegment(step.presetId, duration);
    const decoder = new OfflineAudioContext(2, 1, 22050);
    const buffer = await decoder.decodeAudioData(wav.slice(0));
    if (!firstInitial) firstInitial = (await getAssets(step.presetId)).initial;
    leftParts.push(buffer.getChannelData(0).slice());
    rightParts.push(buffer.getChannelData(1).slice());
  }
  const frames = leftParts.reduce((sum, part) => sum + part.length, 0);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  let offset = 0;
  for (let i = 0; i < leftParts.length; i++) {
    left.set(leftParts[i], offset);
    right.set(rightParts[i], offset);
    offset += leftParts[i].length;
  }
  return encodePilotWav([left, right], firstInitial);
}
