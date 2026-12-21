// src/models/importBatchModel.js
// One record per bulk intern import (who, when, file, counts, failed rows).
import mongoose from "mongoose";

const importBatchSchema = new mongoose.Schema(
  {
    importedBy: {
      id: { type: mongoose.Schema.Types.ObjectId, required: true },
      role: { type: String, enum: ["admin", "employer"], required: true },
      name: { type: String, trim: true },
      email: { type: String, trim: true }
    },
    fileName: { type: String, trim: true, maxlength: 255 },
    totalRows: { type: Number, default: 0 },
    imported: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
    // Failed rows with their errors, so the report can be downloaded later (capped)
    failedRows: [
      {
        row: Number,
        data: mongoose.Schema.Types.Mixed,
        errors: [String]
      }
    ],
    internIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Employee" }]
  },
  { timestamps: true }
);

importBatchSchema.index({ "importedBy.id": 1, createdAt: -1 });
importBatchSchema.index({ createdAt: -1 });

export default mongoose.models.ImportBatch || mongoose.model("ImportBatch", importBatchSchema);
