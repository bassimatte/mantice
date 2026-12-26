/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { prepareLiveImpulse, matchImpulseRate } from "./playback.mjs";
import { assetUrl } from "./asset-url.mjs";
import { prepareCatalog } from "./catalog.mjs";
import { prepareImpulse } from "./glacial-pressure.mjs";
import { filters } from "./export-filters.mjs";

async function loadImpulse(reverb, signal, rate) {
  if (!reverb?.enabled) return null;
  const response = await fetch(assetUrl("/api/browser-audio/impulse/" + reverb.space), {signal});
  if (!response.ok) throw new Error("Missing export impulse");
  if (rate === 48000) {
    const source = await prepareLiveImpulse(await response.arrayBuffer(), reverb.decay_trim);
    const ir = await matchImpulseRate({sampleRate:rate}, source);
    return [ir.getChannelData(0), ir.getChannelData(1)];
  }
  const decoder = new OfflineAudioContext(2, 1, 44100);
  const decoded = await decoder.decodeAudioData(await response.arrayBuffer());
  const context = new OfflineAudioContext(2, 1, 22050);
  const buffer = prepareImpulse(context, decoded, filters.irResampleKernel, reverb.decay_trim);
  return [buffer.getChannelData(0), buffer.getChannelData(1)];
}

export async function renderStandard({ config, mix }, seed, balanced, signal, progress, format = "wav", rate = 22050) {
  signal.throwIfAborted();
  const {reverb, automation} = config.preset;
  const fullTail = reverb && automation?.reverb_decay_trim?.enabled;
  const [{ snapshot, state }, impulse] = await Promise.all([
    prepareCatalog(config, seed, rate),
    loadImpulse(fullTail ? {...reverb, decay_trim:1} : reverb, signal, rate),
  ]);
  return runExport({snapshot, state, impulse, mix, balanced, format, rate}, signal, progress);
}

export async function runExport(request, signal, progress) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./export-worker.mjs", import.meta.url), {type: "module"});
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, {once: true});
      worker.onerror = event => reject(new Error(event.message || "Export worker failed"));
      worker.onmessageerror = () => reject(new Error("Cannot read export result"));
      worker.onmessage = ({ data }) => {
        if (data.error) reject(new Error(data.error));
        else if (data.wav) resolve(data.wav);
        else progress(data.percent);
      };
      worker.postMessage(request);
    });
  } finally {
    worker.terminate();
    signal.removeEventListener("abort", abort);
  }
}
