/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
// Source arrays are read-only inputs. Oscillator state, layer filters and
// seeded tables are rebuilt for each voice. Bound completed entries by bytes.
export function sampleCache(limit = 16 * 1024 * 1024) {
  const ready = new Map(), pending = new Map();
  let bytes = 0;
  return function sample(key, load) {
    if (ready.has(key)) {
      const value = ready.get(key);
      ready.delete(key);
      ready.set(key, value);
      return Promise.resolve(value);
    }
    if (!pending.has(key)) {
      const request = Promise.resolve().then(load).then(value => {
        if (value.byteLength <= limit) {
          while (bytes + value.byteLength > limit) {
            const oldest = ready.keys().next().value;
            bytes -= ready.get(oldest).byteLength;
            ready.delete(oldest);
          }
          ready.set(key, value);
          bytes += value.byteLength;
        }
        return value;
      }).finally(() => pending.delete(key));
      pending.set(key, request);
    }
    return pending.get(key);
  };
}

export const cachedSample = sampleCache();
