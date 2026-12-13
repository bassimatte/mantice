// Linux integration benchmark. PYTHON must have the Mantice server dependencies.
// No deployed endpoints. Each arm gets a fresh server and browser context.
const assert = require('node:assert/strict');
const {spawn, execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {once} = require('node:events');
const {chromium} = require('playwright');

const ticks = Number(execFileSync('getconf', ['CLK_TCK']));
const seconds = Number(process.env.JOURNEY_SECONDS || 120);
assert(Number.isInteger(seconds) && seconds >= 40 && seconds <= 3600);

function sample(pid) {
  const stat = readFileSync('/proc/' + pid + '/stat', 'utf8').split(' ');
  const status = readFileSync('/proc/' + pid + '/status', 'utf8');
  return {
    cpu: (+stat[13] + +stat[14]) / ticks,
    rssMiB: Number(status.match(/VmRSS:\s+(\d+)/)[1]) / 1024,
  };
}

async function run(browser, engine) {
  const server = spawn(process.env.PYTHON || 'python3', [
    '-c', [
      'import uvicorn',
      'from engine.web_server import app, ws_journey',
      // Only this isolated reference process exposes the old audio socket.
      engine === 'python' ? "app.add_api_websocket_route('/ws/journey', ws_journey)" : '',
      "uvicorn.run(app,host='127.0.0.1',port=0,access_log=False)",
    ].join('\n'),
  ], {env:{...process.env, GITHUB_BRANCH:'dev', PYTHONDONTWRITEBYTECODE:'1'},
    stdio:['ignore','ignore','pipe']});
  let page, timer;
  try {
    let output = '';
    for await (const chunk of server.stderr.iterator({destroyOnReturn:false})) {
      output += chunk;
      if (output.includes('Uvicorn running on')) break;
    }
    const root = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert(root, output);
    server.stderr.on('data', chunk => process.stderr.write(chunk));
    page = await browser.newPage();
    const errors = [], bodies = [], heaps = [];
    let pcm = 0, sockets = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.text().includes('[browser journey')) console.warn(m.text()); });
    await page.route(url => url.origin !== root, route => route.abort());
    await page.goto(root);
    await page.waitForFunction(() => browserPreset && currentParams);
    await page.waitForLoadState('networkidle');
    await page.evaluate(({engine, seconds}) => {
      if (engine === 'python') {
        window.reference = () => {
          const socket = new WebSocket('ws://' + location.host + '/ws/journey');
          socket.onopen = () => socket.send(JSON.stringify({..._journeyPayload(false),action:'start'}));
          socket.onmessage = ({data}) => {
            if (typeof data === 'string' && JSON.parse(data).status === 'done') {
              setStatus('Journey complete');
              socket.close();
            }
          };
        };
      }
      currentSeed = 41004;
      $('seed-value').value = currentSeed;
      setToggle('seed-lock', true);
      currentJourney.loop = 'pingpong';
      currentJourney.steps = ['Simple Drone','Grain Cloud','Glacial Pressure'].map(name => ({
        presetPath: allPresets.find(p => p.source === 'official' && p.name === name).path,
        holdMin:(seconds - 20) / 300, morphMin:5/60,
      }));
      renderJourneyCard();
      if (Math.abs(_journeyTotalSeconds() - seconds) > 1e-6) throw Error('Wrong duration');
      if (engine !== 'browser') return;
      const stats = window.stats = {frames:0, minLead:Infinity, maxQueue:0, queue:0,
        rows:[], samples:0, silent:0, gaps:0};
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(when, ...args) {
        if (this.context === streamingCtx) {
          const ctx = this.context;
          if (!stats.frames) {
            stats.start = when;
            stats.rate = ctx.sampleRate;
            stats.startupMs = performance.now() - window.requested + 1000 * (when - ctx.currentTime);
          }
          if (Math.abs((when - stats.start) * stats.rate - stats.frames) > 0.5) stats.gaps++;
          stats.frames += this.buffer.length;
          stats.minLead = Math.min(stats.minLead, when - ctx.currentTime);
          stats.maxQueue = Math.max(stats.maxQueue, ++stats.queue);
          this.addEventListener('ended', () => stats.queue--, {once:true});
        }
        return start.call(this, when, ...args);
      };
      window.monitor = setInterval(() => {
        if (!isStreaming || !stats.frames || streamingCtx.currentTime < stats.start + 0.2) return;
        const {meter, meterData} = monitorOutputsByContext.get(streamingCtx);
        meter.getFloatTimeDomainData(meterData);
        stats.samples++;
        if (!meterData.every(Number.isFinite) || !meterData.some(x => Math.abs(x) > 1e-7)) stats.silent++;
        if (stats.rows.at(-1) !== _currentMorphingStep) stats.rows.push(_currentMorphingStep);
      }, 250);
    }, {engine, seconds});
    page.on('websocket', socket => {
      sockets++;
      socket.on('framereceived', ({payload}) => {
        if (Buffer.isBuffer(payload)) pcm += payload.length;
        else if (JSON.parse(payload).error) errors.push(payload);
      });
    });
    page.on('requestfinished', request => {
      if (request.url().startsWith(root + '/')) bodies.push(request.sizes().then(s => s.responseBodySize));
    });
    const cdp = await page.context().newCDPSession(page);
    const before = sample(server.pid);
    let peak = before.rssMiB;
    timer = setInterval(() => { peak = Math.max(peak, sample(server.pid).rssMiB); }, 200);
    const started = Date.now();
    await page.evaluate(() => { window.requested = performance.now(); if (window.reference) window.reference(); else void doPreview(); });
    let next = 10;
    while (true) {
      await page.waitForTimeout(500);
      const elapsed = (Date.now() - started) / 1000;
      const status = await page.textContent('#status');
      assert.deepEqual(errors, []);
      if (engine === 'browser') assert.equal(sockets, 0, 'Journey fell back to Python');
      if (status === 'Journey complete') break;
      assert(elapsed < seconds + 45, status);
      if (elapsed >= next) {
        const heap = await cdp.send('Runtime.getHeapUsage');
        heaps.push(Math.round(heap.usedSize / 1024 / 1024 * 10) / 10);
        console.log(engine, next, status, 'page heap MiB', heaps.at(-1));
        next += 10;
      }
    }
    const after = sample(server.pid);
    const stats = await page.evaluate(() => {
      clearInterval(window.monitor);
      const clean = !streamingCtx && !isStreaming && !journeyController && _currentMorphingStep === -1;
      stopAudio();
      return {...window.stats, clean};
    });
    const http = (await Promise.all(bodies)).reduce((a,b) => a+b, 0);
    const result = {engine, seconds, wallSeconds:(Date.now()-started)/1000,
      cpuSeconds:+(after.cpu-before.cpu).toFixed(2), baselineMiB:before.rssMiB,
      peakMiB:Math.max(peak,after.rssMiB), http, pcm, sockets, heaps, stats};
    console.log(JSON.stringify(result));
    if (engine === 'python') {
      assert.equal(sockets, 1);
      assert(Math.abs(pcm - 22050 * 4 * seconds) <= 4 * 9);
    } else {
      assert(http > 0);
      assert.equal(stats.frames, seconds * stats.rate);
      assert.deepEqual(stats.rows, [0,1,2,1,0]);
      assert(stats.clean && stats.queue === 0 && stats.maxQueue <= 10);
      assert(stats.minLead >= 0 && stats.gaps === 0);
      assert(stats.samples >= seconds * 3 && stats.silent === 0);
      assert.equal(page.workers().length, 0);
    }
    return result;
  } finally {
    clearInterval(timer);
    await page?.close();
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
  }
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'});
  try {
    console.log('Chromium', browser.version());
    const python = await run(browser, 'python');
    const local = await run(browser, 'browser');
    console.log('Local payload bytes avoided', python.http + python.pcm - local.http - local.pcm);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
