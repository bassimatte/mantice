/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { audioFailure } from "./audio-decode.mjs";
import { dampLateImpulse } from "./dsp-trials.mjs";
import { earlyImpulse } from "./effects.mjs";
import { assetUrl } from "./asset-url.mjs";
import { prepareCatalog } from "./catalog.mjs";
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
import { renderConvolvedWav } from "./glacial-pressure.mjs";

const workletUrl = new URL("./simple-drone-worklet.mjs", import.meta.url);

export async function prepareLiveImpulse(wav, trim) {
  const decoder = new OfflineAudioContext(2, 1, 44100);
  const decoded = await decoder.decodeAudioData(wav)
    .catch(error => { throw audioFailure(error, "impulse_decode"); });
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

export function dampLiveImpulse(context, impulse, amount) {
  const damped = context.createBuffer(impulse.numberOfChannels, impulse.length, impulse.sampleRate);
  for (let c = 0; c < impulse.numberOfChannels; c++) {
    damped.copyToChannel(dampLateImpulse(impulse.getChannelData(c), impulse.sampleRate, amount), c);
  }
  return damped;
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
  return render.startRendering().catch(error => { throw audioFailure(error, "impulse_resample"); });
}

export function connectVoice(context, node, output, impulse, reverb, wetRmsGain, curve, duration, decay) {
  if (!impulse) {
    node.connect(output);
    return [];
  }
  const dry = context.createGain();
  const wet = context.createGain();
  const convolver = context.createConvolver();
  dry.gain.value = 1 - reverb.mix;
  const wetScale = wetRmsGain ?? 0.04;
  wet.gain.value = reverb.mix * wetScale;
  if (curve) {
    const start = context.currentTime;
    dry.gain.setValueCurveAtTime(curve.map(mix => 1 - mix), start, duration);
    wet.gain.setValueCurveAtTime(curve.map(mix => mix * wetScale), start, duration);
  }
  convolver.normalize = false;
  convolver.buffer = impulse;
  node.connect(dry).connect(output);
  const effects = [dry, wet, convolver];
  let send = node;
  if (wetRmsGain == null && (reverb.pre_delay_ms || reverb.modulation_depth)) {
    const delay = context.createDelay();
    const depth = context.createGain();
    const oscillator = context.createOscillator();
    depth.gain.value = reverb.modulation_depth * 0.003;
    delay.delayTime.value = reverb.pre_delay_ms / 1000 + depth.gain.value;
    oscillator.frequency.value = 0.2;
    oscillator.connect(depth).connect(delay.delayTime);
    oscillator.start();
    send = node.connect(delay);
    effects.push(delay, depth, oscillator);
  }
  send.connect(convolver);
  if (decay) {
    const short = context.createConvolver();
    const early = context.createGain();
    const full = context.createGain();
    const samples = earlyImpulse(impulse.getChannelData(0), context.sampleRate);
    const buffer = context.createBuffer(impulse.numberOfChannels, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    for (let c = 1; c < impulse.numberOfChannels; c++) {
      buffer.copyToChannel(earlyImpulse(impulse.getChannelData(c), context.sampleRate), c);
    }
    short.normalize = false;
    short.buffer = buffer;
    const start = context.currentTime;
    early.gain.setValueCurveAtTime(decay.map(x => 1 - x), start, duration);
    full.gain.setValueCurveAtTime(decay, start, duration);
    send.connect(short).connect(early).connect(wet);
    convolver.connect(full).connect(wet);
    effects.push(short, early, full);
  } else convolver.connect(wet);
  wet.connect(output);
  return effects;
}

async function fetchAsset(url, format) {
  const response = await fetch(assetUrl(url));
  if (!response.ok) throw new Error(`Browser Audio asset returned HTTP ${response.status}`);
  return response[format]();
}

// A short network interruption should not discard a live reverb edit.
// Share the retry across edits using the same WAV. Never retry decoding.
async function fetchLiveImpulse(space, signal) {
  const url = assetUrl("/api/browser-audio/impulse/" + space);
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    let response;
    try {
      response = await fetch(url, {signal, cache:attempt ? "reload" : "default"});
      if (response.ok) return await response.arrayBuffer();
      throw Error("Impulse request failed");
    } catch (error) {
      const transient = error.name === "TypeError" || response?.status === 408 ||
        [500, 502, 503, 504].includes(response?.status);
      if (attempt || !transient || signal.aborted) {
        throw audioFailure(error, response?.ok ? "impulse_read" : "impulse_fetch");
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
}

const assetsByPreset = new Map();

async function loadPresetAssets(presetId) {
  const { snapshot, initial } = await fetchAsset("/api/browser-audio/preset/" + presetId, "json");
  const reverb = snapshot.resolved_export_preset.reverb;
  let samples = null;
  let tables = null;
  const [impulseWav, state] = await Promise.all([
    reverb?.enabled
      ? fetchAsset("/api/browser-audio/impulse/" + reverb.space, "arrayBuffer")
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
  return { snapshot, initial, state, impulseWav, reverb, samples, tables };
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

// A session owns all active, loading and fading voices. No decoded catalog assets
// survive Stop, and a late worklet callback cannot resurrect a superseded edit.
export function createEditableVoice(context, presetId, destination, callbacks, requestedSeed, {oversampledDrive = false, variants = []} = {}) {
  const downloads = new AbortController();
  let cache = { signal:downloads.signal, module: context.audioWorklet.addModule(workletUrl)
    .catch(error => { throw audioFailure(error, "worklet_load"); }) };
  const voices = new Set();
  let current, pending, seed = requestedSeed;
  const active = slot => voices.has(slot) && callbacks.active();
  function dispose(slot) {
    if (!voices.delete(slot)) return;
    clearTimeout(slot.timer);
    slot.voice?.stop();
    slot.output.disconnect();
  }
  function failed(slot, error, reason) {
    if (!active(slot)) return;
    if (slot === pending && current) {
      pending = null;
      dispose(slot);
      callbacks.editFailed?.(error, reason);
    } else if (slot === pending || slot === current) callbacks.failed(error, reason);
  }
  function ready(slot) {
    if (!active(slot) || pending !== slot) return;
    clearTimeout(slot.timer);
    const previous = current;
    current = slot;
    pending = null;
    seed = slot.voice.seed;
    const now = context.currentTime;
    if (previous) {
      const fade = callbacks.crossfade?.() || 0.05;
      const gain = previous.output.gain;
      if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
      else {
        const level = gain.value;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(level, now);
      }
      previous.output.gain.linearRampToValueAtTime(0, now + fade);
      previous.timer = setTimeout(() => dispose(previous), fade * 1000 + 50);
      slot.output.gain.setValueAtTime(0, now);
      slot.output.gain.linearRampToValueAtTime(1, now + fade);
    }
    cache = slot.cache;
    slot.commit?.();
    callbacks.started();
  }
  async function prepare(slot, config) {
    try {
      slot.voice = await startBrowserVoice(context, presetId, slot.output, {
        active: () => active(slot),
        layerMix: () => slot.mix,
        meters: peaks => { if (active(slot) && current === slot) callbacks.meters?.(peaks); },
        started: () => ready(slot),
        failed: () => failed(slot, undefined, "processor"),
      }, slot.seed, config, slot.cache, oversampledDrive, variants, slot.damping);
      if (!active(slot)) {
        slot.voice?.stop();
        return;
      }
      slot.timer = setTimeout(() => failed(slot, undefined, "timeout"), 2000);
    } catch (error) {
      if (active(slot)) console.warn("Browser Audio update failed", error);
      failed(slot, error);
    }
  }
  return {
    get seed() { return seed; },
    get key() { return current?.key; },
    cancelPending() {
      if (pending && current) {
        dispose(pending);
        pending = null;
      }
    },
    update(plan, commit, nextSeed = seed) {
      if (!plan) return callbacks.failed(undefined, "config");
      if (pending && pending.key !== plan.key) {
        dispose(pending);
        pending = null;
      }
      const slot = pending || current;
      if (slot?.key === plan.key) {
        slot.mix = plan.mix;
        slot.voice?.setMix(plan.mix);
        return;
      }
      const output = context.createGain();
      output.gain.value = current ? 0 : 1;
      output.connect(destination);
      // Decoded tables and samples are indexed by layer in this cache.
      pending = { commit, seed: nextSeed, key: plan.key, mix: plan.mix, output, damping: plan.damping,
        cache: commit ? {module:cache.module, signal:downloads.signal} : cache };
      voices.add(pending);
      void prepare(pending, plan.config);
    },
    stop() { downloads.abort(); for (const slot of voices) dispose(slot); },
  };
}

async function startBrowserVoice(context, presetId, destination, callbacks, requestedSeed, config, cache, oversampledDrive, variants, damping) {
  const [assets] = await Promise.all([
    config ? prepareCatalog(config, requestedSeed ?? config.preset.seed ?? 42, context.sampleRate, cache)
      : getAssets(presetId),
    cache.module,
  ]);
  if (!callbacks.active()) return null;
  if (config && assets.reverb?.enabled) {
    const { space } = assets.reverb;
    const decay_trim = assets.state.curves.reverb_decay_trim ? 1 : assets.reverb.decay_trim;
    if (cache.space !== space || !cache.wav) {
      cache.space = space;
      cache.wav = fetchLiveImpulse(space, cache.signal);
      cache.impulse = null;
    }
    if (!cache.impulse || cache.trim !== decay_trim) {
      cache.trim = decay_trim;
      cache.impulse = cache.wav.then(wav => prepareLiveImpulse(wav.slice(0), decay_trim))
        .then(buffer => matchImpulseRate(context, buffer));
    }
    const pending = cache.impulse;
    try { assets.impulse = await pending; }
    catch (error) {
      if (cache.impulse === pending) cache.wav = cache.impulse = null;
      throw audioFailure(error, "impulse_load");
    }
  }
  const { initial, state, impulseWav, reverb } = assets;
  // decodeAudioData detaches its input. Keep the original for offline resampling.
  if (impulseWav && !assets.impulse) {
    assets.impulse = await prepareLiveImpulse(impulseWav.slice(0), reverb.decay_trim);
  }
  const { impulse } = assets;
  let { snapshot } = assets;
  let decoded = impulse ? await matchImpulseRate(context, impulse) : null;
  if (decoded && variants.includes("reverb") && damping !== 0) decoded = dampLiveImpulse(context, decoded, damping);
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
  let node;
  try {
    node = new AudioWorkletNode(context, "mantice-drone-pilot", {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { snapshot, initial: processorState, volume: 1, layerMix, oversampledDrive, variants },
    });
  } catch (error) { throw audioFailure(error, "worklet_create"); }
  let nodes = [];
  function stop() {
    node.port.postMessage({ type: "dispose" });
    node.port.close();
    node.disconnect();
    for (const effect of nodes) { effect.stop?.(); effect.disconnect(); }
  }
  node.port.onmessage = ({ data }) => {
    if (data.type === "started") callbacks.started();
    if (data.type === "meters") callbacks.meters(data.peaks);
  };
  node.addEventListener("processorerror", callbacks.failed, { once: true });
  try {
    const {shimmer, flanger} = snapshot.synthesis_constructor.preset;
    let output = node;
    if (shimmer?.wet > 0 || state.curves?.shimmer_wet || flanger?.wet > 0) {
      output = new AudioWorkletNode(context, "mantice-post-effects", {
        channelCount: 2, channelCountMode: "explicit", outputChannelCount: [2],
        processorOptions: {shimmer, flanger, duration:config?.preset.duration, curve:state.curves?.shimmer_wet},
      });
      nodes.push(output);
      output.addEventListener("processorerror", callbacks.failed, {once: true});
      node.connect(output);
    }
    nodes.push(...connectVoice(context, output, destination, decoded, reverb, state.liveReverbRmsGain,
      state.curves?.reverb_mix, config?.preset.duration, state.curves?.reverb_decay_trim));
    return {
      stop,
      seed: processorState.seed,
      setMix(controls) { node.port.postMessage({ type: "layer-mix", controls }); },
    };
  } catch (error) {
    stop();
    throw audioFailure(error, "voice_connect");
  }
}

export async function renderBrowserStandardWav(presetId) {
  const assets = await getAssets(presetId);
  if (assets.snapshot.request.params.duration !== 30 || assets.initial.sampleRate !== 22050) {
    throw new Error("Unexpected browser export snapshot");
  }
  return renderSegment(presetId, assets, assets.snapshot);
}

function renderSegment(presetId, assets, snapshot) {
  const { initial, samples, tables, impulseWav } = assets;
  let dry;
  switch (presetId) {
    case "simple-drone":
      return renderSimpleDroneWav(snapshot, initial);
    case "glacial-pressure":
      dry = renderGlacialPressure(snapshot, initial);
      break;
    case "tremor-cartography":
      dry = renderTremorCartography(snapshot, initial, tables);
      break;
    case "grain-cloud":
      dry = renderGrainCloud(snapshot, initial, samples);
      break;
    case "breathing-cathedral":
      dry = renderBreathingCathedral(snapshot, initial);
      break;
    default:
      throw new Error("Unsupported Browser Audio export preset");
  }
  if (!impulseWav?.byteLength) throw new Error("Missing export impulse");
  return renderConvolvedWav(dry, snapshot, initial, impulseWav);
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
    const assets = await getAssets(step.presetId);
    const { request } = assets.snapshot;
    const wav = await renderSegment(step.presetId, assets, {
      ...assets.snapshot, request: { ...request, params: { ...request.params, duration } },
    });
    const decoder = new OfflineAudioContext(2, 1, 22050);
    const buffer = await decoder.decodeAudioData(wav.slice(0));
    firstInitial ??= assets.initial;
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
