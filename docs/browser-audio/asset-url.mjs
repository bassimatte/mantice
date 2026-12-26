/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
// Worker and module URLs stay relative to the frontend, including on Pages.
export function assetUrl(path, base = import.meta.url) {
  const pageBase = globalThis.MANTICE_STATIC_BASE;
  if (pageBase) {
    const shared = /^\/samples\/(shared\/wavetables\/[a-f0-9]{64}\.wav)$/.exec(path);
    if (shared) {
      const branch = globalThis.MANTICE_PAGES?.sharedBranch === "main" ? "main" : "dev";
      return new URL(shared[1], `https://raw.githubusercontent.com/bassimatte/mantice/${branch}/`);
    }
    if (path.startsWith("/samples/")) return new URL("." + path, pageBase);
    const match = /^\/api\/browser-audio\/(impulse|preset)\/([a-z-]+)$/.exec(path);
    if (match) {
      const [, type, name] = match;
      const file = type === "impulse" ? `impulse/${name}.wav` : `reference/${name}.json`;
      return new URL("data/" + file, pageBase);
    }
  }
  return new URL(path, globalThis.MANTICE_API_BASE || base);
}
