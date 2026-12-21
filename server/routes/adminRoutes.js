// src/routes/adminRoutes.js
import express from "express";
import { loginAdmin, registerAdmin } from "../controllers/adminController.js";
import { recoveryStatus, recoveryReset } from "../controllers/adminRecoveryController.js";
import { protect, adminOnly } from "../middleware/auth.js";
import { loginLimit } from "../middleware/limits.js";

const router = express.Router();

router.post("/register", ...loginLimit, registerAdmin);      // first admin only; then admin-only
router.post("/login", ...loginLimit, loginAdmin);

// One-time recovery: answers 404 unless ADMIN_RECOVERY_SECRET is set and unused
router.get("/recovery/status", ...loginLimit, recoveryStatus);
router.post("/recovery/reset", ...loginLimit, recoveryReset);

// Example protected admin route
router.get("/dashboard", protect, adminOnly, (req, res) => {
  res.json({ message: `Welcome Admin ${req.user.email}` });
});

export default router;