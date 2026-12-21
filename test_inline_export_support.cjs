const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const root = new URL(process.env.MANTICE_PAGES_TEST_URL || "http://127.0.0.1:8916/mantice/");

(async () => {
  const b = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium"});
  try {
    const p = await b.newPage({viewport:{width:320,height:780},isMobile:true,hasTouch:true,acceptDownloads:true,
      ignoreHTTPSErrors:process.env.MANTICE_TEST_HTTPS_PROXY === "1"});
    const errors = [];
    p.on("pageerror", e => errors.push(e.message));
    await p.route("**/*", route => new URL(route.request().url()).origin === root.origin ? route.continue() : route.abort());
    await p.addInitScript(() => {
      localStorage.setItem("mantice_first_breath_complete_v1","1");
      window.inlineHiddenAtDownloads = [];
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function() {
        if (this.download.endsWith(".wav")) inlineHiddenAtDownloads.push(document.querySelector("#export-support").hidden);
        return click.call(this);
      };
    });
    const panel = p.getByRole("region",{name:"Enjoying what you made?",exact:true});
    const state = () => p.evaluate(() => JSON.parse(localStorage.getItem("mantice_support_v1")));

    async function open() {
      await p.goto(root.href);
      await p.waitForFunction(() => typeof currentParams !== "undefined" && currentParams && inlineExportSupportEnabled);
    }

    async function exportAudio(journey = false) {
      await p.evaluate(() => {
        $("format").value = "wav";
        if (!document.querySelector("#duration").disabled) $("duration").value = 5;
      });
      const [file] = await Promise.all([
        p.waitForEvent("download",{timeout:90000}),
        p.evaluate(() => doRender()),
      ]);
      const audio = await fs.readFile(await file.path());
      assert.equal(audio.toString("ascii",0,4),"RIFF");
      assert.ok(audio.subarray(44).some(Boolean));
      assert.equal(await p.evaluate(() => inlineHiddenAtDownloads.at(-1)),true);
      assert.equal(await p.locator("#support-overlay").isHidden(),true);
      assert.match(file.suggestedFilename(),journey ? /journey/i : /browser\.wav$/i);
      await file.delete();
    }

    await open();
    await p.evaluate(async () => {
      $("duration").value = 3;
      await doRender();
    });
    assert.ok(await panel.isHidden());
    assert.equal(await state(),null);
    assert.deepEqual(await p.evaluate(() => inlineHiddenAtDownloads),[]);
    await exportAudio();
    await panel.waitFor();
    assert.ok(await p.getByRole("status").filter({hasText:"Downloaded browser WAV"}).isVisible());
    assert.match(await panel.getByRole("link",{name:"Support Mantice"}).getAttribute("href"), /bassimatte\.github\.io\/support/);
    const geometry = await panel.boundingBox();
    assert.ok(geometry.x >= 0 && geometry.x + geometry.width <= 321);
    await panel.getByRole("button",{name:"Maybe later"}).click();
    assert.ok(await panel.isHidden());
    assert.ok((await state()).snoozeUntil > Date.now());
    await open();
    await exportAudio();
    assert.ok(await panel.isHidden());

    await p.evaluate(() => localStorage.removeItem("mantice_support_v1"));
    await p.evaluate(async () => {
      await applyMorphTemplate(MORPH_TEMPLATES.find(t => t.name === "Night Crossing"));
      currentJourney.steps.forEach(step => { step.holdMin = 1/60; step.morphMin = 0; });
    });
    await exportAudio(true);
    await panel.waitFor();
    await panel.getByRole("button",{name:"Don’t ask again"}).click();
    assert.equal((await state()).optedOut,true);
    await open();
    await exportAudio();
    assert.ok(await panel.isHidden());
    assert.equal((await state()).shownAt.length,1);
    assert.deepEqual(errors,[]);
    console.log("Preset and Journey WAVs download before the inline prompt appears. Maybe later and opt-out survive reloads.");
  } finally { await b.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
