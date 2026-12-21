// src/models/Admin.js
import mongoose from "mongoose";
import { hashPassword, verifyPassword } from "../utils/passwordHash.js";

const adminSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
    },
    role: {
      type: String,
      enum: ["admin"],
      default: "admin",
    },
    // Set when the password is reset; tokens issued before this are rejected.
    // Optional, so existing admins are unaffected until their password changes.
    passwordChangedAt: { type: Date },
  },
  { timestamps: true }
);

// Hash password before save
adminSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  this.password = await hashPassword(this.password);
  next();
});

// Compare password method
adminSchema.methods.comparePassword = async function (candidate) {
  return verifyPassword(candidate, this.password);
};

export default mongoose.model("Admin", adminSchema);