import { prepareCatalog } from "./catalog.mjs";
import { prepareLiveImpulse, matchImpulseRate } from "./playback.mjs";
import { timeline } from "./journey.mjs";

// Only attach curves that the journey engine can actually vary. All other
// edited parameters still go through the ordinary custom preset validator.
export function stepAutomation(params) {
  const base = structuredClone(params);
  function extract(target, ranges) {
    const curves = {};
    for (const [key, curve] of Object.entries(target.automation || {})) {
      if (!curve.enabled) continue;
      if (!Object.hasOwn(ranges, key)) throw Error("Unsupported journey automation");
      const [min, max] = ranges[key];
      const valid = value => Number.isFinite(value) && value >= min && value <= max;
      if (curve.mode === "random_walk") {
        if (!valid(curve.center) || !Number.isFinite(curve.depth) || curve.depth < 0 ||
            curve.depth > Math.min(curve.center - min, max - curve.center) ||
            !["slow", "med", "fast"].includes(curve.speed)) throw Error("Invalid walk");
      } else {
        const points = curve.breakpoints;
        if (!Array.isArray(points) || points.length < 2 || points.length > 1024 ||
            points[0].t !== 0 || points.at(-1).t !== 1 ||
            points.some((p, i) => !valid(p.value) || !Number.isFinite(p.t) ||
              (i && p.t <= points[i-1].t))) throw Error("Invalid journey breakpoints");
      }
      curves[key] = curve;
    }
    target.automation = {};
    return curves;
  }
  const global = extract(base, {reverb_mix:[0,1], binaural_beat_hz:[0.5,40]});
  const layers = base.layers.map(layer => extract(layer, {
    volume_db:[-60,6], width:[0,2], fm_index:[0,5], filter_cutoff:[40,8000], lfo_rate:[0.01,4],
  }));
  return {base, apply(config) {
    const result = structuredClone(config);
    result.preset.automation = global;
    result.preset.layers.forEach((layer, i) => { layer.automation = layers[i]; });
    return result;
  }};
}

async function impulseFor(reverb, sampleRate, signal) {
  const response = await fetch("/api/browser-audio/impulse/" + reverb.space, {signal});
  if (!response.ok) throw Error("Missing journey impulse");
  const buffer = await prepareLiveImpulse(await response.arrayBuffer(), reverb.decay_trim);
  const ir = await matchImpulseRate({sampleRate}, buffer);
  return [ir.getChannelData(0), ir.getChannelData(ir.numberOfChannels - 1)];
}

// Live and exported audio consume the same frames. Pace live synthesis by
// completed AudioBufferSources so suspended tabs cannot accumulate a full render.
export async function runJourney(payload, resolveStep, signal, callbacks, context, output) {
  const rate = context?.sampleRate ?? 48000;
  const {spans, frames} = timeline(payload.steps, payload.loop, rate);
  const assets = [], impulses = new Map();
  for (const step of payload.steps) {
    signal.throwIfAborted();
    const {config, mix} = await resolveStep(step);
    if (!config) throw Error("Unsupported journey step");
    const {snapshot, state, reverb} = await prepareCatalog(config, payload.seed, rate);
    let impulse = null;
    if (reverb?.enabled) {
      const key = JSON.stringify([reverb.space, reverb.decay_trim]);
      if (!impulses.has(key)) impulses.set(key, await impulseFor(reverb, rate, signal));
      impulse = impulses.get(key);
    }
    assets.push({snapshot, state, mix, impulse});
  }
  signal.throwIfAborted();
  const worker = new Worker(new URL("./journey-worker.mjs", import.meta.url), {type: "module"});
  let abort, timer;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, {once:true});
      worker.onerror = event => reject(Error(event.message || "Journey worker failed"));
      worker.onmessageerror = () => reject(Error("Unreadable journey block"));
      let position = 0, queued = 0, origin, step = -1;
      const limit = payload.preview ? Math.min(frames, 60 * rate) : frames;
      function highlight() {
        const now = (context.currentTime - origin) * rate;
        while (step + 1 < spans.length && spans[step + 1].full <= now) {
          callbacks.step(spans[++step].index);
        }
      }
      function schedule(channels) {
        const length = Math.min(channels[0].length, limit - position);
        const source = context.createBufferSource();
        const buffer = context.createBuffer(2, length, rate);
        channels.forEach((samples, i) => buffer.copyToChannel(samples.subarray(0, length), i));
        source.buffer = buffer;
        source.connect(output);
        if (!position) {
          origin = context.currentTime + 0.35;
          timer = setInterval(highlight, 50);
          callbacks.started();
        }
        if (origin + position / rate < context.currentTime) throw Error("Journey buffer underrun");
        source.start(origin + position / rate);
        position += length;
        queued++;
        const final = position === limit;
        source.onended = () => {
          source.disconnect();
          if (signal.aborted) return;
          if (final) resolve();
          else if (queued-- === 10 && position < limit) worker.postMessage({});
        };
        if (!final && queued < 10) worker.postMessage({});
      }
      worker.onmessage = ({data}) => {
        try {
          if (data.error) reject(Error(data.error));
          else if (data.wav) resolve(data.wav);
          else if (data.channels) schedule(data.channels);
          else if (data.done) reject(Error("Incomplete journey"));
          else callbacks.progress(data.percent);
        } catch (error) { reject(error); }
      };
      worker.postMessage({plan: {assets, spans, frames, rate}, export: !context});
    });
  } finally {
    clearInterval(timer);
    worker.terminate();
    signal.removeEventListener("abort", abort);
  }
}
