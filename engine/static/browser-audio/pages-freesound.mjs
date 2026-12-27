/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
const apiRoot = new URL("https://freesound.org/apiv2/");
const localSample = /^freesound_cache\/browser-\d{1,12}\.(ogg|mp3)$/;
let token = "";
let database;

export function setFreesoundToken(value) {
  token = value.trim();
}

function openDatabase() {
  database ??= new Promise((resolve,reject) => {
    const open = indexedDB.open("mantice-pages-freesound",1);
    open.onupgradeneeded = () => open.result.createObjectStore("samples");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  }).catch(error => { database = undefined; throw error; });
  return database;
}

async function transaction(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve,reject) => {
    const tx = db.transaction("samples",mode);
    const request = action(tx.objectStore("samples"));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error || request.error);
  });
}

function key(source) {
  return new URL(globalThis.MANTICE_STATIC_BASE).pathname + source;
}

export async function readFreesoundSample(source) {
  if (!localSample.test(source)) return null;
  return transaction("readonly", store => store.get(key(source)));
}

function preview(raw) {
  const url = raw?.previews?.["preview-hq-ogg"] || raw?.previews?.["preview-hq-mp3"];
  if (!Number.isSafeInteger(raw?.id) || raw.id < 1 || !url || !isCC0(raw.license)) return null;
  const parsed = new URL(url);
  if (parsed.origin !== "https://cdn.freesound.org" || !/^\/previews\//.test(parsed.pathname)) return null;
  return {id:raw.id,name:String(raw.name || raw.id).slice(0,100),
    username:String(raw.username || "").slice(0,100),duration:Number(raw.duration) || 0,preview_url:parsed.href};
}

function isCC0(value) {
  return /^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0(?:\/|$)/.test(value || "");
}

async function fetchApi(path, query) {
  if (!token) throw Error("Enter your Freesound API token to search or load a sound.");
  const url = new URL(path,apiRoot);
  url.search = new URLSearchParams(query);
  const response = await fetch(url,{headers:{Authorization:"Token " + token},
    credentials:"omit",redirect:"error",signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error(`Freesound returned HTTP ${response.status}.`);
  return response.json();
}

async function hosted(path, params) {
  const origin = globalThis.MANTICE_PAGES?.shareOrigin;
  if (!origin) throw Error("Set a personal Freesound token for this session.");
  const url = new URL("/api/freesound/" + path, origin);
  url.search = new URLSearchParams(params);
  const hint = "Try again later or use a personal Freesound token.";
  let response;
  try {
    response = await fetch(url, {credentials:"omit", redirect:"error",
      referrerPolicy:"no-referrer", signal:AbortSignal.timeout(25000)});
  } catch {
    throw Error("Hosted search is unavailable. " + hint);
  }
  if (response.status === 429) throw Error("Search limit reached. " + hint);
  if (response.status === 404 && path === "preview") throw Error("Only available CC0 previews can be imported.");
  if (!response.ok) throw Error("Hosted search is unavailable. " + hint);
  const data = await response.json();
  if (!data.ok) throw Error("Hosted search is unavailable. " + hint);
  return data;
}

function hostedPreview(sound) {
  return preview({...sound, previews:{"preview-hq-ogg":sound?.preview_url}});
}

export async function searchFreesound(q) {
  q = q.trim();
  if (!q || q.length > 120) throw Error("Enter 1–120 characters.");
  if (!token) {
    const data = await hosted("search", {q, page_size:"10"});
    return {ok:true, results:data.results.map(hostedPreview).filter(Boolean)};
  }
  const data = await fetchApi("search/",{
    query:q,page_size:"10",fields:"id,name,username,duration,license,previews",
    filter:'license:"Creative Commons 0"',
  });
  return {ok:true,results:(data.results || []).map(preview).filter(Boolean)};
}

export async function loadFreesound(id) {
  if (!/^\d{1,12}$/.test(id)) throw Error("Invalid Freesound ID.");
  if (!token) {
    const data = await hosted("preview", {id});
    const result = hostedPreview(data.sound);
    if (!result || String(result.id) !== String(id)) throw Error("Invalid CC0 preview.");
    return cacheFreesound(result);
  }
  const raw = await fetchApi(`sounds/${id}/`,{fields:"id,name,username,duration,license,previews"});
  const result = preview(raw);
  if (!result) throw Error("Only CC0 Freesound previews can be imported here.");
  return cacheFreesound(result);
}

export async function cacheFreesound(result) {
  const url = new URL(result.preview_url);
  const id = String(result.id);
  if (!/^\d{1,12}$/.test(id) || url.origin !== "https://cdn.freesound.org" ||
      !/^\/previews\//.test(url.pathname)) throw Error("Invalid Freesound preview.");
  const ext = url.pathname.endsWith(".ogg") ? "ogg" : "mp3";
  const filename = `freesound_cache/browser-${id}.${ext}`;
  if (!await readFreesoundSample(filename)) {
    const response = await fetch(url,{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(15000)});
    if (!response.ok || !response.body) throw Error("Could not retrieve the preview.");
    const reader = response.body.getReader();
    const parts = [];
    let bytes = 0;
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16 * 1024 * 1024) {
        await reader.cancel();
        throw Error("Preview exceeds 16 MB.");
      }
      parts.push(value);
    }
    const blob = new Blob(parts,{type:ext === "ogg" ? "audio/ogg" : "audio/mpeg"});
    await transaction("readwrite", store => store.put(blob,key(filename)));
  }
  return {ok:true,filename,label:"FS: " + result.name};
}
