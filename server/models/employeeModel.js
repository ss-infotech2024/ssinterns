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
    },

    // ---- Common intern database (added; all optional) ----
    college: { type: String, trim: true, maxlength: 150 },
    degree: { type: String, trim: true, maxlength: 100 },
    graduationYear: { type: Number, min: 1990, max: 2100 },
    program: { type: String, trim: true, maxlength: 100 },
    branch: { type: String, trim: true, maxlength: 100 },
    address: { type: String, trim: true, maxlength: 500 },
    // Interns may change their internship details (dates, course, domain,
    // college, branch) themselves exactly once; set when that update is saved.
    // Staff corrections never touch it.
    oneTimeUpdateUsedAt: { type: Date, default: null },
    // How the record was created
    source: { type: String, enum: ["admin", "employer", "import", "registration", "self", "legacy"] },
    createdBy: {
      id: { type: mongoose.Schema.Types.ObjectId },
      role: { type: String, enum: ["admin", "employer", "public"] },
      name: { type: String }
    },
    updatedBy: {
      id: { type: mongoose.Schema.Types.ObjectId },
      role: { type: String, enum: ["admin", "employer", "intern"] },
      name: { type: String }
    },
    // Background import job that created this record (makes job retries idempotent)
    importJob: { type: mongoose.Schema.Types.ObjectId },
    // Last 10 digits of phone, for duplicate detection (set automatically)
    phoneKey: { type: String },
    // Soft delete: hidden everywhere and unable to log in, but restorable
    deletedAt: { type: Date, default: null },
    deletedBy: {
      id: { type: mongoose.Schema.Types.ObjectId },
      role: { type: String, enum: ["admin", "employer"] },
      name: { type: String }
    }
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

employeeSchema.index({ deletedAt: 1, createdAt: -1 });
employeeSchema.index({ phoneKey: 1 });          // duplicate checks (unique version: scripts/ensure-indexes.js)
employeeSchema.index({ importJob: 1 }, { sparse: true });
employeeSchema.index({ employeeType: 1, status: 1 });

// Keep phoneKey in sync with phone on every save
employeeSchema.pre("save", function (next) {
  if (this.isModified("phone") || this.phoneKey === undefined) {
    const digits = String(this.phone || "").replace(/\D/g, "");
    this.phoneKey = digits.length >= 10 ? digits.slice(-10) : undefined;
  }
  next();
});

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