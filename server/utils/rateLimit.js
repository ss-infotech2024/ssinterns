// src/utils/rateLimit.js
// Fixed-window rate limiting with a shared store.
//   REDIS_URL set   -> Redis (correct across several app instances)
//   REDIS_URL unset -> in-process memory (correct only with ONE instance)
// If Redis is unreachable the limiter fails OPEN (logs a warning) so an
// infrastructure problem never locks real users out.
import { log } from "./logger.js";
import { redis } from "./redis.js";

const memory = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
}, 60_000).unref();

const hitMemory = (key, windowMs) => {
  const now = Date.now();
  const e = memory.get(key);
  if (!e || e.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowMs });
    return { count: 1, resetAt: now + windowMs };
  }
  e.count++;
  return e;
};

const hitRedis = async (key, windowMs) => {
  const k = `rl:${key}`;
  const res = await redis().multi().incr(k).pexpire(k, windowMs, "NX").pttl(k).exec();
  const count = Number(res[0][1]);
  const ttl = Number(res[2][1]);
  return { count, resetAt: Date.now() + (ttl > 0 ? ttl : windowMs) };
};

export const hit = async (key, windowMs) => {
  if (redis()) {
    try {
      return await hitRedis(key, windowMs);
    } catch (err) {
      log.warn("rate limiter redis error, allowing request", { error: err.message });
      return { count: 0, resetAt: Date.now() + windowMs };
    }
  }
  return hitMemory(key, windowMs);
};

/**
 * rateLimit({ windowMs, max, keyPrefix, key, message })
 * key(req) returns the bucket id (default: client IP). Return null to skip.
 */
export const rateLimit = ({ windowMs, max, keyPrefix = "", key = (req) => req.ip, message = "Too many requests. Please try again later." }) =>
  async (req, res, next) => {
    const id = key(req);
    if (id === null || id === undefined) return next();
    const { count, resetAt } = await hit(`${keyPrefix}:${id}`, windowMs);
    if (count > max) {
      res.setHeader("Retry-After", Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)));
      return res.status(429).json({ success: false, message });
    }
    next();
  };

// Login attempts are counted per IP + identifier, so a whole classroom on one
// Wi-Fi IP can log in, but one account can't be brute-forced.
export const loginKey = (req) => {
  const ident = String(req.body?.email || req.body?.identifier || req.body?.loginId || "").trim().toLowerCase().slice(0, 100);
  return `${req.ip}:${ident}`;
};

const peek = async (key) => {
  if (redis()) {
    try {
      const k = `rl:${key}`;
      const [count, ttl] = await Promise.all([redis().get(k), redis().pttl(k)]);
      return { count: Number(count) || 0, resetAt: Date.now() + (ttl > 0 ? ttl : 0) };
    } catch {
      return { count: 0, resetAt: Date.now() };
    }
  }
  const e = memory.get(key);
  return e && e.resetAt > Date.now() ? e : { count: 0, resetAt: Date.now() };
};

/**
 * Counts only FAILED attempts (responses with one of failStatuses), so normal
 * successful logins never use up the allowance; once `max` failures occur in
 * the window, further attempts get 429 until it resets.
 */
export const failureLimit = ({ windowMs, max, keyPrefix, key, message, failStatuses = [401] }) =>
  async (req, res, next) => {
    const id = key(req);
    if (!id) return next();
    const bucket = `${keyPrefix}:${id}`;
    const { count, resetAt } = await peek(bucket);
    if (count >= max) {
      res.setHeader("Retry-After", Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)));
      return res.status(429).json({ success: false, message });
    }
    res.on("finish", () => {
      if (failStatuses.includes(res.statusCode)) hit(bucket, windowMs).catch(() => {});
    });
    next();
  };
