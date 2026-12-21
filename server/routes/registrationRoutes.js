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
import { registrationSubmitLimit, publicReadLimit } from "../middleware/limits.js";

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
publicRouter.get("/registration-forms/:formId", publicReadLimit, getPublicForm);
publicRouter.post("/registration-forms/:formId/submit", ...registrationSubmitLimit, submitRegistration);
