/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { createEncoder } from "./encoder.mjs";
import { exportStandard } from "./standard-export.mjs";

self.onmessage = async ({ data }) => {
  try {
    if (data.reference) {
      const samples = new Int16Array(data.reference, 44);
      const encoder = await createEncoder(data.format, samples.length / 2, 22050, 16);
      for (let i = 0; i < samples.length; i += 32768) {
        encoder.write(Int32Array.from(samples.subarray(i, i + 32768)));
      }
      self.postMessage({wav:encoder.finish()});
      return;
    }
    let last = -1;
    const wav = await exportStandard(data, value => {
      const percent = Math.floor(value);
      if (percent !== last) self.postMessage({ percent });
      last = percent;
    });
    self.postMessage({ wav });
  } catch (error) {
    self.postMessage({ error: error.message || "Audio generation failed" });
  }
};
