/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
// The static build sets the base to the directory containing index.html.
const catalogFiles = new Map([
  ["/api/presets", "presets.json"],
  ["/api/gallery", "gallery.json"],
  ["/api/version", "version.json"],
  ["/api/samples", "samples.json"],
  ["/api/wavetables", "wavetables.json"],
]);
const shareRoutes = new Set([
  "/api/share", "/api/share-name-suggestion",
]);

export function pagesRoute(path, base, shareOrigin) {
  const request = new URL(path, base);
  const route = request.pathname;
  const file = catalogFiles.get(route);
  if (file) return new URL("data/" + file, base);
  if (shareOrigin && shareRoutes.has(route)) return new URL(route + request.search, shareOrigin);

  if (route === "/api/preset/load") {
    const preset = request.searchParams.get("path") || "";
    const parts = preset.split("/");
    if (parts[0] === "presets" && parts.at(-1)?.endsWith(".yaml") &&
        parts.every(part => part && part !== "." && part !== ".." && !part.includes("\\"))) {
      return new URL("data/preset/" + parts.map(encodeURIComponent).join("/").replace(/\.yaml$/, ".json"), base);
    }
  }
  const audio = route.match(/^\/(samples|api\/sample-pitch)\/(.+)$/);
  if (audio) {
    const source = audioPath(decodeURIComponent(audio[2]));
    if (source) return new URL(audio[1] === "samples" ? "samples/" + source : "data/sample-pitch/" + source + ".json", base);
  }
  if (route === "/api/wavetables/inspect" && request.searchParams.get("points") === "128") {
    const source = audioPath(request.searchParams.get("source") || "");
    const size = request.searchParams.get("frame_size") || "2048";
    if (source && ["512","1024","2048","4096"].includes(size)) {
      return new URL(`data/wavetable-scope/${source}/${size}.json`, base);
    }
  }
  if (route === "/api/load-shared") {
    const id = request.searchParams.get("id") || "";
    if (/^[A-Za-z0-9_-]{1,120}$/.test(id)) return new URL(`data/shared/${id}.json`, base);
  }
  return null;
}

function audioPath(source) {
  const segments = source.split("/");
  if (!segments.every(part => part && part !== "." && part !== ".." && !part.includes("\\"))) return null;
  return segments.map(encodeURIComponent).join("/");
}
