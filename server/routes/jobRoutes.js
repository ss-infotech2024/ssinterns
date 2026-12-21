// src/routes/jobRoutes.js  ->  /api/jobs  (admins + employers)
import { Router } from "express";
import mongoose from "mongoose";
import Job from "../models/jobModel.js";
import { enqueue, hashOf } from "../jobs/queue.js";
import { staffOnly } from "../middleware/roles.js";

const router = Router();
const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const by = (a) => ({ id: a.id, role: a.role, name: a.name || a.email, email: a.email });

// Creators see their own jobs; admins see all
const ownerFilter = (req, extra = {}) =>
  req.actor.role === "admin" ? extra : { ...extra, "createdBy.id": req.actor.id };

const view = (j) => ({
  _id: j._id, type: j.type, status: j.status, progress: j.progress, result: j.result, error: j.error,
  attempts: j.attempts, maxAttempts: j.maxAttempts, createdAt: j.createdAt, startedAt: j.startedAt, finishedAt: j.finishedAt,
  file: j.file?.name ? { name: j.file.name, size: j.file.size } : null, createdBy: { name: j.createdBy?.name, role: j.createdBy?.role },
});

// Queue an export of the common intern database
router.post("/export", ...staffOnly, async (req, res) => {
  const allowed = ["department", "workMode", "status", "internshipStatus"];
  const filters = Object.fromEntries(allowed.filter((k) => req.body?.[k]).map((k) => [k, String(req.body[k]).slice(0, 30)]));
  const { job, duplicate } = await enqueue({
    type: "intern-export",
    payload: { filters },
    dedupeKey: `export:${req.actor.id}:${hashOf(filters)}`,
    createdBy: by(req.actor),
  });
  res.status(202).json({ success: true, jobId: job._id, status: job.status, duplicate });
});

router.get("/", ...staffOnly, async (req, res) => {
  const jobs = await Job.find(ownerFilter(req)).sort({ createdAt: -1 }).limit(50).select("-payload").lean();
  res.json({ success: true, jobs: jobs.map(view) });
});

router.get("/:id", ...staffOnly, async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid job id" });
  const job = await Job.findOne(ownerFilter(req, { _id: req.params.id })).select("-payload").lean();
  if (!job) return res.status(404).json({ success: false, message: "Job not found" });
  const out = { success: true, job: view(job) };

  // Generated logins: given to the creator once after completion, then deleted
  if (job.status === "completed" && String(job.createdBy.id) === String(req.actor.id)) {
    const taken = await Job.findOneAndUpdate(
      { _id: job._id, credentials: { $exists: true } },
      { $unset: { credentials: 1 } },
      { projection: { credentials: 1 } }
    ).select("+credentials").lean();
    if (taken?.credentials?.length) out.credentials = taken.credentials;
  }
  res.json(out);
});

router.get("/:id/download", ...staffOnly, async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid job id" });
  const job = await Job.findOne(ownerFilter(req, { _id: req.params.id, status: "completed" })).select("+file.content file.name file.mime").lean();
  if (!job?.file?.content) return res.status(404).json({ success: false, message: "File not available (it may have expired)" });
  res.setHeader("Content-Type", job.file.mime || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${job.file.name.replace(/[^\w.-]/g, "_")}"`);
  res.send(job.file.content);
});

// Manually retry a failed job (the worker already retries automatically)
router.post("/:id/retry", ...staffOnly, async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid job id" });
  try {
    const job = await Job.findOneAndUpdate(
      ownerFilter(req, { _id: req.params.id, status: "failed" }),
      { $set: { status: "pending", active: true, runAt: new Date(), attempts: 0 }, $unset: { error: 1, finishedAt: 1, expiresAt: 1 } },
      { new: true }
    );
    if (!job) return res.status(404).json({ success: false, message: "No failed job with that id" });
    res.json({ success: true, job: view(job) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: "The same job is already queued" });
    throw err;
  }
});

export default router;
