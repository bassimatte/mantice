// Local dev API plus optional independent Pages host. Requires ffprobe and ffmpeg.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);
const site = process.env.MANTICE_PAGES_PORT ? 'http://127.0.0.1:' + process.env.MANTICE_PAGES_PORT : root;

async function verify() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e); });
    page.on('websocket', socket => errors.push(socket.url()));
    await page.route(url => ![root, site].includes(url.origin), route => route.abort());
    await page.route(/\/api\/(render|preview)/, route => {
      errors.push(route.request().url());
      return route.abort();
    });
    if (site !== root) await page.addInitScript(base => { window.MANTICE_API_BASE = base; }, root);
    await page.goto(site);
    await page.waitForFunction(() => browserPreset && currentParams);
    assert.equal(await page.locator('#playback-engine').count(), 0);
    await page.evaluate(async () => {
      await loadPreset(allPresets.find(p => p.name === 'Grain Cloud').path);
      await doPreview();
    });
    await page.waitForFunction(() => browserSession?.started &&
      [...document.querySelectorAll('.layer-meter')].some(bar => parseFloat(bar.style.width) > 0));
    await page.evaluate(async () => {
      stopAudio();
      if ([...document.querySelectorAll('.layer-meter')].some(bar => parseFloat(bar.style.width))) {
        throw Error('Meter still active after Stop');
      }
      await loadPreset(allPresets.find(p => p.name === 'Simple Drone').path);
      $('seed-value').value = 314;
      setToggle('seed-lock', true);
      $('duration').value = 5;
      $('shimmer-wet').value = 0.4;
      $('flanger-wet').value = 0.3;
      Object.assign(currentParams.layers[0], {phaser_wet:0.6, distortion_drive:0.5});
    });
    for (const journey of [false,true]) {
      if (journey) await page.evaluate(() => {
        currentJourney.steps = ['Simple Drone','Glacial Pressure'].map(name => ({
          presetPath:allPresets.find(p => p.name === name).path, holdMin:1/60, morphMin:0.05,
        }));
        currentJourney.steps[0].presetParams = collectParams();
        renderJourneyCard();
      });
      for (const hires of [false,true]) {
        let reference;
        for (const format of ['wav','flac','ogg','mp3']) {
          const download = page.waitForEvent('download', {timeout:60000});
          const status = await page.evaluate(async ({format,hires}) => {
            $('format').value = format;
            setToggle('hires-toggle', hires);
            await doRender();
            return $('status').textContent;
          }, {format,hires});
          console.log(journey ? 'Journey' : 'Preset', hires ? 'Hi-Res' : 'Standard', format, status);
          if (!status.includes('✓')) {
            download.catch(() => {});
            throw Error(status);
          }
          const file = await download;
          assert(file.suggestedFilename().endsWith('.' + format));
          const path = await file.path();
          const stream = JSON.parse(execFileSync('ffprobe', [
            '-v','error','-show_streams','-of','json',path,
          ])).streams[0];
          const rate = hires || journey ? 48000 : 22050;
          assert.equal(stream.channels, 2);
          assert.equal(Number(stream.sample_rate), rate);
          assert.equal(stream.codec_name, {wav:hires?'pcm_s24le':'pcm_s16le',flac:'flac',ogg:'vorbis',mp3:'mp3'}[format]);
          assert(Math.abs(Number(stream.duration) - 5) < 0.15);
          const pcm = execFileSync('ffmpeg', ['-v','error','-xerror','-i',path,'-f','s24le','-'], {maxBuffer:2000000});
          assert(pcm.some(Boolean));
          assert(Math.abs(pcm.length / (6 * rate) - 5) < 0.15);
          if (format === 'wav') {
            assert.equal(pcm.length, 5 * rate * 6);
            reference = pcm;
          }
          if (format === 'flac') {
            assert.equal(Number(stream.bits_per_raw_sample), hires ? 24 : 16);
            assert(pcm.equals(reference), 'FLAC did not preserve the WAV samples');
          }
          assert.deepEqual(errors, []);
        }
      }
    }
  } finally { await browser.close(); }
}
verify().catch(e => { console.error(e); process.exitCode = 1; });
