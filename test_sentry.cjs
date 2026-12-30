// Pass the pinned bundle as argv[2]. All event requests are intercepted locally.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const local = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    for (const mode of ['off','private','dnt','enabled','production','fork','production-dnt']) {
      const pages = mode.startsWith('production') || mode === 'fork';
      const enabled = mode === 'enabled' || mode === 'production';
      const environment = pages ? 'production' : 'dev';
      const root = pages ? 'https://' + (mode === 'fork' ? 'fork' : 'bassimatte') + '.github.io/mantice' : local;
      const page = await browser.newPage();
      const events = [];
      let loads = 0;
      if (mode.endsWith('dnt')) await page.addInitScript(() =>
        Object.defineProperty(navigator, 'doNotTrack', {value:'1'}));
      if (mode === 'private') await page.addInitScript(() =>
        Object.defineProperty(navigator, 'globalPrivacyControl', {value:true}));
      await page.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname === (pages ? '/mantice/data/version.json' : '/api/version')) return route.fulfill({json:{
          sha:'abcdef123', sentryEnvironment:pages ? 'production' : undefined, sentryDsn:mode === 'off' ? undefined :
            'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa@o1.ingest.sentry.io/123',
        }});
        if (pages && url.href.startsWith(root + '/')) {
          const path = url.pathname.slice('/mantice'.length);
          const response = await page.request.get(local + path);
          if (path !== '/') return route.fulfill({response});
          const body = (await response.text()).replace('</head>',
            '<script>window.MANTICE_PAGES={sharedBranch:"main"}</script></head>');
          return route.fulfill({response, body});
        }
        if (url.origin === local) return route.continue();
        if (url.hostname === 'browser.sentry-cdn.com') {
          loads++;
          return route.fulfill({path:process.argv[2], contentType:'application/javascript',
            headers:{'Access-Control-Allow-Origin':'*'}});
        }
        if (url.hostname === 'o1.ingest.sentry.io') {
          if (request.method() === 'POST') events.push(request.postData());
          return route.fulfill({status:events.length === 7 ? 503 : 200, json:{}, headers:{'Access-Control-Allow-Origin':'*'}});
        }
        return route.abort();
      });
      await page.goto(root + '/?privateToken=secret-name');
      await page.waitForFunction(() => document.getElementById('app-version-link').textContent === 'abcdef1');
      await page.route('**/browser-audio/test.mjs*', route => route.fulfill({contentType:'application/javascript', body:`
        errorMonitor.report('export', new DOMException('cancel','AbortError'));
        for (let i=0; i<2; i++) errorMonitor.report('playback', undefined, 'config', 'edit',
          {field:'filter_lfo_shape',rule:'choice',value:'secret-name'});
        errorMonitor.report('journey-playback', Object.assign(new DOMException('secret-name','EncodingError'),
          {audioStage:'pcm_decode', stepNumber:2, configReason:'secret-name', stepTypes:['fm','secret-name','granular']}));
        errorMonitor.report('playback', Object.assign(new Error('secret-name'),
          {name:'secret-name', audioStage:'secret-name'}), 'worker_start', 'layer_count',
          {field:'secret-name',rule:'secret-name'});
        errorMonitor.report('export', new Error('secret-name'), 'secret-name', 'secret-name');
        setTimeout(() => { throw new TypeError('secret-name'); }, 0);
        Promise.reject(new TypeError('Failed to fetch secret-name'));
      `}));
      await page.addScriptTag({url:root + '/browser-audio/test.mjs?privateToken=secret-name'});
      if (enabled) {
        await page.waitForFunction(() => window.Sentry?.getClient(), null, {timeout:5000});
        await page.evaluate(() => Sentry.flush(3000));
      }
      await page.waitForTimeout(300);
      assert.equal(loads, enabled ? 1 : 0);
      assert.equal(events.length, enabled ? 6 : 0);
      assert.equal(events.filter(body => JSON.parse(body.split('\n')[2]).level === 'warning').length,
        events.length ? 1 : 0);
      for (const body of events) {
        assert.doesNotMatch(body, /secret-name|privateToken|breadcrumbs/);
        const event = JSON.parse(body.split('\n')[2]);
        assert.equal(event.release, 'mantice@abcdef123');
        assert.equal(event.environment, environment);
        if (event.level === 'warning') {
          assert.equal(event.message, 'Preset validation');
          assert.equal(event.tags.validation_field, 'filter_lfo_shape');
          assert.equal(event.tags.validation_rule, 'choice');
          assert.equal(event.tags.config_operation, 'edit');
          assert.deepEqual(event.fingerprint, ['preset-validation',event.environment,'filter_lfo_shape','choice']);
          assert.ok(!event.exception && !event.user && !event.request);
          continue;
        }
        assert.deepEqual(event.fingerprint, pages ? ['{{ default }}', 'production'] : undefined);
        if (event.tags.workflow === 'journey-playback') {
          assert.equal(event.tags.audio_exception,'EncodingError');
          assert.equal(event.tags.audio_stage,'pcm_decode');
          assert.equal(event.tags.journey_step,'2');
          assert.equal(event.tags.config_reason,undefined);
          assert.equal(event.tags.audio_phase,'starting');
          assert.equal(event.tags.synthesis,'fm,granular');
          assert.equal(event.tags.source,'journey');
          assert.ok(!event.tags.effects && !event.user && !event.request);
          continue;
        }
        assert.ok(['uncaught','rejection','export','playback'].includes(event.tags.workflow));
        assert.ok(event.exception.values[0].stacktrace.frames.some(f =>
          f.filename === (pages ? '/mantice' : '') + '/browser-audio/test.mjs' && f.lineno));
        assert.equal(event.tags.rejection_kind, event.tags.workflow === 'rejection' ? 'network' : undefined);
        assert.equal(event.tags.playback_reason, event.tags.workflow === 'playback' ? 'worker_start' : undefined);
        assert.equal(event.tags.config_operation, event.tags.workflow === 'playback' ? 'layer_count' : undefined);
        assert.ok(!event.user && !event.request);
      }
      assert.equal(await page.locator('#btn-problem').evaluate(el => el.style.display !== 'none'), enabled);
      if (enabled) {
        await page.evaluate(() => document.getElementById('btn-problem').click());
        const input = page.locator('#problem-dialog textarea');
        await input.fill('   ');
        await page.click('#problem-dialog [type=submit]');
        assert.equal(events.length, 6);
        await input.fill('Test audio issue');
        await page.click('#problem-dialog [type=submit]');
        const status = page.locator('#problem-dialog [role=status]');
        await status.filter({hasText:'Delivery unconfirmed'}).waitFor({timeout:4000});
        assert.equal(await input.inputValue(), 'Test audio issue');
        await page.click('#problem-dialog [type=submit]');
        await status.filter({hasText:'Report sent'}).waitFor({timeout:4000});
        assert.equal(await input.inputValue(), '');
        assert.equal(events.length, 8);
        assert.doesNotMatch(events[6], /secret-name|privateToken|breadcrumbs/);
        const feedback = JSON.parse(events[6].split('\n')[2]);
        assert.equal(feedback.contexts.feedback.message, 'Test audio issue');
        assert.equal(feedback.environment, environment);
        assert.equal(feedback.release, 'mantice@abcdef123');
        assert.match(await page.textContent('#problem-dialog [role=status]'), /Report sent/);
      }
      await page.close();
      console.log(mode, events.length);
    }
  } finally { await browser.close(); }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
