// src/models/registrationModel.js
// A pending intern application submitted through a public registration form.
// No login is created until an admin/employer approves it.
import mongoose from "mongoose";

const registrationSchema = new mongoose.Schema(
  {
    form: { type: mongoose.Schema.Types.ObjectId, ref: "RegistrationForm", required: true },
    fullName: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 150 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    // Digits-only last 10 digits, for duplicate detection
    phoneKey: { type: String, index: true },
    college: { type: String, trim: true, maxlength: 150 },
    degree: { type: String, trim: true, maxlength: 100 },
    graduationYear: { type: Number, min: 1990, max: 2100 },
    program: { type: String, trim: true, maxlength: 100 },
    workMode: { type: String, enum: ["WFO", "WFH", "Hybrid"], default: "WFO" },
    address: { type: String, trim: true, maxlength: 500 },
    resumeUrl: { type: String, trim: true, maxlength: 500 },
    // "processing" is a short-lived claim while an approval creates the account
    status: { type: String, enum: ["pending", "processing", "approved", "rejected"], default: "pending" },
    reviewNote: { type: String, trim: true, maxlength: 1000 },
    reviewedBy: {
      id: { type: mongoose.Schema.Types.ObjectId },
      role: { type: String, enum: ["admin", "employer"] },
      name: { type: String }
    },
    reviewedAt: { type: Date },
    intern: { type: mongoose.Schema.Types.ObjectId, ref: "Employee" }
  },
  { timestamps: true }
);

registrationSchema.index({ status: 1, createdAt: -1 });
registrationSchema.index({ form: 1, createdAt: -1 });
registrationSchema.index({ email: 1 });

export default mongoose.models.Registration || mongoose.model("Registration", registrationSchema);
