/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
const branch = globalThis.MANTICE_PAGES?.sharedBranch === "main" ? "main" : "dev";
const root = new URL(`https://raw.githubusercontent.com/bassimatte/mantice/${branch}/shared/`);
const validId = /^[a-zA-Z0-9_-]{1,120}$/;
let manifestRequest;
let fetchedAt = 0;

export async function freshGallery() {
  const now = Date.now();
  if (!manifestRequest || now - fetchedAt > 15000) {
    fetchedAt = now;
    manifestRequest = fetch(new URL("manifest.json",root), {cache:"no-cache",signal:AbortSignal.timeout(3500)})
      .then(async response => {
        if (!response.ok) return [];
        const manifest = await response.json();
        if (!manifest || typeof manifest !== "object") return [];
        return Object.entries(manifest).filter(([id])=>validId.test(id)).map(([id,value])=>{
          const entry = typeof value === "string" ? {name:value} : value || {};
          return {id, name:String(entry.name || id), author:String(entry.author || "Anonymous"),
            created:entry.created || null, parent_id:entry.parent_id || null, plays:Number(entry.plays) || 0};
        });
      }).catch(()=>[]);
  }
  return manifestRequest;
}

export function forgetManifest() {
  manifestRequest = undefined;
}

export async function readFreshShared(id) {
  if (!validId.test(id)) return {ok:false,error:"Invalid shared preset ID"};
  try {
    const response = await fetch(new URL(id + ".json", root), {
      cache:"no-cache",signal:AbortSignal.timeout(5000),
    });
    if (!response.ok) return {ok:false,error:"Shared preset is unavailable. Try again after the library refreshes."};
    const json = await response.text();
    if (new TextEncoder().encode(json).length > 256 * 1024) return {ok:false,error:"Shared preset exceeds 256 KB"};
    const params = JSON.parse(json);
    if (!Array.isArray(params?.layers)) return {ok:false,error:"Invalid shared preset"};
    const {requestPreset} = await import("./pages-preset-client.mjs");
    const config = await requestPreset("/api/browser-audio/config", json);
    return config.ok ? {ok:true,params,browser_live:config.browser_live} :
      {ok:false,error:config.error || "Unsupported shared preset"};
  } catch {
    return {ok:false,error:"Could not check GitHub for this preset."};
  }
}
