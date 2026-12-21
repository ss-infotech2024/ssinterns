// src/utils/rateLimit.js
// Minimal in-memory fixed-window rate limiter (no extra dependency).
// Per process: good enough for a single Render instance; resets on restart.
export const rateLimit = ({ windowMs, max, keyPrefix = "", message = "Too many requests. Please try again later." }) => {
  const hits = new Map();

  // Drop expired windows now and then so the map can't grow forever
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, Math.max(windowMs, 60_000)).unref();

  return (req, res, next) => {
    const key = `${keyPrefix}:${req.ip}`;
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000));
      return res.status(429).json({ success: false, message });
    }
    next();
  };
};
