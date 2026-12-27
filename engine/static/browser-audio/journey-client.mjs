/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { audioFailure } from "./audio-decode.mjs";
import { dampLateImpulse } from "./dsp-trials.mjs";
import { assetUrl } from "./asset-url.mjs";
import { prepareCatalog } from "./catalog.mjs";
import { prepareLiveImpulse, matchImpulseRate } from "./playback.mjs";
import { timeline } from "./journey.mjs";

// Attach every curve that the catalog engine can vary during a journey step.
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
  const global = extract(base, {
    reverb_mix:[0,1], reverb_decay_trim:[0,1], shimmer_wet:[0,1],
    binaural_beat_hz:[0.5,40], master_air_db:[-12,12], master_output_db:[-60,12],
    saturation:[0,1],
  });
  const layers = base.layers.map(layer => extract(layer, {
    filter_cutoff:[20,20000], fm_index:[0,20], distortion_drive:[0,5], volume_db:[-60,6], width:[0,2],
    chorus_rate:[0.01,20], lfo_rate:[0.01,5], detune_cents:[0,100], granular_position:[0,1],
  }));
  return {base, apply(config) {
    const result = structuredClone(config);
    result.preset.automation = global;
    result.preset.layers.forEach((layer, i) => { layer.automation = layers[i]; });
    return result;
  }};
}

async function impulseFor(reverb, sampleRate, signal) {
  const response = await fetch(assetUrl("/api/browser-audio/impulse/" + reverb.space), {signal});
  if (!response.ok) throw Error("Missing journey impulse");
  const buffer = await prepareLiveImpulse(await response.arrayBuffer(), reverb.decay_trim);
  const ir = await matchImpulseRate({sampleRate}, buffer);
  return [ir.getChannelData(0), ir.getChannelData(ir.numberOfChannels - 1)];
}

// Live and exported audio consume the same frames. Pace live synthesis by
// completed AudioBufferSources so suspended tabs cannot accumulate a full render.
export async function runJourney(payload, resolveStep, signal, callbacks, context, output) {
  const rate = context?.sampleRate ?? 48000;
  const variants = payload.variants ?? [];
  const bassAware = variants.includes("journey");
  const damping = variants.includes("reverb") ? payload.damping : 0;
  const {spans, frames} = timeline(payload.steps, payload.loop, rate);
  signal.throwIfAborted();
  let worker;
  try { worker = new Worker(new URL("./journey-worker.mjs", import.meta.url), {type: "module"}); }
  catch (error) { throw audioFailure(error, "journey_worker"); }
  const impulses = new Map();
  let stopped = false;
  let releaseIntro;
  const intro = context && spans.length > 1 && spans[1].start >= 3 * rate
    ? new Promise(resolve => { releaseIntro = resolve; }) : null;

  async function prepare({config, mix}) {
    const reverb = config.preset.reverb;
    const decayCurve = config.preset.automation?.reverb_decay_trim?.enabled;
    const key = reverb?.enabled && JSON.stringify([reverb.space, reverb.decay_trim, Boolean(decayCurve)]);
    if (key && !impulses.has(key)) {
      impulses.set(key, impulseFor(decayCurve ? {...reverb, decay_trim: 1} : reverb, rate, signal)
        .then(channels => damping ? channels.map(channel => dampLateImpulse(channel, rate, damping)) : channels)
        .catch(error => { throw audioFailure(error, "impulse_load"); }));
    }
    const [{snapshot, state}, impulse] = await Promise.all([
      prepareCatalog(config, payload.seed, rate), key ? impulses.get(key) : null,
    ]);
    return {snapshot, state, mix, impulse};
  }

  async function load() {
    // Check compatibility before playing, but let later samples decode while
    // earlier spans play. Limit concurrent preparations for large sequences.
    const steps = payload.steps;
    const configs = [], assets = [];
    async function batch(task) {
      let next = 0;
      async function lane() {
        while (!stopped && next < steps.length) await task(next++);
      }
      await Promise.all([lane(), lane(), lane()]);
    }
    await batch(async index => {
      try { configs[index] = await resolveStep(steps[index]); }
      catch (error) { throw audioFailure(error, "journey_config"); }
      if (!configs[index].config) throw Error("Unsupported journey step");
    });
    if (stopped) return;
    if (context) worker.postMessage({plan:{assets, spans, frames, rate, bassAware, variants}});
    await batch(async index => {
      // Don't let a later grain resample block the first scheduled audio.
      // Short holds and initial crossfades need both voices immediately.
      if (intro && index > 0) await intro;
      if (stopped) return;
      let asset;
      try { asset = await prepare(configs[index]); }
      catch (error) {
        const failure = audioFailure(error, "journey_asset");
        failure.stepTypes = configs[index].config.preset.layers.map(layer => layer.type);
        throw failure;
      }
      if (stopped) return;
      if (context) worker.postMessage({index, asset});
      else assets[index] = asset;
    });
    if (!context && !stopped) worker.postMessage({plan:{assets, spans, frames, rate, bassAware, variants, format:payload.format, hires:payload.hires}, export:true});
  }
  let abort, timer;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, {once:true});
      const workerFailed = message => reject(audioFailure(Error(message), "journey_worker"));
      worker.onerror = event => workerFailed(event.message || "Journey worker failed");
      worker.onmessageerror = () => workerFailed("Unreadable journey block");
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
          origin = context.currentTime + 0.085;
          timer = setInterval(highlight, 50);
          callbacks.started();
        }
        // A late sample or a suspended tab can exhaust the queue. Resume at
        // the next unplayed frame instead of dropping the rest of the Journey.
        if (origin + position / rate < context.currentTime) {
          origin = context.currentTime + 0.085 - position / rate;
        }
        source.start(origin + position / rate);
        position += length;
        queued++;
        if (releaseIntro && position >= rate * 0.75) {
          releaseIntro();
          releaseIntro = null;
        }
        const final = position === limit;
        source.onended = () => {
          source.disconnect();
          if (stopped || signal.aborted) return;
          if (final) resolve();
          else if (queued-- === 10 && position < limit) worker.postMessage({});
        };
        if (!final && queued < 10) worker.postMessage({});
      }
      worker.onmessage = ({data}) => {
        try {
          if (data.error) workerFailed(data.error);
          else if (data.wav) resolve(data.wav);
          else if (data.channels) schedule(data.channels);
          else if (data.done) workerFailed("Incomplete journey");
          else callbacks.progress(data.percent);
        } catch (error) { reject(audioFailure(error, "journey_schedule")); }
      };
      load().catch(reject);
    });
  } finally {
    stopped = true;
    releaseIntro?.();
    clearInterval(timer);
    worker.terminate();
    signal.removeEventListener("abort", abort);
  }
}
