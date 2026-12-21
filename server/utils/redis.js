// src/utils/redis.js
// Optional shared Redis connection (REDIS_URL). Used for rate limiting and
// caching when the app runs as more than one instance. Absent = single-instance
// mode with in-memory equivalents.
import { log, alert } from "./logger.js";

let client = null;
let ready = false;

export const initRedis = async () => {
  const url = process.env.REDIS_URL;
  if (!url) {
    log.info("REDIS_URL not set: rate limits and caches are per-instance (run a single instance)");
    return null;
  }
  const { default: Redis } = await import("ioredis");
  client = new Redis(url, { maxRetriesPerRequest: 2, enableOfflineQueue: false, connectTimeout: 5000, lazyConnect: false });
  client.on("ready", () => { ready = true; log.info("Redis connected"); });
  client.on("error", (err) => {
    if (ready) alert("redis_error", `Redis error: ${err.message}`);
    ready = false;
  });
  return client;
};

// Returns the client only while it is usable
export const redis = () => (client && ready ? client : null);
export const redisStatus = () => (process.env.REDIS_URL ? (ready ? "connected" : "disconnected") : "not configured");
export const closeRedis = async () => { if (client) await client.quit().catch(() => {}); };
