// Pass the pinned bundle as argv[2]. All event requests are intercepted locally.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const root = 'http://127.0.0.1:' + (process.env.MANTICE_TEST_PORT || 8913);

async function verify() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    for (const mode of ['off','private','dnt','enabled']) {
      const page = await browser.newPage();
      const events = [];
      let loads = 0;
      if (mode === 'dnt') await page.addInitScript(() =>
        Object.defineProperty(navigator, 'doNotTrack', {value:'1'}));
      if (mode === 'private') await page.addInitScript(() =>
        Object.defineProperty(navigator, 'globalPrivacyControl', {value:true}));
      await page.route('**/*', route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname === '/api/version') return route.fulfill({json:{
          sha:'abcdef123', sentryDsn:mode === 'off' ? undefined :
            'https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa@o1.ingest.sentry.io/123',
        }});
        if (url.origin === root) return route.continue();
        if (url.hostname === 'browser.sentry-cdn.com') {
          loads++;
          return route.fulfill({path:process.argv[2], contentType:'application/javascript',
            headers:{'Access-Control-Allow-Origin':'*'}});
        }
        if (url.hostname === 'o1.ingest.sentry.io') {
          if (request.method() === 'POST') events.push(request.postData());
          return route.fulfill({json:{}, headers:{'Access-Control-Allow-Origin':'*'}});
        }
        return route.abort();
      });
      await page.goto(root + '/?privateToken=secret-name');
      await page.waitForFunction(() => document.getElementById('app-version-link').textContent === 'abcdef1');
      await page.route('**/browser-audio/test.mjs*', route => route.fulfill({contentType:'application/javascript', body:`
        errorMonitor.report('export', new DOMException('cancel','AbortError'));
        errorMonitor.report('export', new Error('secret-name'));
        setTimeout(() => { throw new TypeError('secret-name'); }, 0);
        Promise.reject(new Error('secret-name'));
      `}));
      await page.addScriptTag({url:root + '/browser-audio/test.mjs?privateToken=secret-name'});
      if (mode === 'enabled') {
        await page.waitForFunction(() => window.Sentry?.getClient(), null, {timeout:5000});
        await page.evaluate(() => Sentry.flush(3000));
      }
      await page.waitForTimeout(300);
      assert.equal(loads, mode === 'enabled' ? 1 : 0);
      assert.equal(events.length, mode === 'enabled' ? 3 : 0);
      for (const body of events) {
        assert.doesNotMatch(body, /secret-name|privateToken|breadcrumbs/);
        const event = JSON.parse(body.split('\n')[2]);
        assert.equal(event.release, 'mantice@abcdef123');
        assert.equal(event.environment, 'dev');
        assert.ok(['uncaught','rejection','export'].includes(event.tags.workflow));
        assert.ok(event.exception.values[0].stacktrace.frames.some(f =>
          f.filename === '/browser-audio/test.mjs' && f.lineno));
        assert.ok(!event.user && !event.request);
      }
      await page.close();
      console.log(mode, events.length);
    }
  } finally { await browser.close(); }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
