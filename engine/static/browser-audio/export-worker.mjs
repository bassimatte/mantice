import { exportStandard } from "./standard-export.mjs";

self.onmessage = async ({ data }) => {
  try {
    let last = -1;
    const wav = await exportStandard(data, value => {
      const percent = Math.floor(value);
      if (percent !== last) self.postMessage({ percent });
      last = percent;
    });
    self.postMessage({ wav });
  } catch (error) {
    self.postMessage({ error: error.message || "WAV generation failed" });
  }
};
