const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");

const root = new URL(process.env.MANTICE_PAGES_TEST_URL || "http://127.0.0.1:8916/mantice/");

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium"});
  try {
    for (const width of [1280, 390, 320]) {
      const mobile = width < 769;
      const page = await browser.newPage({viewport:{width,height:800},isMobile:mobile,hasTouch:mobile,acceptDownloads:true,
        ignoreHTTPSErrors:process.env.MANTICE_TEST_HTTPS_PROXY === "1"});
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.route("**/*", route => new URL(route.request().url()).origin === root.origin ? route.continue() : route.abort());
      await page.addInitScript(() => localStorage.setItem("mantice_first_breath_complete_v1","1"));
      await page.goto(root.href);
      await page.waitForFunction(() => browserPreset && currentParams);
      const header = page.locator("header");
      const presets = header.getByRole("button",{name:"Presets",exact:true});
      const exportAudio = header.getByRole("button",{name:"Export Audio",exact:true}).filter({visible:true}).first();
      const settings = header.getByRole("button",{name:"Settings",exact:true});
      await page.evaluate(() => $("dirty-indicator").style.display = "inline");
      for (const button of [presets, exportAudio, settings]) {
        const rect = await button.boundingBox();
        assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= width + 1, JSON.stringify(rect));
      }
      for (const [button, label] of [[presets,"Presets"], [exportAudio,"Export Audio"], [settings,"Settings"]]) {
        assert.equal(await button.textContent().then(text => text.trim()), "");
        assert.equal(await button.locator(".top-menu-icon[aria-hidden=true]").count(), 1);
        if (!mobile) {
          await button.hover();
          assert.deepEqual(await button.evaluate(el => {
            const tooltip = getComputedStyle(el, "::after");
            return [tooltip.visibility, JSON.parse(tooltip.content)];
          }), ["visible", label]);
        }
      }
      if (!mobile) {
        await page.mouse.move(0, 0);
        await page.keyboard.press("Tab");
        await presets.focus();
        assert.equal(await presets.evaluate(el => getComputedStyle(el, "::after").visibility), "visible");
      }
      const brand = await header.locator("h1").boundingBox();
      const presetBounds = await presets.boundingBox();
      assert.ok(brand.x + brand.width < presetBounds.x, "Preset controls must fit beside the Mantice title");
      await presets.click();
      const presetActions = page.locator("#preset-actions");
      if (mobile) await page.locator("#mobile-preset-actions").getByText("Preset actions").click();
      assert.equal(await presets.getAttribute("aria-expanded"), "true");
      for (const label of ["Gallery","Import preset","Download preset","Share preset","Restore defaults"]) {
        assert.ok(await presetActions.getByRole("button",{name:label,exact:true}).isVisible());
      }
      assert.equal(await presetActions.locator("#format").count(),0);
      if (!mobile) {
        const [file] = await Promise.all([
          page.waitForEvent("download"),
          presetActions.getByRole("button",{name:"Download preset",exact:true}).click(),
        ]);
        assert.match(file.suggestedFilename(),/\.yaml$/);
        const yaml = await fs.readFile(await file.path());
        assert.ok(yaml.length > 200);
        await file.delete();
        await presets.click();
        const [chooser] = await Promise.all([
          page.waitForEvent("filechooser"),
          presetActions.getByRole("button",{name:"Import preset",exact:true}).click(),
        ]);
        await chooser.setFiles({name:"menu-check.yaml",mimeType:"application/x-yaml",buffer:yaml});
        await page.waitForFunction(() => localPresets.some(preset => preset.params === currentParams));
        await presets.click();
        await presetActions.getByRole("button",{name:"Gallery",exact:true}).click();
        await page.locator("#gallery-overlay").waitFor();
        await page.locator("#gallery-close").click();
      }

      await settings.click();
      assert.equal(await presets.getAttribute("aria-expanded"),"false");
      const settingsPanel = page.locator("#settings-dropdown");
      assert.ok(await settingsPanel.getByText("Appearance",{exact:true}).isVisible());
      assert.ok(await settingsPanel.getByText("Help",{exact:true}).isVisible());
      assert.ok(await settingsPanel.getByRole("button",{name:"First Breath guide"}).isVisible());
      assert.ok(await settingsPanel.getByRole("button",{name:"Zoom in",exact:false}).isVisible());
      await settingsPanel.getByRole("button",{name:"Info & Docs",exact:false}).click();
      await page.locator("#docs-overlay").waitFor();
      await page.locator("#docs-close").click();
      await exportAudio.click();
      const audioPanel = page.locator("#files-dropdown");
      const bounds = await audioPanel.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1, JSON.stringify(bounds));
      assert.ok(await audioPanel.getByLabel("Format",{exact:true}).isVisible());
      assert.equal(await audioPanel.getByRole("button",{name:"Download preset",exact:true}).count(),0);
      const resolution = audioPanel.getByRole("button",{name:"High-resolution audio"});
      await resolution.focus();
      await page.keyboard.press("Space");
      assert.equal(await resolution.getAttribute("aria-pressed"),"true");
      await page.keyboard.press("Escape");
      assert.equal(await exportAudio.getAttribute("aria-expanded"),"false");
      assert.equal(await page.evaluate(() => document.activeElement?.id),"btn-files");

      if (!mobile) {
        await exportAudio.click();
        await audioPanel.getByLabel("Duration").fill("5");
        await audioPanel.getByLabel("Format").selectOption("wav");
        const downloading = page.waitForEvent("download",{timeout:90000});
        await audioPanel.getByRole("button",{name:"Export Audio",exact:true}).click();
        const continueButton = page.locator("#render-info-continue");
        if (await continueButton.isVisible()) await continueButton.click();
        const wav = await downloading;
        assert.match(wav.suggestedFilename(),/\.wav$/);
        const audio = await fs.readFile(await wav.path());
        assert.equal(audio.toString("ascii",0,4),"RIFF");
        assert.equal(audio.readUInt32LE(24),48000);
        await wav.delete();
      }
      assert.deepEqual(errors,[]);
      console.log(width + " px: menu labels, Presets, Export Audio, and Help passed");
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
