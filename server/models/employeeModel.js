import mongoose from "mongoose";

// Work From Office / Work From Home / Hybrid
export const WORK_MODES = ["WFO", "WFH", "Hybrid"];

const employeeSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    phone: { type: String },
    department: { type: Number, required: true },
    position: { type: String, required: true },
    salary: { type: Number, required: true },
    joiningDate: { type: Date, required: true },
    status: {
      type: String,
      enum: ["Active", "Inactive"],
      default: "Active"
    },
    employeeType: {
      type: String,
      enum: ["Employee", "Intern"],
      default: "Employee"
    },
    loginId: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    performance: { type: Number, min: 0, max: 100, default: 0 },
    attendance: { type: Number, min: 0, max: 100, default: 0 },
    pendingSalary: { type: Number, default: 0 },
    paidSalary: { type: Number, default: 0 },

    // ---- Internship tracking (added; optional so existing records stay valid) ----
    // joiningDate is the internship start date
    internshipEndDate: { type: Date },
    internshipStatus: {
      type: String,
      enum: ["Ongoing", "Completed", "Discontinued"],
      default: "Ongoing"
    },
    batch: { type: String, trim: true, maxlength: 100 },
    // Where the intern works. Existing records are backfilled to "WFO" by
    // scripts/migrate-workmode.js; APIs also treat a missing value as "WFO".
    workMode: {
      type: String,
      enum: WORK_MODES,
      default: "WFO"
    }
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

/* ===============================
   VIRTUALS
================================ */

// Total salary
employeeSchema.virtual("totalSalary").get(function () {
  return (this.paidSalary || 0) + (this.pendingSalary || 0);
});

// 🔗 REFER TASKS (ONE → MANY)
employeeSchema.virtual("tasks", {
  ref: "Task",
  localField: "_id",
  foreignField: "employeeId"
});

// ✅ SAFE EXPORT (prevents overwrite error)
export default mongoose.models.Employee ||
  mongoose.model("Employee", employeeSchema);