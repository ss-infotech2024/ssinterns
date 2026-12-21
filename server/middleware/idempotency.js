// src/middleware/idempotency.js
// Honors the standard "Idempotency-Key" header on POST/PATCH/PUT/DELETE.
//   first request  -> runs normally; its response is stored for 10 minutes
//   duplicate while the first is running -> 409
//   duplicate after it finished -> the stored response is replayed (not re-run)
// Without the header nothing changes. Keys are scoped to the caller, so one
// user's key can never replay another user's response.
import jwt from "jsonwebtoken";
import { redis } from "../utils/redis.js";

const TTL_MS = 10 * 60_000;
const memory = new Map(); // key -> { state, status, body, expiresAt }
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of memory) if (v.expiresAt <= now) memory.delete(k);
}, 60_000).unref();

const scopeOf = (req) => {
  const h = req.headers.authorization || "";
  const d = h.startsWith("Bearer ") ? jwt.decode(h.slice(7)) : null;
  return d?.id ? `u:${d.id}` : `ip:${req.ip}`;
};

const store = {
  async claim(key) {
    const r = redis();
    if (r) {
      const ok = await r.set(`idem:${key}`, JSON.stringify({ state: "pending" }), "PX", TTL_MS, "NX");
      if (ok) return null;
      return JSON.parse((await r.get(`idem:${key}`)) || '{"state":"pending"}');
    }
    const e = memory.get(key);
    if (e && e.expiresAt > Date.now()) return e;
    memory.set(key, { state: "pending", expiresAt: Date.now() + TTL_MS });
    return null;
  },
  async save(key, value) {
    const r = redis();
    if (r) return r.set(`idem:${key}`, JSON.stringify(value), "PX", TTL_MS).catch(() => {});
    memory.set(key, { ...value, expiresAt: Date.now() + TTL_MS });
  },
  async drop(key) {
    const r = redis();
    if (r) return r.del(`idem:${key}`).catch(() => {});
    memory.delete(key);
  },
};

export const idempotency = async (req, res, next) => {
  const header = req.get("idempotency-key");
  if (!header || !["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) return next();
  if (!/^[\w-]{8,100}$/.test(header)) {
    return res.status(400).json({ success: false, message: "Invalid Idempotency-Key header" });
  }
  const key = `${scopeOf(req)}:${req.method}:${req.baseUrl}${req.path}:${header}`;

  let existing;
  try {
    existing = await store.claim(key);
  } catch {
    return next(); // store unavailable: behave as if no key was sent
  }
  if (existing?.state === "pending") {
    return res.status(409).json({ success: false, message: "This request is already being processed." });
  }
  if (existing?.state === "done") {
    res.setHeader("Idempotent-Replay", "true");
    return res.status(existing.status).json(existing.body);
  }

  // Capture the response so a duplicate can be answered from it
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    // Only remember outcomes; let retries of server errors run again
    if (res.statusCode < 500) store.save(key, { state: "done", status: res.statusCode, body });
    else store.drop(key);
    return originalJson(body);
  };
  res.on("close", () => {
    if (!res.writableFinished) store.drop(key); // aborted before a response
  });
  next();
};
