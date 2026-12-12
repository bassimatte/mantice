import { prepareCatalog } from "./catalog.mjs";
import { prepareImpulse } from "./glacial-pressure.mjs";
import { filters } from "./export-filters.mjs";

async function loadImpulse(reverb, signal) {
  if (!reverb?.enabled) return null;
  const response = await fetch("/api/browser-audio/impulse/" + reverb.space, {signal});
  if (!response.ok) throw new Error("Missing export impulse");
  const decoder = new OfflineAudioContext(2, 1, 44100);
  const decoded = await decoder.decodeAudioData(await response.arrayBuffer());
  const context = new OfflineAudioContext(2, 1, 22050);
  const buffer = prepareImpulse(context, decoded, filters.irResampleKernel, reverb.decay_trim);
  return [buffer.getChannelData(0), buffer.getChannelData(1)];
}

export async function renderStandard({ config, mix }, seed, balanced, signal, progress) {
  signal.throwIfAborted();
  const [{ snapshot, state }, impulse] = await Promise.all([
    prepareCatalog(config, seed, 22050),
    loadImpulse(config.preset.reverb, signal),
  ]);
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
      worker.postMessage({ snapshot, state, impulse, mix, balanced });
    });
  } finally {
    worker.terminate();
    signal.removeEventListener("abort", abort);
  }
}
