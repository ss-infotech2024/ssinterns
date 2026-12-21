// src/utils/keyLock.js
// Per-key async mutex: calls with the same key run one after another.
// Used for per-intern operations like clock-in, so a double tap can't create
// two records. (Within one instance; the unique DB index covers several.)
const tails = new Map();

export const withKeyLock = async (key, fn) => {
  const prev = tails.get(key) || Promise.resolve();
  let release;
  const mine = new Promise((r) => (release = r));
  const tail = prev.then(() => mine);
  tails.set(key, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (tails.get(key) === tail) tails.delete(key); // no leak once idle
  }
};
