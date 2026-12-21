// src/models/jobModel.js
// Durable background jobs (bulk import, export). Stored in MongoDB so they
// survive restarts and work without extra infrastructure; see jobs/queue.js.
import mongoose from "mongoose";

const jobSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, enum: ["intern-import", "intern-export"] },
    status: { type: String, enum: ["pending", "processing", "completed", "failed"], default: "pending", index: true },
    // Set while pending/processing; a unique partial index on dedupeKey uses it
    // so the same job can't be queued twice at the same time
    active: { type: Boolean, default: true },
    dedupeKey: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed },
    progress: { done: { type: Number, default: 0 }, total: { type: Number, default: 0 } },
    result: { type: mongoose.Schema.Types.Mixed },
    // Generated logins (import) are handed to the creator once, then removed
    credentials: { type: [mongoose.Schema.Types.Mixed], default: undefined, select: false },
    file: {
      name: String,
      mime: String,
      content: { type: String, select: false },
      size: Number,
    },
    error: { type: String },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    runAt: { type: Date, default: Date.now },
    lockedAt: { type: Date },
    lockedBy: { type: String },
    startedAt: { type: Date },
    finishedAt: { type: Date },
    createdBy: {
      id: { type: mongoose.Schema.Types.ObjectId, required: true },
      role: { type: String, enum: ["admin", "employer"], required: true },
      name: { type: String },
      email: { type: String },
    },
    // Finished jobs (and their files) are removed automatically after 7 days
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

jobSchema.index({ status: 1, runAt: 1, createdAt: 1 });
jobSchema.index({ "createdBy.id": 1, createdAt: -1 });
jobSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { active: true } });
jobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.Job || mongoose.model("Job", jobSchema);
