// src/models/activityLogModel.js
// Audit trail for intern, employer and registration operations.
import mongoose from "mongoose";

const activityLogSchema = new mongoose.Schema(
  {
    actor: {
      id: { type: mongoose.Schema.Types.ObjectId },
      role: { type: String, enum: ["admin", "employer", "intern", "public", "system"], required: true },
      name: { type: String, trim: true },
      email: { type: String, trim: true }
    },
    // e.g. intern.create, intern.update, intern.delete, intern.restore, intern.import,
    // employer.create, employer.update, employer.status, employer.password_reset,
    // registration.submit, registration.approve, registration.reject, form.create ...
    action: { type: String, required: true, trim: true },
    entity: { type: String, enum: ["intern", "employer", "registration", "form", "import"], required: true },
    entityId: { type: mongoose.Schema.Types.ObjectId },
    summary: { type: String, trim: true, maxlength: 500 },
    // Small, non-sensitive details (changed field names, counts). Never passwords.
    details: { type: mongoose.Schema.Types.Mixed }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ "actor.id": 1, createdAt: -1 });
activityLogSchema.index({ entity: 1, entityId: 1, createdAt: -1 });

export default mongoose.models.ActivityLog || mongoose.model("ActivityLog", activityLogSchema);
