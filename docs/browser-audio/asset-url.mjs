// Worker and module URLs stay relative to the frontend, including on Pages.
export function assetUrl(path, base = import.meta.url) {
  return new URL(path, globalThis.MANTICE_API_BASE || base);
}
