// Run against a built Pages site configured with --share-origin. No external traffic.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const root = new URL(process.env.MANTICE_PAGES_TEST_URL || "http://127.0.0.1:8916/mantice/");
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium"});
  try {
    const page = await browser.newPage();
    const sound = {id:123456, name:"Light rain", username:"Demo", duration:2,
      license:"https://creativecommons.org/publicdomain/zero/1.0/",
      preview_url:"https://cdn.freesound.org/previews/123/123456_99-hq.ogg"};
    const audio = await fs.readFile("samples/singing_bowl.ogg");
    const calls = [];
    const headers = {"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization"};
    await page.route("**/*",route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === root.origin) return route.continue();
      if (request.method()==="OPTIONS") return route.fulfill({status:204,headers});
      calls.push([url.hostname,url.pathname,request.headers().authorization]);
      if (url.hostname.endsWith(".up.railway.app")) {
        if (url.searchParams.get("q")==="limit") return route.fulfill({status:429,headers});
        if (url.pathname==="/api/freesound/search") return route.fulfill({headers,json:{ok:true,results:[sound]}});
        if (url.pathname==="/api/freesound/preview") return route.fulfill({headers,json:{ok:true,sound}});
      }
      if (url.hostname==="cdn.freesound.org") return route.fulfill({headers,contentType:"audio/ogg",body:audio});
      if (url.hostname==="freesound.org") return route.fulfill({headers,json:{results:[
        {...sound,previews:{"preview-hq-ogg":sound.preview_url}}]}});
      return route.abort();
    });
    await page.addInitScript(()=>localStorage.setItem("mantice_first_breath_complete_v1","1"));
    await page.goto(root.href);
    await page.waitForFunction(()=>browserPreset && currentParams);
    await page.evaluate(()=>{
      const layer = currentParams.layers[activeLayerIdx];
      Object.assign(layer,{type:"granular",source:"singing_bowl.ogg"});
      showLayerParams(layer);
      document.querySelector("#fs-open-btn").click();
      document.querySelector("#fs-query").value="rain";
      document.querySelector("#fs-search-btn").click();
    });
    await page.waitForFunction(()=>document.querySelector(".fs-use-btn"));
    assert.equal(await page.locator(".fs-use-btn").getAttribute("data-name"),sound.name);
    await page.locator(".fs-use-btn").evaluate(button=>button.click());
    await page.waitForFunction(()=>currentParams.layers[activeLayerIdx].source==="freesound_cache/browser-123456.ogg");
    const size = await page.evaluate(async () => {
      const mod = await import("./browser-audio/pages-freesound.mjs");
      const loaded = await mod.loadFreesound("123456");
      return (await mod.readFreesoundSample(loaded.filename)).size;
    });
    assert.equal(size,audio.length);
    await page.evaluate(async () => {
      const mod = await import("./browser-audio/pages-freesound.mjs");
      const err = await mod.searchFreesound("limit").then(()=>"",e=>e.message);
      if (!err.includes("personal")) throw Error("No personal token fallback");
      mod.setFreesoundToken("test-personal");
      if ((await mod.searchFreesound("rain")).results.length!==1) throw Error("Direct search failed");
    });
    const proxy = calls.filter(([h])=>h.endsWith(".up.railway.app"));
    assert.deepEqual(proxy.map(c=>c[1]),["/api/freesound/search","/api/freesound/preview","/api/freesound/search"]);
    assert.equal(calls.filter(([h])=>h==="cdn.freesound.org").length,1);
    assert.deepEqual(calls.filter(c=>c[2]),[["freesound.org","/apiv2/search/","Token test-personal"]]);
    console.log("Hosted search, direct CDN import, ID lookup, cache and personal fallback passed.");
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
