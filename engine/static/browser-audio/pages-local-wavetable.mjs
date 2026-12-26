/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
const localSource = /^wavetables\/local\/[a-f0-9-]{36}\.wav$/;
let database;
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const open = indexedDB.open("mantice-pages-wavetables", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("tables");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  }).catch(error => { database = undefined; throw error; });
  return database;
}

async function transaction(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("tables", mode);
    const request = action(tx.objectStore("tables"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error || request.error);
  });
}

function key(source) {
  return new URL(globalThis.MANTICE_STATIC_BASE).pathname + source;
}

export async function readLocalTable(source) {
  if (!localSource.test(source)) return null;
  return transaction("readonly", tables => tables.get(key(source)));
}

export async function importLocalTable(file) {
  if (!/\.wav$/i.test(file.name) || !file.size || file.size > 16 * 1024 * 1024) {
    throw Error("Choose a WAV under 16 MB.");
  }
  const bytes = await file.arrayBuffer();
  const header = new DataView(bytes);
  if (bytes.byteLength < 44 || header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645) {
    throw Error("Invalid WAV file.");
  }
  const decoder = new OfflineAudioContext(1, 1, 44100);
  const buffer = await decoder.decodeAudioData(bytes);
  if (buffer.length < 32) throw Error("Wavetable WAV is too short.");
  const frame_size = 2048;
  const frames = Math.min(256, Math.max(1, Math.floor(buffer.length / frame_size)));
  const samples = new Float32Array(frames * frame_size);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const signal = buffer.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) {
      const position = buffer.length < frame_size ? i * buffer.length / frame_size : i;
      const start = Math.floor(position);
      const mix = position - start;
      const a = signal[start], b = signal[Math.min(start + 1, signal.length - 1)];
      samples[i] += (a + (b - a) * mix) / buffer.numberOfChannels;
    }
  }
  const source = `wavetables/local/${crypto.randomUUID()}.wav`;
  const name = file.name.replace(/\.wav$/i, "").slice(0, 100);
  await transaction("readwrite", tables => tables.put({samples,name,frames,frame_size}, key(source)));
  return {ok:true, source, name, frames, frame_size};
}

export async function localTableScope(source, size) {
  const table = await readLocalTable(source);
  if (!table) throw Error("Import the original wavetable in this browser.");
  const frames = Math.min(256, Math.floor(table.samples.length / size));
  const points = 128;
  const waveforms = [];
  let peak = 1e-8;
  for (let frame = 0; frame < frames; frame++) {
    const waveform = table.samples.slice(frame * size, (frame + 1) * size);
    const mean = waveform.reduce((sum,value) => sum + value,0) / size;
    for (let i=0; i<waveform.length; i++) {
      waveform[i] -= mean;
      peak = Math.max(peak,Math.abs(waveform[i]));
    }
    waveforms.push(Float32Array.from({length:points}, (_,i) => waveform[Math.floor(i * (size-1) / (points-1))]));
  }
  return {frames, points, waveforms:waveforms.map(frame => frame.map(value=>value/peak))};
}

export async function encodeSharedTable(source) {
  const table = await readLocalTable(source);
  if (!table) throw Error("Import the original wavetable in this browser before sharing.");
  const {samples} = table;
  const bytes = new Uint8Array(44 + samples.length * 4);
  const header = new DataView(bytes.buffer);
  for (const [offset,tag] of [[0,"RIFF"],[8,"WAVE"],[12,"fmt "],[36,"data"]]) {
    bytes.set(new TextEncoder().encode(tag),offset);
  }
  header.setUint32(4,bytes.length-8,true);
  header.setUint32(16,16,true);
  header.setUint16(20,3,true); // IEEE float
  header.setUint16(22,1,true);
  header.setUint32(24,44100,true);
  header.setUint32(28,44100*4,true);
  header.setUint16(32,4,true);
  header.setUint16(34,32,true);
  header.setUint32(40,samples.length*4,true);
  for (let i=0;i<samples.length;i++) header.setFloat32(44 + i*4,samples[i],true);
  let binary = "";
  for (let offset=0;offset<bytes.length;offset+=8192) {
    binary += String.fromCharCode(...bytes.subarray(offset,offset+8192));
  }
  return btoa(binary);
}
