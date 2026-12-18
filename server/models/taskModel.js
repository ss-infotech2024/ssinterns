// src/models/taskModel.js
import mongoose from "mongoose";

// One entry per submission attempt, so resubmissions keep their history
const submissionSchema = new mongoose.Schema(
  {
    text: { type: String, trim: true, maxlength: 5000 },
    link: { type: String, trim: true, maxlength: 1000 },
    submittedAt: { type: Date, default: Date.now },
    reviewStatus: {
      type: String,
      enum: ["Submitted", "Approved", "Rejected"],
      default: "Submitted"
    },
    feedback: { type: String, trim: true, maxlength: 2000 },
    reviewedAt: { type: Date }
  },
  { _id: true }
);

const taskSchema = new mongoose.Schema(
  {
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true
    },
    title: {
      type: String,
      required: true,
      trim: true
    },
    description: {
      type: String,
      trim: true
    },
    type: {
      type: String,
      enum: ["Daily", "Weekly", "Monthly", "Project"],
      default: "Daily"
    },
    status: {
      type: String,
      enum: ["Pending", "In Progress", "Completed", "On Hold"],
      default: "Pending"
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "urgent"],
      default: "medium"
    },
    progress: {
      type: Number,
      min: 0,
      max: 100,
      default: 0
    },
    dueDate: {
      type: Date
    },
    notes: {
      type: String,
      trim: true
    },
    lastUpdated: {
      type: Date,
      default: Date.now
    },
    completedAt: {
      type: Date
    },

    // ---- Assignment & review workflow (added; all optional for old records) ----
    // "admin" = assigned by an admin and needs review; "self" = intern's own log
    assignedBy: {
      type: String,
      enum: ["admin", "self"],
      default: "self"
    },
    // What the intern must hand in (shown on the task detail)
    requirements: { type: String, trim: true, maxlength: 2000 },
    reviewStatus: {
      type: String,
      enum: ["Not Submitted", "Submitted", "Approved", "Rejected"],
      default: "Not Submitted"
    },
    feedback: { type: String, trim: true, maxlength: 2000 },
    reviewedAt: { type: Date },
    submittedAt: { type: Date },
    submissions: { type: [submissionSchema], default: [] },
    allowResubmission: { type: Boolean, default: true }
  },
  { timestamps: true }
);

taskSchema.index({ employeeId: 1, createdAt: -1 });
taskSchema.index({ employeeId: 1, dueDate: 1 });
taskSchema.index({ reviewStatus: 1, submittedAt: -1 });

// Method to check if task is completed
taskSchema.methods.isCompleted = function() {
  return this.status === "Completed" || this.progress === 100;
};

export default mongoose.model("Task", taskSchema);
