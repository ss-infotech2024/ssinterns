// src/jobs/queue.js
// MongoDB-backed job queue: enqueue, atomic claim, progress, retry, finish.
//
// Why MongoDB and not Redis/BullMQ here: it needs no extra service on the
// current Render plan, jobs survive restarts, and claims are atomic
// (findOneAndUpdate). For very high job volumes, swap this module for BullMQ
// (REDIS_URL + a Render Background Worker) — handlers in jobs/handlers.js and
// the HTTP API in routes/jobRoutes.js don't change.
import crypto from "crypto";
import os from "os";
import Job from "../models/jobModel.js";

const WORKER_ID = `${os.hostname()}:${process.pid}`;
const LOCK_TIMEOUT_MS = 10 * 60_000; // a claimed job not finished in 10 min is presumed crashed
const KEEP_DAYS = 7;

export const hashOf = (value) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

/**
 * Queue a job. If an identical job (same dedupeKey) is already pending or
 * processing, that job is returned instead of creating a duplicate.
 */
export const enqueue = async ({ type, payload, dedupeKey, createdBy, total = 0, maxAttempts = 3 }) => {
  try {
    const job = await Job.create({ type, payload, dedupeKey, createdBy, maxAttempts, progress: { done: 0, total } });
    return { job, duplicate: false };
  } catch (err) {
    if (err.code !== 11000) throw err;
    const existing = await Job.findOne({ dedupeKey, active: true });
    if (existing) return { job: existing, duplicate: true };
    // It finished between the insert and the lookup: try once more
    const job = await Job.create({ type, payload, dedupeKey, createdBy, maxAttempts, progress: { done: 0, total } });
    return { job, duplicate: false };
  }
};

// Atomically take the oldest runnable job (safe with several workers)
export const claimNext = async () => {
  // Recover jobs whose worker died mid-run
  await Job.updateMany(
    { status: "processing", lockedAt: { $lt: new Date(Date.now() - LOCK_TIMEOUT_MS) } },
    { $set: { status: "pending", runAt: new Date() }, $unset: { lockedBy: 1, lockedAt: 1 } }
  );
  return Job.findOneAndUpdate(
    { status: "pending", runAt: { $lte: new Date() } },
    { $set: { status: "processing", lockedAt: new Date(), lockedBy: WORKER_ID, startedAt: new Date() }, $inc: { attempts: 1 } },
    { sort: { runAt: 1, createdAt: 1 }, new: true }
  );
};

export const reportProgress = (jobId, done, total) =>
  Job.updateOne({ _id: jobId, status: "processing" }, { $set: { "progress.done": done, "progress.total": total, lockedAt: new Date() } });

export const complete = (jobId, { result, file } = {}) =>
  Job.updateOne(
    { _id: jobId },
    {
      $set: {
        status: "completed", active: false, finishedAt: new Date(), result,
        ...(file ? { file: { ...file, size: Buffer.byteLength(file.content || "") } } : {}),
        expiresAt: new Date(Date.now() + KEEP_DAYS * 86400_000),
      },
      $unset: { lockedBy: 1, lockedAt: 1, error: 1 },
    }
  );

// Retry with backoff until maxAttempts, then mark failed
export const fail = async (job, error) => {
  const final = job.attempts >= job.maxAttempts;
  await Job.updateOne(
    { _id: job._id },
    final
      ? { $set: { status: "failed", active: false, error: String(error).slice(0, 500), finishedAt: new Date(), expiresAt: new Date(Date.now() + KEEP_DAYS * 86400_000) }, $unset: { lockedBy: 1, lockedAt: 1 } }
      : { $set: { status: "pending", error: String(error).slice(0, 500), runAt: new Date(Date.now() + 2 ** job.attempts * 5000) }, $unset: { lockedBy: 1, lockedAt: 1 } }
  );
  return final;
};

export const queueStats = async () => {
  const [byStatus, oldestPending, recentFailed] = await Promise.all([
    Job.aggregate([{ $group: { _id: { type: "$type", status: "$status" }, n: { $sum: 1 } } }]),
    Job.findOne({ status: "pending" }).sort({ createdAt: 1 }).select("createdAt").lean(),
    Job.find({ status: "failed" }).sort({ finishedAt: -1 }).limit(5).select("type error finishedAt attempts createdBy.name").lean(),
  ]);
  const counts = { pending: 0, processing: 0, completed: 0, failed: 0 };
  for (const r of byStatus) counts[r._id.status] += r.n;
  return {
    counts,
    byType: byStatus.map((r) => ({ type: r._id.type, status: r._id.status, count: r.n })),
    oldestPendingAgeSec: oldestPending ? Math.round((Date.now() - oldestPending.createdAt) / 1000) : 0,
    recentFailed,
  };
};

export { WORKER_ID };
