// src/utils/passwordHash.js
// bcrypt for admin/employer passwords, run OFF the main thread.
//
// bcryptjs (pure JS) does the ~400 ms cost-12 hash on Node's single event-loop
// thread, freezing every other request during login bursts. Native `bcrypt`
// runs in libuv's thread pool instead. Hashes are interchangeable ($2a/$2b),
// so existing passwords keep working. Falls back to bcryptjs if the native
// module can't load (e.g. an unusual build environment).
import bcryptjs from "bcryptjs";

export const BCRYPT_COST = 12; // unchanged: security is not weakened

let impl = bcryptjs;
let native = false;
try {
  impl = (await import("bcrypt")).default;
  native = true;
} catch (err) {
  console.warn(JSON.stringify({ level: "warn", msg: "native bcrypt unavailable, using bcryptjs", error: err.message }));
}
export const usingNativeBcrypt = () => native;

// Cap concurrent hashes so a login burst queues instead of occupying every
// thread-pool thread (also used by zlib compression and fs).
const MAX_CONCURRENT = Math.max(1, Number(process.env.BCRYPT_CONCURRENCY) || 2);
let active = 0;
const waiters = [];
const run = async (fn) => {
  if (active >= MAX_CONCURRENT) await new Promise((resolve) => waiters.push(resolve));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiters.shift()?.();
  }
};

export const hashPassword = (plain) => run(() => impl.hash(String(plain), BCRYPT_COST));
export const verifyPassword = (plain, hash) => run(() => impl.compare(String(plain), String(hash || "")));
export const hashQueueStats = () => ({ active, waiting: waiters.length, native });
