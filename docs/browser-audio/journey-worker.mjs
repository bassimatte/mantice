/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
import { BLOCK, blocks, journeyWav } from "./journey.mjs";

let stream, plan;
let offset = 0, nextSpan = 0, requested = false;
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
    if (data.plan) {
      plan = data.plan;
      stream = blocks(plan);
    }
    if (data.asset) plan.assets[data.index] = data.asset;
    else requested = true;
    // Receiving an asset may unblock a pending request, but must never
    // generate an unsolicited block or bypass the client's queue limit.
    if (!requested) return;
    while (nextSpan < plan.spans.length && plan.spans[nextSpan].start < offset + BLOCK) {
      if (!plan.assets[plan.spans[nextSpan].index]) return;
      nextSpan++;
    }
    requested = false;
    offset += BLOCK;
    const {value, done} = stream.next();
    if (done) self.postMessage({done});
    else self.postMessage({channels: value}, value.map(channel => channel.buffer));
  } catch (error) {
    self.postMessage({error: error.message || "Journey synthesis failed"});
  }
};
