// src/middleware/requestContext.js
// Request IDs, timing/metrics, structured access logs, request timeouts and
// load shedding. Mounted first, before body parsing and routes.
import crypto from "crypto";
import { metrics } from "../utils/metrics.js";
import { log } from "../utils/logger.js";

const TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS) || 30_000;
// Above this many in-flight requests, answer 503 immediately instead of
// queueing more work than the process can finish (keeps health checks and
// already-accepted requests fast during floods).
const MAX_ACTIVE = Number(process.env.MAX_ACTIVE_REQUESTS) || 300;
const SLOW_MS = Number(process.env.SLOW_REQUEST_MS) || 2000;

const routeOf = (req) => (req.route ? `${req.baseUrl}${req.route.path}` : req.baseUrl || "unmatched");

export const requestContext = (req, res, next) => {
  const id = String(req.get("x-request-id") || "").slice(0, 64) || crypto.randomUUID();
  req.id = id;
  res.setHeader("X-Request-Id", id);

  if (metrics.activeRequests >= MAX_ACTIVE && req.path !== "/" && !req.path.startsWith("/api/system/live")) {
    metrics.recordRequest(req.method, "shed", 503, 0);
    res.setHeader("Retry-After", "5");
    return res.status(503).json({ success: false, message: "Server is busy. Please retry in a few seconds.", requestId: id });
  }

  const start = process.hrtime.bigint();
  metrics.activeRequests++;
  let finished = false;

  const timer = setTimeout(() => {
    if (res.headersSent) return;
    metrics.totals.timeouts++;
    log.warn("request timeout", { requestId: id, method: req.method, path: req.originalUrl.split("?")[0] });
    res.status(503).json({ success: false, message: "The request took too long. Please try again.", requestId: id });
  }, TIMEOUT_MS);

  const done = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    metrics.activeRequests--;
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    metrics.recordRequest(req.method, routeOf(req), res.statusCode, ms);
    if (res.statusCode >= 500 || ms > SLOW_MS) {
      log[res.statusCode >= 500 ? "error" : "warn"]("request", {
        requestId: id, method: req.method, route: routeOf(req), status: res.statusCode, ms: Math.round(ms),
        role: req.actor?.role || (req.employee ? "intern" : req.user ? "admin" : "anon"),
      });
    }
  };
  res.on("finish", done);
  res.on("close", done); // client went away: stop counting it as active
  next();
};
