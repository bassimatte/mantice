/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
const operations = new Set([
  "/api/browser-audio/config", "/api/generate", "/api/mutate",
  "/api/preset/load-yaml", "/api/export-preset",
]);

export function isPresetOperation(path, method) {
  return method === "POST" && operations.has(path);
}

let worker;
let counter = 0;
const pending = new Map();

function fail(current, error, reason) {
  if (current !== worker) return;
  worker?.terminate();
  worker = undefined;
  for (const {resolve, timer} of pending.values()) {
    clearTimeout(timer);
    resolve({ok:false, error, reason});
  }
  pending.clear();
}

function runtime() {
  if (worker) return worker;
  const current = worker = new Worker(new URL("./pages-preset-worker.mjs", import.meta.url), {type:"module"});
  worker.onerror = () => fail(current, "Could not start the browser preset engine.", "worker_start");
  worker.onmessageerror = () => fail(current, "Invalid preset engine response.", "worker_runtime");
  worker.onmessage = ({data:{id,result,fatal}}) => {
    if (fatal) return fail(current, result.error, result.reason);
    const request = pending.get(id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(id);
    request.resolve(result);
  };
  return worker;
}

export async function requestPreset(path, body) {
  const assets = [];
  if (path === "/api/browser-audio/config") {
    const params = JSON.parse(body);
    for (const layer of params.layers || []) {
      if (layer.source?.startsWith("freesound_cache/browser-")) {
        const {readFreesoundSample} = await import("./pages-freesound.mjs");
        if (await readFreesoundSample(layer.source)) assets.push(layer.source);
      }
      const source = layer.wavetable_source || "";
      if (/^shared\/wavetables\/[a-f0-9]{64}\.wav$/.test(source)) assets.push(source);
      if (source.startsWith("wavetables/local/")) {
        const {readLocalTable} = await import("./pages-local-wavetable.mjs");
        if (await readLocalTable(source)) assets.push(source);
      }
    }
  }
  const id = ++counter;
  return new Promise(resolve => {
    try {
      const current = runtime();
      const timer = setTimeout(() => fail(current, "The browser preset engine took too long to respond. Try again.", "config_timeout"), 45000);
      pending.set(id, {resolve,timer});
      current.postMessage({id,path,body:body || "{}",assets:JSON.stringify(assets)});
    } catch (error) {
      clearTimeout(pending.get(id)?.timer);
      pending.delete(id);
      resolve({ok:false,reason:"worker_start",error:error.message});
    }
  });
}
