// src/controllers/activityController.js
// Admin: browse the audit trail.
import mongoose from "mongoose";
import ActivityLog from "../models/activityLogModel.js";

export const listActivity = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 30));
  const filter = {};
  if (["intern", "employer", "registration", "form", "import"].includes(req.query.entity)) filter.entity = req.query.entity;
  if (["admin", "employer", "public", "system"].includes(req.query.role)) filter["actor.role"] = req.query.role;
  if (req.query.actorId && mongoose.Types.ObjectId.isValid(req.query.actorId)) filter["actor.id"] = req.query.actorId;
  if (req.query.action) filter.action = String(req.query.action).slice(0, 50);
  if (req.query.q) {
    filter.summary = { $regex: String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100), $options: "i" };
  }
  const [items, total] = await Promise.all([
    ActivityLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ActivityLog.countDocuments(filter),
  ]);
  res.json({ success: true, activity: items, total, page, pages: Math.ceil(total / limit) });
};
