/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
const data = new URL("../data/", import.meta.url);

async function start() {
  const indexURL = new URL("pyodide/", data).href;
  const {loadPyodide} = await import(new URL("pyodide.mjs", indexURL));
  const python = await loadPyodide({indexURL});
  const response = await fetch(new URL("preset-runtime.zip", data));
  if (!response.ok) throw new Error("Missing browser preset runtime.");
  python.unpackArchive(await response.arrayBuffer(), "zip", {extractDir:"/mantice"});
  await python.loadPackage(["numpy", "scipy", "pyyaml"]);
  return python.runPython(`
import sys
sys.path.insert(0, "/mantice")
from engine.pages_preset_runtime import request
request
`);
}

let ready;
self.onmessage = async ({data:{id,path,body,assets}}) => {
  let reason = "worker_start";
  try {
    ready ??= start();
    const request = await ready;
    reason = "worker_runtime";
    self.postMessage({id, result:JSON.parse(request(path, body, assets))});
  } catch (error) {
    self.postMessage({id, fatal:true, result:{ok:false,reason,error:error.message}});
  }
};
