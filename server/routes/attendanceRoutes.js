// routes/attendanceRoutes.js
import { Router } from "express";
import { protect, adminOnly } from "../middleware/auth.js";          // Admin middleware
import { protectEmployee } from "../middleware/authEmployee.js"; // Employee middleware
import {
  clockIn,
  clockOut,
  autoClockIn,
  getDailyAttendance,
  getAttendanceHistory,
  getEmployeeAttendance,
  getTodayClockStatus,
  getTodayLiveStatus,
} from "../controllers/attendanceController.js";
import { getMyAttendanceSummary } from "../controllers/internController.js";

const router = Router();

/* ==============================
   INTERN ROUTES (Self Only)
   ============================== */
router.post("/clock-in", protectEmployee, clockIn);
router.post("/clock-out", protectEmployee, clockOut);
// First sign-in of the day: creates today's record once (idempotent)
router.post("/auto-clock-in", protectEmployee, autoClockIn);

// Interns see only their own data
router.get("/daily", protectEmployee, getDailyAttendance);
router.get("/history", protectEmployee, getAttendanceHistory);
router.get("/my/summary", protectEmployee, getMyAttendanceSummary);

/* ==============================
   ADMIN-ONLY ROUTES
   ============================== */
router.get("/admin/daily", protect, adminOnly, getDailyAttendance);
router.get("/admin/employee/:employeeId/attendance", protect, adminOnly, getEmployeeAttendance);
router.get("/admin/history", protect, adminOnly, getAttendanceHistory);
router.get("/admin/live-status", protect, adminOnly, getTodayLiveStatus); // batched; before /:employeeId
router.get("/:employeeId/today", protect, adminOnly, getTodayClockStatus);

export default router;
