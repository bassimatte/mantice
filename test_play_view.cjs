const {chromium} = require("playwright");
const assert = require("node:assert/strict");

const root = new URL(process.env.MANTICE_PAGES_TEST_URL || "http://127.0.0.1:8916/mantice/");

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium"});
  try {
    for (const width of [1280, 390, 320]) {
      const mobile = width < 768;
      const page = await browser.newPage({viewport:{width,height:800}, isMobile:mobile, hasTouch:mobile,
        ignoreHTTPSErrors:process.env.MANTICE_TEST_HTTPS_PROXY === "1"});
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => new URL(route.request().url()).origin === root.origin ? route.continue() : route.abort());
      await page.addInitScript(() => localStorage.setItem("mantice_first_breath_complete_v1","1"));
      await page.goto(root.href);
      await page.waitForFunction(() => browserPreset && currentParams);
      const panel = page.getByRole("region", {name:"Play", exact:true});
      const essentials = page.locator(".preset-category").filter({has:page.getByText("essentials",{exact:true})});
      async function pick(name) {
        if (mobile) await page.locator("#btn-hamburger").click();
        await essentials.locator(".preset-item").filter({hasText:name}).click();
        await page.waitForFunction(name => document.querySelector("#now-playing").textContent === name, name);
        if (mobile) assert.ok(await page.locator("#sidebar-backdrop").isHidden());
      }
      await pick("Tidal Glass");
      const motion = panel.getByRole("slider", {name:"Motion"});
      const play = panel.getByRole("button", {name:"Play", exact:true});
      for (const control of [panel.getByText("Tidal Glass", {exact:true}), play, motion, panel.getByRole("slider",{name:"Monitor volume"}), panel.getByRole("button",{name:"Edit"})]) {
        const box = await control.boundingBox();
        assert.ok(box && box.width >= 24 && box.x >= 0 && box.x + box.width <= width + 1 && box.y + box.height < 410, JSON.stringify(box));
      }
      await play.click();
      await page.waitForFunction(() => browserSession?.started);
      const originalVoice = await page.evaluate(() => browserSession.voice.key);
      await motion.fill("85");
      await page.waitForFunction(() => currentParams.layers[1].scatter > 0.5);
      assert.equal(await page.evaluate(() => browserSession.voice.key), originalVoice);
      await panel.getByRole("button", {name:"Edit"}).click();
      const bounds = await page.evaluate(() => ({
        headerBottom:document.querySelector("header").getBoundingClientRect().bottom,
        layersTop:document.activeElement?.getBoundingClientRect().top,
        playing:browserSession?.started,
        focus:document.activeElement?.closest("#layers-card")?.id,
      }));
      assert.equal(bounds.focus, "layers-card");
      assert.ok(bounds.playing && bounds.layersTop >= bounds.headerBottom - 1);
      await page.evaluate(mobile => {
        const scroller = mobile ? document.scrollingElement : document.querySelector("main");
        scroller.scrollTop = scroller.scrollHeight;
      }, mobile);
      await page.waitForFunction(() => $("play-panel").getBoundingClientRect().bottom < 0);
      const header = page.getByRole("group", {name:"Playback", exact:true});
      const headerPlay = header.getByRole("button", {name:"Play audio", exact:true});
      const headerStop = header.getByRole("button", {name:"Stop audio", exact:true});
      for (const control of [headerPlay, headerStop]) {
        const rect = await control.boundingBox();
        assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width + 1 && rect.y >= 0 && rect.y + rect.height <= 50, JSON.stringify(rect));
      }
      await headerStop.click();
      assert.equal(await page.evaluate(() => browserSession), null);
      await headerPlay.click();
      await page.waitForFunction(() => browserSession?.started);
      assert.ok(await page.evaluate(() => $("play-panel").getBoundingClientRect().bottom < 0));
      await headerStop.click();
      assert.equal(await page.evaluate(() => browserSession), null);
      await pick("Harmonic Lantern");
      assert.ok(await panel.getByRole("slider",{name:"Brightness"}).isVisible());
      if (mobile) await page.locator("#btn-hamburger").click();
      await page.getByRole("link",{name:"Night Crossing",exact:true}).click();
      await page.waitForFunction(() => document.querySelector("#now-playing").textContent === "Night Crossing");
      assert.ok(await panel.locator("#preset-gesture").isHidden());
      assert.deepEqual(errors, []);
      await page.close();
      console.log(width + " px: preset selection, live Motion, scrolled header transport, and Journey passed");
    }
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
