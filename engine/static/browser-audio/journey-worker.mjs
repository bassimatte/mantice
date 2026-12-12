import { blocks, journeyWav } from "./journey.mjs";

let stream;
self.onmessage = async ({data}) => {
  try {
    if (data.export) {
      let last = -1;
      const wav = await journeyWav(data.plan, value => {
        const percent = Math.floor(value);
        if (percent !== last) self.postMessage({percent});
        last = percent;
      });
      self.postMessage({wav});
      return;
    }
    if (data.plan) stream = blocks(data.plan);
    const {value, done} = stream.next();
    if (done) self.postMessage({done});
    else self.postMessage({channels: value}, value.map(channel => channel.buffer));
  } catch (error) {
    self.postMessage({error: error.message || "Journey synthesis failed"});
  }
};
