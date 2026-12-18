// src/models/notificationModel.js
// In-app notifications for interns (task assigned, reviewed, announcements).
import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true
    },
    type: {
      type: String,
      enum: ["task_assigned", "task_approved", "task_rejected", "task_updated", "announcement", "internship"],
      required: true
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, trim: true, maxlength: 1000 },
    // Client route to open when the notification is clicked
    link: { type: String, trim: true, maxlength: 300 },
    read: { type: Boolean, default: false }
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, read: 1 });

export default mongoose.models.Notification ||
  mongoose.model("Notification", notificationSchema);
