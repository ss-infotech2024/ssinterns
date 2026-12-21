// src/models/registrationFormModel.js
// A public intern registration form, reachable at /intern-registration/:formId.
import mongoose from "mongoose";

const registrationFormSchema = new mongoose.Schema(
  {
    // Unguessable public id used in the URL / QR code
    formId: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, trim: true, maxlength: 2000 },
    // Optional choices for the "Technology / Internship program" field
    programs: [{ type: String, trim: true, maxlength: 100 }],
    // Department given to interns approved from this form (client DEPARTMENTS ids)
    defaultDepartment: { type: Number, default: 3 },
    enabled: { type: Boolean, default: true },
    submissionCount: { type: Number, default: 0 },
    createdBy: {
      id: { type: mongoose.Schema.Types.ObjectId },
      role: { type: String, enum: ["admin"] }
    }
  },
  { timestamps: true }
);

export default mongoose.models.RegistrationForm || mongoose.model("RegistrationForm", registrationFormSchema);
