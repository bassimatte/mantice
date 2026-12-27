// Serve the built artifact under /mantice/ from a static HTTP server before running.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const root = new URL(process.env.MANTICE_PAGES_TEST_URL || "http://127.0.0.1:8916/mantice/");
const share = process.env.MANTICE_TEST_SHARE_ORIGIN || "https://mantice-dev-production.up.railway.app";

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium"});
  try {
    const page = await browser.newPage({acceptDownloads:true});
    const errors = [];
    const railway = [];
    let mockSharing = false;
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.hostname.endsWith(".up.railway.app")) railway.push(url.pathname);
      if (mockSharing && url.origin === share) {
        const headers = {"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"content-type",
          "Access-Control-Allow-Methods":"GET, POST, OPTIONS"};
        if (route.request().method()==="OPTIONS") return route.fulfill({status:204,headers});
        if (url.pathname==="/api/share-name-suggestion") return route.fulfill({json:{suggested_name:"Test publication"},headers});
        if (url.pathname==="/api/share" && route.request().method()==="POST") {
          assert.equal(route.request().postDataJSON().name,"Test publication");
          assert.equal(route.request().postDataJSON().contribution_terms,"mantice-1.0");
          return route.fulfill({json:{ok:true,id:"Test_publication_20261220_aaaaaa",name:"Test publication"},headers});
        }
      }
      return url.origin === root.origin ? route.continue() : route.abort();
    });
    await page.addInitScript(() => localStorage.setItem("mantice_first_breath_complete_v1", "1"));
    await page.goto(root.href);
    await page.waitForFunction(() => browserPreset && currentParams);
    const [official, community] = await page.evaluate(() => [
      allPresets.filter(p=>p.source==="official").length, allPresets.filter(p=>p.source==="community").length,
    ]);
    assert.ok(official >= 70 && community >= 58);

    // The allowlist must not send any synthesis or storage requests to Railway.
    const URLs = await page.evaluate(() => ["/api/share", "/api/share-name-suggestion?name=Test",
      "/api/generate", "/api/browser-audio/config", "/api/version"].map(path => apiUrl(path)));
    assert.equal(new URL(URLs[0]).origin, share);
    assert.equal(new URL(URLs[1]).origin, share);
    for (const url of URLs.slice(2)) assert.equal(new URL(url).origin, root.origin);

    async function play(name, kind = "official") {
      await page.evaluate(async ({name,kind}) => {
        const preset = allPresets.find(p => p.source === kind && (name === null || p.name === name));
        if (kind === "community") await loadCommunityPreset(preset.id,null);
        else await loadPreset(preset.path,null,{track:false});
        await doPreview({seed:41002});
      }, {name,kind});
      await page.waitForFunction(() => {
        if (!browserSession?.started) return false;
        const {meter,meterData} = monitorOutputsByContext.get(browserSession.context);
        meter.getFloatTimeDomainData(meterData);
        return meterData.every(Number.isFinite) && meterData.some(x=>Math.abs(x)>1e-6);
      });
      await page.evaluate(() => stopAudio());
      console.log("Played", name || kind);
    }
    await play("Glacial Pressure");
    await play("Grain Cloud");
    await play("Tremor Cartography");
    await play(null,"community");

    async function exportWav(prepare, sampleRate, frames) {
      const [file] = await Promise.all([
        page.waitForEvent("download",{timeout:60000}),
        page.evaluate(prepare),
      ]);
      const audio = await fs.readFile(await file.path());
      assert.equal(audio.toString("ascii",0,4),"RIFF");
      assert.equal(audio.readUInt32LE(24),sampleRate);
      assert.equal(audio.readUInt16LE(22),2);
      assert.equal(audio.length,44+frames*4);
      assert.ok(audio.subarray(44).some(sample=>sample !== 0));
      await file.delete();
    }
    await exportWav(async () => {
      const preset = allPresets.find(p=>p.name==="Simple Drone");
      await loadPreset(preset.path,null,{track:false});
      $("duration").value=5;
      $("format").value="wav";
      currentParams.layers[0].root *= 1.05;
      await doRender();
    },22050,5*22050);
    await exportWav(async () => {
      currentJourney.steps = ["Simple Drone","Glacial Pressure"].map(name=>({
        presetPath:allPresets.find(p=>p.name===name).path,holdMin:1/60,morphMin:.05,
      }));
      currentJourney.loop="none";
      renderJourneyCard();
      await doRender();
    },48000,5*48000);
    await page.evaluate(async () => {
      const match = allPresets.find(p=>p.name==="Simple Drone");
      await loadPreset(match.path,null,{track:false});
      currentParams.layers[0].root *= 1.05;
      doSaveAs();
    });
    await page.locator("#saveas-name").fill('Preview <saved preset>');
    await page.locator("#saveas-confirm").click();
    await page.getByText('Saved in this browser: Preview <saved preset>',{exact:true}).waitFor();
    await page.reload();
    await page.locator('.preset-item[data-local-id]').filter({hasText:'Preview <saved preset>'}).click();
    await page.waitForFunction(()=>currentParams?.name==='Preview <saved preset>' && browserPreset?.live);
    await page.evaluate(() => doPreview({seed:41002}));
    await page.waitForFunction(()=>browserSession?.started);
    await page.evaluate(() => stopAudio());
    const id = await page.evaluate(()=>allPresets.find(item=>item.source==="community").id);
    await page.goto(root.href + "#shared=" + id);
    await page.reload();
    await page.waitForFunction(()=>currentSharedId && browserPreset?.live);
    await page.evaluate(() => doPreview({seed:41002}));
    await page.waitForFunction(()=>browserSession?.started);
    await page.evaluate(() => stopAudio());
    assert.deepEqual(errors,[]);
    assert.deepEqual(railway,[]);
    console.log("Edited WAV, two-step Journey, saved preset recovery and shared links passed with zero Railway requests.");
    mockSharing = true;
    await page.evaluate(async () => {
      const match = allPresets.find(p=>p.name==="Simple Drone");
      await loadPreset(match.path,null,{track:false});
      currentParams.layers[0].root *= 1.05;
      markDirty();
      window.prompt = (_message, value) => value;
      window.confirm = message => message.includes('I authorize Bassimat');
      Object.defineProperty(navigator.clipboard,"writeText",{value:async url=>{window.sharedTestUrl=url;}});
      await doSharePreset();
    });
    assert.ok((await page.evaluate(()=>window.sharedTestUrl)).endsWith("#shared=Test_publication_20261220_aaaaaa"));
    assert.deepEqual([...new Set(railway)],["/api/share-name-suggestion","/api/share"]);
    console.log("Share UI used only the two mocked publishing routes.");

  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
