// src/utils/metrics.js
// In-process metrics for the admin System Health page. Per instance: with
// several instances each reports its own numbers (shown with the instance id).
import os from "os";
import { monitorEventLoopDelay } from "perf_hooks";
import { alert } from "./logger.js";

// Samples include the sampling interval itself; subtract it to report real delay
const LOOP_RES_MS = 10;
const loop = monitorEventLoopDelay({ resolution: LOOP_RES_MS });
const lagMs = (ns) => Math.max(0, Number((ns / 1e6 - LOOP_RES_MS).toFixed(1)));
loop.enable();

const WINDOW_MS = 5 * 60_000; // rolling window for rates and percentiles
const startedAt = Date.now();

// Fixed-size ring of recent request samples (bounded memory)
const MAX_SAMPLES = 5000;
const samples = [];
const routeStats = new Map(); // "GET /api/interns" -> { count, errors, totalMs }

const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};

export const metrics = {
  activeRequests: 0,
  totals: { requests: 0, errors4xx: 0, errors5xx: 0, timeouts: 0 },
  db: { connected: false },
  pool: { checkedOut: 0, total: 0, max: 0, checkoutFailures: 0 },
  queries: { count: 0, failed: 0, slow: 0, totalMs: 0, recent: [] },

  recordRequest(method, route, status, ms) {
    this.totals.requests++;
    if (status >= 500) this.totals.errors5xx++;
    else if (status >= 400) this.totals.errors4xx++;
    samples.push({ t: Date.now(), ms, status });
    if (samples.length > MAX_SAMPLES) samples.shift();
    // Route keys use the matched pattern (ids collapsed) so the map stays small
    const key = `${method} ${route}`;
    const r = routeStats.get(key) || { count: 0, errors: 0, totalMs: 0, maxMs: 0 };
    r.count++; r.totalMs += ms; r.maxMs = Math.max(r.maxMs, ms);
    if (status >= 500) r.errors++;
    if (routeStats.size < 300 || routeStats.has(key)) routeStats.set(key, r);
  },

  recordQuery(command, ms, failed = false) {
    const q = this.queries;
    q.count++; q.totalMs += ms;
    if (failed) q.failed++;
    if (ms > 200) q.slow++;
    q.recent.push(ms);
    if (q.recent.length > 2000) q.recent.shift();
  },

  snapshot() {
    const now = Date.now();
    while (samples.length && samples[0].t < now - WINDOW_MS) samples.shift();
    const durations = samples.map((s) => s.ms);
    const windowSec = Math.min(WINDOW_MS, now - startedAt) / 1000 || 1;
    const errors5xx = samples.filter((s) => s.status >= 500).length;
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    const load = os.loadavg();
    return {
      instance: `${os.hostname()}:${process.pid}`,
      uptimeSec: Math.round(process.uptime()),
      cpu: {
        cores: os.cpus().length,
        loadAvg1m: Number(load[0].toFixed(2)),
        processCpuSec: Number(((cpu.user + cpu.system) / 1e6).toFixed(1)),
        processPercent: this._cpuPercent,
      },
      memory: {
        rssMB: Math.round(mem.rss / 1e6),
        heapUsedMB: Math.round(mem.heapUsed / 1e6),
        heapTotalMB: Math.round(mem.heapTotal / 1e6),
        systemFreeMB: Math.round(os.freemem() / 1e6),
        systemTotalMB: Math.round(os.totalmem() / 1e6),
      },
      eventLoop: {
        meanMs: lagMs(loop.mean),
        p99Ms: lagMs(loop.percentile(99)),
        maxMs: lagMs(loop.max),
      },
      requests: {
        active: this.activeRequests,
        ...this.totals,
        last5m: {
          count: samples.length,
          perSecond: Number((samples.length / windowSec).toFixed(2)),
          errors5xx,
          errorRate: samples.length ? Number(((errors5xx / samples.length) * 100).toFixed(2)) : 0,
          p50Ms: pct(durations, 50), p95Ms: pct(durations, 95), p99Ms: pct(durations, 99),
        },
        slowestRoutes: [...routeStats.entries()]
          .map(([route, r]) => ({ route, count: r.count, avgMs: Math.round(r.totalMs / r.count), maxMs: Math.round(r.maxMs), errors: r.errors }))
          .sort((a, b) => b.avgMs - a.avgMs).slice(0, 10),
      },
      database: {
        connected: this.db.connected,
        pool: { ...this.pool },
        queries: {
          count: this.queries.count, failed: this.queries.failed, slowOver200ms: this.queries.slow,
          avgMs: this.queries.count ? Number((this.queries.totalMs / this.queries.count).toFixed(1)) : 0,
          p95Ms: pct(this.queries.recent, 95),
        },
      },
    };
  },
};

// CPU % of this process, sampled every 5 s; also watch for abnormal states
let lastCpu = process.cpuUsage();
let lastT = process.hrtime.bigint();
setInterval(() => {
  const cpu = process.cpuUsage();
  const t = process.hrtime.bigint();
  const usedMicros = cpu.user - lastCpu.user + cpu.system - lastCpu.system;
  const elapsedMicros = Number(t - lastT) / 1000;
  metrics._cpuPercent = Number(((usedMicros / elapsedMicros) * 100).toFixed(1));
  lastCpu = cpu; lastT = t;

  const lagP99 = lagMs(loop.percentile(99));
  if (lagP99 > 500) alert("event_loop_lag", `Event loop delay p99 is ${Math.round(lagP99)} ms`);
  loop.reset();

  const snap = metrics.snapshot().requests.last5m;
  if (snap.count >= 50 && snap.errorRate > 5) alert("error_rate", `5xx error rate ${snap.errorRate}% over the last 5 minutes`);
}, 5000).unref();
