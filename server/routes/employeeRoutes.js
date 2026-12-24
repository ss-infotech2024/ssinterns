import { Router } from "express";
import {
  getAll, createEmployee, updateEmployee, deleteEmployee,
  login, resetPassword, changePassword, getEmployeePassword,
  getTasks, addTask, updateTask, deleteTask, getEmployeeTasks, getEmployeeAttendance, getEmployeePerformance,
  getEmployeeById, getCurrentEmployee, updateProfile,updateTaskByEmployee,getEmployeeWithTasks,getMyTasks,
  batchCreateEmployees, createInternInvite, selfRegisterIntern
} from "../controllers/employeeController.js";
import {
  getMyOverview, getMyTaskById, submitMyTask, getMyNotifications, markMyNotificationsRead,
  getMyAnnouncements, getAdminOverview, getAllTasksAdmin, assignTaskAdmin, reviewTaskAdmin,
  listAnnouncementsAdmin, createAnnouncementAdmin, deleteAnnouncementAdmin,
  updateInternshipStatusAdmin, getInternProgressAdmin
} from "../controllers/internController.js";
import { getInternshipDetails, updateInternshipDetails } from "../controllers/internProfileController.js";
import { protectEmployee } from "../middleware/authEmployee.js";
import { protect, adminOnly } from "../middleware/auth.js";
import { protectAny } from "../middleware/authAny.js";
import { loginLimit } from "../middleware/limits.js";

const router = Router();
const admin = [protect, adminOnly];

// PUBLIC ROUTES
router.post("/login", ...loginLimit, login);
router.post("/register/intern", ...loginLimit, selfRegisterIntern); // needs a valid QR invite token

// Admin issues the QR invite token
router.post("/intern-invite", ...admin, createInternInvite);

// INTERN ROUTES (own data only — identity always comes from the token)
router.get("/me",protectEmployee, getCurrentEmployee);
router.get("/me/overview", protectEmployee, getMyOverview);
router.patch("/me/change-password",protectEmployee, changePassword);
router.patch("/update-profile",protectEmployee, updateProfile);
// One-time self-service update of internship details
router.get("/me/internship-details", protectEmployee, getInternshipDetails);
router.patch("/me/internship-details", protectEmployee, updateInternshipDetails);
router.get('/my/tasks',protectEmployee, getMyTasks);
router.get("/my/tasks/:id", protectEmployee, getMyTaskById);
router.post("/my/tasks/:id/submit", protectEmployee, submitMyTask);
router.get("/my/notifications", protectEmployee, getMyNotifications);
router.patch("/my/notifications/read", protectEmployee, markMyNotificationsRead);
router.get("/my/announcements", protectEmployee, getMyAnnouncements);
router.put("/employee/:employeeId/task/:taskId",protectEmployee, updateTaskByEmployee);

// SHARED TASK ROUTES — admins act on any task, interns only on their own
router.post("/task", protectAny, addTask);
router.patch("/task/:id", protectAny, updateTask);
router.delete("/task/:id", protectAny, deleteTask);

// ADMIN ROUTES
router.get("/admin/overview", ...admin, getAdminOverview);
router.get("/admin/tasks", ...admin, getAllTasksAdmin);
router.post("/admin/tasks", ...admin, assignTaskAdmin);
router.patch("/admin/tasks/:id/review", ...admin, reviewTaskAdmin);
router.get("/admin/interns/:id/progress", ...admin, getInternProgressAdmin);
router.patch("/admin/interns/:id/internship-status", ...admin, updateInternshipStatusAdmin);
router.get("/admin/announcements", ...admin, listAnnouncementsAdmin);
router.post("/admin/announcements", ...admin, createAnnouncementAdmin);
router.delete("/admin/announcements/:id", ...admin, deleteAnnouncementAdmin);

router.get("/task", ...admin, getTasks);
router.get("/get/employee", ...admin, getAll);
router.post("/create/employee", ...admin, createEmployee);  // Single employee
router.post("/create/employee/batch", ...admin, batchCreateEmployees);  // Batch employees - USE THIS
router.patch("/update/:id", ...admin, updateEmployee);
router.delete("/delete/:id", ...admin, deleteEmployee);
router.post("/:id/reset-password", ...admin, resetPassword);
router.get("/:id/password", ...admin, getEmployeePassword);
router.get("/admin/employee/:id/tasks", ...admin, getEmployeeTasks);
router.get("/employee/:id/performance", ...admin, getEmployeePerformance);
router.get("/employee/:id/tasks", ...admin, getEmployeeTasks);
router.get("/employee/:id/", ...admin, getEmployeeById);
router.get("/:id/tasks", ...admin, getEmployeeWithTasks);
router.get("/:id/attendance", ...admin, getEmployeeAttendance);

export default router;
