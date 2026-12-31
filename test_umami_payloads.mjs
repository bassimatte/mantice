import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

// Exercise the real tracker without loading Umami or sending events.
function tracker(path) {
  const html = readFileSync(new URL(path, import.meta.url), 'utf8');
  const start = html.indexOf('const MANTICE_ANALYTICS_HOST');
  const end = html.indexOf('initAnalytics();', start);
  assert.ok(start >= 0 && end > start);
  const events = [];
  const window = {};
  let onLoad;
  const script = {dataset: {}, addEventListener(type, fn) { if (type === 'load') onLoad = fn; }};
  const document = {querySelector: () => null, createElement: () => script, head: {appendChild() {}}};
  const track = runInNewContext(html.slice(start, end) + '\ninitAnalytics(); trackUsage;', {
    location: new URL('https://bassimatte.github.io/mantice/'), document, window,
    navigator: {}, errorMonitor: {action() {}},
  });
  function load() {
    window.umami = {track: (name, data) => events.push([name, {...data}])};
    onLoad();
  }
  return {events, track, load};
}

for (const path of ['docs/index.html', 'engine/static/index.html']) {
  test(path + ' preserves all three milestones through the pending queue', () => {
    const {events, track, load} = tracker(path);
    const context = {source: 'official'};
    for (const duration of ['30s', '2m', '5m']) {
      track('playback_milestone', {...context, duration, filename: 'private'});
    }
    assert.equal(events.length, 0);
    load();
    assert.deepEqual(events, ['30s', '2m', '5m'].map(t => ['mantice_playback_milestone_' + t, context]));
    track('playback_milestone', {...context, duration: 'private'});
    assert.ok(!JSON.stringify(events).includes('private'));
  });
  test(path + ' counts the support link once and keeps dismissal actions', () => {
    const {events, track, load} = tracker(path);
    load();
    track('support_link_opened', {source: 'prompt'});
    for (const action of ['opened', 'later', 'closed', 'opted_out']) track('support_action', {action});
    assert.deepEqual(events, [
      ['mantice_support_link_opened', {source: 'prompt'}],
      ...['later', 'closed', 'opted_out'].map(action => ['mantice_support_action', {action}]),
    ]);
  });
  test(path + ' preserves every combination of engines and each guide step', () => {
    const {events, track, load} = tracker(path);
    load();
    const keys = ['fm', 'subtractive', 'granular', 'wavetable'];
    const values = new Set();
    for (let mask = 0; mask < 16; ++mask) {
      const flags = Object.fromEntries(keys.map((key, i) => [key, mask & (1 << i) ? 'on' : 'off']));
      track('generator_completed', {mood: 'dark', ...flags});
      const selected = keys.filter(key => flags[key] === 'on');
      const engines = selected.join('+') || 'none';
      assert.deepEqual(events.pop(), ['mantice_generator_completed', {mood: 'dark', engines}]);
      values.add(engines);
    }
    assert.equal(values.size, 16);
    const props = {guide: 'first_breath', chapter: 'core'};
    track('guide_started', props);
    for (let step = 1; step <= 7; step++) track('guide_step_reached', {...props, step});
    track('guide_completed', props);
    assert.equal(events.length, 9);
    assert.equal(events.reduce((cost, [, data]) => cost + 1 + Object.keys(data).length, 0), 25);
    assert.deepEqual(events[5], ['mantice_guide_step_reached', {chapter: 'core', step: '5'}]);
  });
}
