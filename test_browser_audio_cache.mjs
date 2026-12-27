import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleCache} from './engine/static/browser-audio/sample-cache.mjs';

test('concurrent consumers share work and can retry a failed decode', async () => {
  const get = sampleCache();
  let calls = 0;
  const fail = async () => { calls++; throw Error('decode failed'); };
  const first = get('x', fail);
  assert.equal(first, get('x', fail));
  await assert.rejects(first, /decode failed/);
  assert.equal(calls, 1);
  const sample = new Float32Array([0.75]);
  assert.equal(await get('x', () => sample), sample);
  assert.equal(await get('x', fail), sample);
});

test('sample cache evicts by bytes and recency, skipping oversized arrays', async () => {
  const get = sampleCache(12);
  const load = (key, size = 1) => get(key, () => new Float32Array(size));
  const a = await load('a', 2);
  const b = await load('b');
  assert.equal(await load('a'), a);
  await load('c');
  assert.notEqual(await load('large', 4), await load('large', 4));
  assert.equal(await load('a'), a);
  assert.notEqual(await load('b'), b);
});

import {decodeSample} from './engine/static/browser-audio/audio-decode.mjs';

test('sample recovery leaves working decoders, user assets and cancellations alone', async t => {
  const request = t.mock.method(globalThis, 'fetch', () => { throw Error('unexpected network request'); });
  const bytes = new ArrayBuffer(8);
  assert.equal(await decodeSample({decodeAudioData:async value => value}, bytes, 'ice.ogg'), bytes);
  for (const [source, name] of [['ice.ogg','AbortError'],['freesound_cache/browser-name.ogg','EncodingError'],
    ['../private.ogg','NotSupportedError'],['test.wav','EncodingError']]) {
    const decoder = {decodeAudioData:async () => {throw new DOMException('private',name);}};
    await assert.rejects(decodeSample(decoder, bytes, source), {name, audioStage:'sample_decode'});
  }
  assert.equal(request.mock.callCount(), 0);
});
