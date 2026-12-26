/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { wavHeader } from "./simple-drone.mjs";

// All codecs run in disposable export workers. Copy encoder output before
// reusing WASM memory and keep only browser-managed Blobs between blocks.
export async function createEncoder(format, frames, rate, bits) {
  const parts = [];
  const scale = 2 ** (bits - 1);
  let write, finish = () => {};
  const type = {wav:"audio/wav", flac:"audio/flac", ogg:"audio/ogg", mp3:"audio/mpeg"}[format];
  if (!type) throw Error("Unknown export format");
  if (format === "wav") {
    parts.push(wavHeader(frames, rate, bits));
    write = pcm => {
      const bytes = bits / 8;
      const data = new DataView(new ArrayBuffer(pcm.length * bytes));
      for (let i = 0; i < pcm.length; i++) {
        data.setInt16(i * bytes, pcm[i], true);
        if (bits === 24) data.setInt8(i * bytes + 2, pcm[i] >> 16);
      }
      parts.push(new Blob([data]));
    };
  } else if (format === "flac") {
    self.FLAC_SCRIPT_LOCATION = new URL("./codecs/", import.meta.url).href;
    await import("./codecs/libflac.min.wasm.js");
    const flac = self.Flac;
    if (!flac.isReady()) await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("FLAC failed to initialize")), 15000);
      flac.onready = () => { clearTimeout(timer); resolve(); };
    });
    const id = flac.create_libflac_encoder(rate, 2, bits, 5, frames, true);
    if (!id || flac.init_encoder_stream(id, data => parts.push(new Blob([data]))) !== 0) {
      throw Error("Cannot initialize FLAC encoder");
    }
    write = pcm => {
      if (!flac.FLAC__stream_encoder_process_interleaved(id, pcm, pcm.length / 2)) {
        throw Error("FLAC block failed");
      }
    };
    finish = () => {
      if (!flac.FLAC__stream_encoder_finish(id)) throw Error("FLAC encoding failed");
      flac.FLAC__stream_encoder_delete(id);
    };
  } else {
    await import("./codecs/WasmMediaEncoder.min.js");
    const url = new URL("./codecs/" + format + ".wasm", import.meta.url);
    const codec = await self.WasmMediaEncoder.createEncoder(type, url.href);
    const options = format === "mp3"
      ? {bitrate:rate === 48000 ? 192 : 128, outputSampleRate:rate} : {vbrQuality:6};
    codec.configure({sampleRate:rate, channels:2, ...options});
    write = pcm => {
      const channels = [0,1].map(() => new Float32Array(pcm.length / 2));
      for (let i = 0; i < pcm.length; i++) channels[i % 2][i >> 1] = pcm[i] / scale;
      parts.push(new Blob([codec.encode(channels)]));
    };
    finish = () => parts.push(new Blob([codec.finalize()]));
  }
  return {
    write,
    finish() {
      finish();
      const file = new Blob(parts, {type});
      if (!file.size) throw Error("Empty audio file");
      return file;
    },
  };
}
