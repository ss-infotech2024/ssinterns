// src/models/announcementModel.js
// Admin → intern announcements. department null = visible to every intern.
import mongoose from "mongoose";

const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    priority: { type: String, enum: ["normal", "important"], default: "normal" },
    department: { type: Number, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" }
  },
  { timestamps: true }
);

announcementSchema.index({ createdAt: -1 });

export default mongoose.models.Announcement ||
  mongoose.model("Announcement", announcementSchema);
