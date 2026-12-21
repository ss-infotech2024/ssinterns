// src/routes/systemRoutes.js  ->  /api/system
//   GET /live    no auth, minimal: for Render health checks / uptime monitors
//   GET /health  ADMIN ONLY: CPU, memory, event loop, DB pool, requests, queue
import { Router } from "express";
import mongoose from "mongoose";
import { metrics } from "../utils/metrics.js";
import { recentAlerts } from "../utils/logger.js";
import { redisStatus } from "../utils/redis.js";
import { queueStats } from "../jobs/queue.js";
import { hashQueueStats } from "../utils/passwordHash.js";
import { adminOnlyStaff } from "../middleware/roles.js";

const router = Router();

// Liveness + DB readiness. Deliberately reveals nothing else.
router.get("/live", (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({ ok: dbUp });
});

router.get("/health", ...adminOnlyStaff, async (req, res) => {
  const t = process.hrtime.bigint();
  let dbPingMs = null;
  try {
    await mongoose.connection.db.admin().ping();
    dbPingMs = Number(process.hrtime.bigint() - t) / 1e6;
  } catch {
    dbPingMs = null;
  }
  const [queue] = await Promise.all([queueStats().catch(() => null)]);
  const snap = metrics.snapshot();
  res.json({
    success: true,
    at: new Date().toISOString(),
    ...snap,
    database: { ...snap.database, pingMs: dbPingMs === null ? null : Number(dbPingMs.toFixed(1)), state: mongoose.connection.readyState === 1 ? "connected" : "disconnected" },
    redis: redisStatus(),
    passwordHashing: hashQueueStats(),
    queue,
    alerts: recentAlerts.slice(0, 20),
    node: process.version,
  });
});

export default router;
