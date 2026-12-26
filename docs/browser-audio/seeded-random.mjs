/* Mantice | Copyright © 2026 Matteo Bassi (bassimat) | Bassimat Software License
 * https://github.com/bassimatte/mantice/blob/main/LICENSE */
export function createMt19937(seed, pythonSeed = false) {
  const size = 624;
  const state = new Uint32Array(size);
  state[0] = pythonSeed ? 19650218 : seed;
  for (let i = 1; i < size; i++) {
    state[i] = Math.imul(1812433253, state[i - 1] ^ (state[i - 1] >>> 30)) + i;
  }
  if (pythonSeed) {
    // CPython seeds integer values through MT19937 init_by_array.
    let i = 1;
    for (let count = 0; count < size; count++) {
      const previous = state[i - 1];
      state[i] = (state[i] ^ Math.imul(previous ^ (previous >>> 30), 1664525)) + seed;
      if (++i === size) {
        state[0] = state[size - 1];
        i = 1;
      }
    }
    for (let count = 0; count < size - 1; count++) {
      const previous = state[i - 1];
      state[i] = (state[i] ^ Math.imul(previous ^ (previous >>> 30), 1566083941)) - i;
      if (++i === size) {
        state[0] = state[size - 1];
        i = 1;
      }
    }
    state[0] = 0x80000000;
  }
  let index = size;

  function word() {
    if (index === size) {
      for (let i = 0; i < size; i++) {
        const joined = (state[i] & 0x80000000) | (state[(i + 1) % size] & 0x7fffffff);
        state[i] = state[(i + 397) % size] ^ (joined >>> 1) ^ ((joined & 1) ? 0x9908b0df : 0);
      }
      index = 0;
    }
    let value = state[index++];
    value ^= value >>> 11;
    value ^= (value << 7) & 0x9d2c5680;
    value ^= (value << 15) & 0xefc60000;
    return (value ^ (value >>> 18)) >>> 0;
  }

  function uniform() {
    return ((word() >>> 5) * 67108864 + (word() >>> 6)) / 9007199254740992;
  }

  return { word, uniform };
}

// NumPy SeedSequence entropy mixing for a single 32-bit seed word.
function numpySeedWords(seed) {
  let hash = 0x43b0d7e5;
  function hashMix(value) {
    value ^= hash;
    hash = Math.imul(hash, 0x931e8875);
    value = Math.imul(value, hash);
    return value ^ (value >>> 16);
  }

  const pool = Uint32Array.from({ length: 4 }, (_, i) => hashMix(i === 0 ? seed : 0));
  for (let from = 0; from < pool.length; from++) {
    for (let to = 0; to < pool.length; to++) {
      if (from === to) continue;
      const mixed = Math.imul(0xca01f9dd, pool[to]) - Math.imul(0x4973f715, hashMix(pool[from]));
      pool[to] = mixed ^ (mixed >>> 16);
    }
  }

  hash = 0x8b51f9dd;
  return Uint32Array.from({ length: 8 }, (_, i) => {
    let value = pool[i % pool.length] ^ hash;
    hash = Math.imul(hash, 0x58f38ded);
    value = Math.imul(value, hash);
    return value ^ (value >>> 16);
  });
}

export function createNumpyPcg64(seed) {
  const words = numpySeedWords(seed);
  const uint64 = i => (BigInt(words[2 * i + 1]) << 32n) | BigInt(words[2 * i]);
  const initial = (uint64(0) << 64n) | uint64(1);
  const sequence = (uint64(2) << 64n) | uint64(3);
  const increment = BigInt.asUintN(128, (sequence << 1n) | 1n);
  const advance = state => BigInt.asUintN(
    128, state * 0x2360ed051fc65da44385df649fccf645n + increment,
  );
  let state = advance(increment + initial);
  return () => {
    state = advance(state);
    const mixed = BigInt.asUintN(64, (state >> 64n) ^ state);
    const rotate = state >> 122n;
    const value = BigInt.asUintN(64, (mixed >> rotate) | (mixed << ((64n - rotate) & 63n)));
    return Number(value >> 11n) / 9007199254740992;
  };
}
