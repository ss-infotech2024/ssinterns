// src/routes/registrationRoutes.js
//   /api/registration  → staff: forms (admin), submissions review (admin + employer), activity (admin)
//   /api/public        → no login: read a form, submit an application (rate limited)
import { Router } from "express";
import {
  listForms, listSharedForms, createForm, updateForm, getPublicForm, submitRegistration,
  listRegistrations, approveRegistration, rejectRegistration,
} from "../controllers/registrationController.js";
import { listActivity } from "../controllers/activityController.js";
import { staffOnly, adminOnlyStaff } from "../middleware/roles.js";
import { rateLimit } from "../utils/rateLimit.js";

export const registrationRouter = Router();
registrationRouter.get("/forms", ...adminOnlyStaff, listForms);
registrationRouter.get("/shared-forms", ...staffOnly, listSharedForms); // read-only, open forms
registrationRouter.post("/forms", ...adminOnlyStaff, createForm);
registrationRouter.patch("/forms/:id", ...adminOnlyStaff, updateForm);
registrationRouter.get("/submissions", ...staffOnly, listRegistrations);
registrationRouter.post("/submissions/:id/approve", ...staffOnly, approveRegistration);
registrationRouter.post("/submissions/:id/reject", ...staffOnly, rejectRegistration);
registrationRouter.get("/activity", ...adminOnlyStaff, listActivity);

export const publicRouter = Router();
const readLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, keyPrefix: "form-read" });
// Generous enough for a classroom sharing one Wi-Fi IP; duplicate checks and
// the honeypot stop repeat spam. Override with REGISTRATION_RATE_LIMIT.
const submitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: Number(process.env.REGISTRATION_RATE_LIMIT) || 30, keyPrefix: "form-submit",
  message: "Too many submissions from this network. Please try again later.",
});
publicRouter.get("/registration-forms/:formId", readLimiter, getPublicForm);
publicRouter.post("/registration-forms/:formId/submit", submitLimiter, submitRegistration);
