// src/models/employerModel.js
// Employer accounts: staff who manage the common intern database.
// Employers never own interns — every employer sees the same interns.
import mongoose from "mongoose";
import { hashPassword, verifyPassword } from "../utils/passwordHash.js";

const employerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, maxlength: 20 },
    organization: { type: String, trim: true, maxlength: 150 },
    password: { type: String, required: true, minlength: 8, select: false },
    // Fixed role; never taken from request bodies
    role: { type: String, enum: ["employer"], default: "employer", immutable: true },
    status: { type: String, enum: ["Active", "Inactive"], default: "Active" },
    passwordChangedAt: { type: Date },
    lastLoginAt: { type: Date },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" }
  },
  { timestamps: true }
);

employerSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  this.password = await hashPassword(this.password);
  next();
});

employerSchema.methods.comparePassword = function (candidate) {
  return verifyPassword(candidate, this.password);
};

export default mongoose.models.Employer || mongoose.model("Employer", employerSchema);
