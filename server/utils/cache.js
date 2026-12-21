// src/utils/cache.js
// Short-lived cache with single-flight: when many identical requests arrive at
// once, the expensive computation runs ONCE and every caller gets the result.
// Shared via Redis when REDIS_URL is set; otherwise per instance.
import { redis } from "./redis.js";
import { log } from "./logger.js";

const local = new Map();    // key -> { value, expiresAt }
const inflight = new Map(); // key -> Promise

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of local) if (v.expiresAt <= now) local.delete(k);
}, 60_000).unref();

export const cached = async (key, ttlMs, compute) => {
  const hit = local.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const r = redis();
  if (r) {
    try {
      const raw = await r.get(`cache:${key}`);
      if (raw) {
        const value = JSON.parse(raw);
        local.set(key, { value, expiresAt: Date.now() + Math.min(ttlMs, 5000) });
        return value;
      }
    } catch (err) {
      log.warn("cache read failed", { key, error: err.message });
    }
  }

  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const value = await compute();
      local.set(key, { value, expiresAt: Date.now() + ttlMs });
      if (r) r.set(`cache:${key}`, JSON.stringify(value), "PX", ttlMs).catch(() => {});
      return value;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
};

// Drop cached entries whose key starts with prefix (call after writes)
export const invalidate = async (prefix) => {
  for (const k of local.keys()) if (k.startsWith(prefix)) local.delete(k);
  const r = redis();
  if (r) {
    try {
      const keys = await r.keys(`cache:${prefix}*`);
      if (keys.length) await r.del(...keys);
    } catch {
      // best effort; entries expire on their own
    }
  }
};
