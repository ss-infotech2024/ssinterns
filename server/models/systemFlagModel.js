// src/models/systemFlagModel.js
// Small key/value flags for one-off system operations (e.g. admin recovery),
// stored in the database so they survive restarts and redeploys.
import mongoose from "mongoose";

const systemFlagSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    status: { type: String, enum: ["in_progress", "used"], required: true },
    usedAt: { type: Date },
    // Which admin the operation touched (an id, never credentials)
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" }
  },
  { timestamps: true }
);

export default mongoose.models.SystemFlag || mongoose.model("SystemFlag", systemFlagSchema);
