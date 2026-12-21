// src/routes/employerRoutes.js  →  /api/employers
import { Router } from "express";
import {
  employerLogin, getMe, updateMe, changeMyPassword,
  listEmployers, createEmployer, updateEmployer, setEmployerStatus, resetEmployerPassword, deleteEmployer, getEmployerActivity,
} from "../controllers/employerController.js";
import { employerOnly, adminOnlyStaff } from "../middleware/roles.js";
import { rateLimit } from "../utils/rateLimit.js";

const router = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, keyPrefix: "employer-login", message: "Too many login attempts. Try again in a few minutes." });

// Employer (self)
router.post("/login", loginLimiter, employerLogin);
router.get("/me", ...employerOnly, getMe);
router.patch("/me", ...employerOnly, updateMe);
router.patch("/me/password", ...employerOnly, changeMyPassword);

// Admin only
router.get("/", ...adminOnlyStaff, listEmployers);
router.post("/", ...adminOnlyStaff, createEmployer);
router.patch("/:id", ...adminOnlyStaff, updateEmployer);
router.patch("/:id/status", ...adminOnlyStaff, setEmployerStatus);
router.post("/:id/reset-password", ...adminOnlyStaff, resetEmployerPassword);
router.delete("/:id", ...adminOnlyStaff, deleteEmployer);
router.get("/:id/activity", ...adminOnlyStaff, getEmployerActivity);

export default router;
