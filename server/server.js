// Load .env before any other module reads process.env at import time
import "dotenv/config";
import express from "express";
import compression from "compression";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import connectDB from "./config/db.js";
import Counter from "./models/counter.js";
import mongoose from "mongoose";
import { requestContext } from "./middleware/requestContext.js";
import { apiLimit, ipFloodLimit } from "./middleware/limits.js";
import { idempotency } from "./middleware/idempotency.js";
import { invalidate } from "./utils/cache.js";
import { initRedis, closeRedis } from "./utils/redis.js";
import { log, alert } from "./utils/logger.js";
import systemRoutes from "./routes/systemRoutes.js";
import jobRoutes from "./routes/jobRoutes.js";
import { startJobWorker, stopJobWorker } from "./jobs/worker.js";

// Routes
import adminRoutes from "./routes/adminRoutes.js";
import employeeRoutes from "./routes/employeeRoutes.js";
import salaryRoute from "./routes/salaryRoute.js";
import attendanceRoutes from "./routes/attendanceRoutes.js";
import studentRoutes from "./routes/student.routes.js";
import Course from "./routes/courses.js";
import clientRoutes from "./routes/clientRoutes.js";
import projectRoutes from "./routes/projectRoutes.js";
import leadRoutes from "./routes/leadRoutes.js";
import expenseRoutes from "./routes/expenseRoutes.js";
import leaveRoutes from "./routes/leaveRoutes.js";
import employerRoutes from "./routes/employerRoutes.js";
import commonInternRoutes from "./routes/commonInternRoutes.js";
import { registrationRouter, publicRouter } from "./routes/registrationRoutes.js";

dotenv.config();

// ESM dirname fix
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Connect MongoDB
connectDB();

// Initialize Counter (safe for production)
const initCounter = async () => {
  try {
    const counter = await Counter.findOne({ _id: "client_project_number" });

    if (!counter) {
      await Counter.create({ _id: "client_project_number", seq: 1000 });
      console.log("Counter initialized → PROJ-001001");
    } else {
      console.log(
        `Counter exists → Next project: PROJ-${String(counter.seq + 1).padStart(6, "0")}`
      );
    }
  } catch (error) {
    console.error("Failed to initialize counter:", error.message);
  }
};

initCounter();

await initRedis();

const app = express();
app.disable("x-powered-by");

// Render sits behind a proxy: use the real client IP for rate limiting
app.set("trust proxy", 1);

// -------------------- CORS CONFIG --------------------
const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:8080",
  "https://ssinterncrm.netlify.app",
  "https://sscrm.skill2success.in",
  "https://internscrm.ssinfotech.co.in",
  "https://ssinterns.vercel.app"
];

// Outside production, also allow any localhost port (Vite may pick 5174, 5175…)
const isLocalDevOrigin = (origin) =>
  process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || "");

app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (allowedOrigins.includes(origin) || isLocalDevOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }

  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, DELETE, PATCH, OPTIONS"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, Idempotency-Key, X-Request-Id"
  );
  // Let the browser read these on cross-origin responses
  res.setHeader("Access-Control-Expose-Headers", "X-Request-Id, Retry-After, Idempotent-Replay, Content-Disposition");
  // Cache the preflight for 10 minutes: without this every cross-origin API
  // call costs an extra OPTIONS request (roughly doubling request volume)
  res.setHeader("Access-Control-Max-Age", "600");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});
// ----------------------------------------------------

// Request id, timing, timeouts, load shedding (after CORS, so even a "busy"
// 503 reaches the browser with CORS headers and is readable)
app.use(requestContext);
// gzip JSON responses above 1 KB (intern lists, exports, dashboards)
app.use(compression({ threshold: 1024 }));

// Parse JSON (2 MB: room for a 1000-row import, still bounded)
app.use(express.json({ limit: "2mb" }));

// API Routes
// API-wide flood protection (per user, plus a generous per-IP backstop)
app.use("/api", ipFloodLimit, apiLimit);
// Duplicate-submission protection for requests carrying an Idempotency-Key
app.use("/api", idempotency);

// Cached dashboard statistics must reflect admin/employer changes at once:
// any successful write to intern, task or registration data clears them.
// (Attendance clock-ins are excluded on purpose: they're the most frequent
// writes, and their dashboard counts may lag by up to the cache TTL.)
const STATS_WRITE_PREFIXES = ["/api/employee", "/api/interns", "/api/registration/submissions", "/api/jobs"];
app.use((req, res, next) => {
  if (req.method !== "GET" && STATS_WRITE_PREFIXES.some((p) => req.originalUrl.startsWith(p))) {
    res.on("finish", () => {
      if (res.statusCode < 400) {
        invalidate("admin-overview");
        invalidate("stats:");
      }
    });
  }
  next();
});

app.use("/api/system", systemRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/employee", employeeRoutes);
app.use("/api/lead", leadRoutes);
app.use("/api/salary", salaryRoute);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/courses", Course);
app.use("/api/expenses", expenseRoutes);
app.use("/api/clients", clientRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/leaves", leaveRoutes);
app.use("/api/employers", employerRoutes);
app.use("/api/interns", commonInternRoutes);
app.use("/api/registration", registrationRouter);
app.use("/api/public", publicRouter);

// -------- Serve Frontend (Optional: if bundled) -------
if (process.env.NODE_ENV === "production") {
  const frontendPath = path.join(__dirname, "client/dist");

  app.use(express.static(frontendPath));

  // Express 5 needs a named wildcard ("*" alone throws at startup)
  app.get("/{*splat}", (req, res) => {
    res.sendFile(path.join(frontendPath, "index.html"));
  });
}
// ----------------------------------------------------

// Health check
app.get("/", (req, res) => {
  res.send("CRM Backend Running 🚀");
});

// Global Error Handler
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || (err.type === "entity.too.large" ? 413 : 500);
  if (status >= 500) {
    const stack = String(err.stack || "").split(/\r?\n/).slice(0, 4).join(" | ");
    log.error("unhandled route error", { requestId: req.id, route: req.originalUrl?.split("?")[0], error: err.message, stack });
  }
  if (res.headersSent) return;
  res.status(status).json({
    success: false,
    // Don't leak internals on unexpected failures; the request id finds the log line
    message: status < 500 ? err.message : "Server error",
    requestId: req.id,
  });
});

// Start Server
const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  log.info("server listening", { port: Number(PORT), pid: process.pid });
});
// Keep idle connections open longer than Render's load balancer does, so it
// never reuses a socket Node has just closed (avoids sporadic 502s)
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// Background jobs run in this process unless a separate worker is deployed
if (process.env.JOBS_INLINE_WORKER !== "false") startJobWorker();

// ---------------- Graceful shutdown ----------------
let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info("shutting down", { signal });
  const force = setTimeout(() => process.exit(1), 25_000);
  force.unref();
  server.close(async () => {
    await stopJobWorker();
    await mongoose.connection.close().catch(() => {});
    await closeRedis();
    log.info("shutdown complete");
    process.exit(0);
  });
  // Stop holding idle keep-alive sockets so close() can finish
  server.closeIdleConnections?.();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  log.error("unhandled promise rejection", { error: String(reason?.message || reason) });
});
process.on("uncaughtException", (err) => {
  alert("uncaught_exception", `Uncaught exception: ${err.message}`);
  shutdown("uncaughtException");
});
