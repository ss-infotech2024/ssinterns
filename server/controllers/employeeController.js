import Employee, { WORK_MODES } from "../models/employeeModel.js";
import Attendance from "../models/attendenceModel.js";
import Task from "../models/taskModel.js";
import jwt from "jsonwebtoken";
import { encryptPassword, decryptPassword } from "../utils/internPassword.js";
import { logActivity, actorFromReq } from "../utils/activity.js";
import { loadDuplicateIndex, phoneKey, normalizeIntern, profileMissing } from "../utils/internData.js";
import mongoose from "mongoose";
import { startOfMonth } from "date-fns";
import { computeTaskStats, computeAttendanceStats, performanceScore } from "../utils/internMetrics.js";
import { taskStatsByEmployee, attendanceWeightByEmployee, attendancePercent } from "../utils/statsAggregates.js";
import { notify, assignTaskAdmin } from "./internController.js";

const TASK_TYPES = ["Daily", "Weekly", "Monthly", "Project"];
const PRIORITIES = ["low", "medium", "high", "urgent"];
const TASK_STATUSES = ["Pending", "In Progress", "Completed", "On Hold"];
// Records created before the field existed have no workMode: treat as WFO
const workModeOf = (emp) => emp?.workMode || "WFO";
const invalidWorkMode = (v) => v !== undefined && v !== null && v !== "" && !WORK_MODES.includes(v);

// Intern password encoding lives in utils/internPassword.js (shared with imports)

// ---------------------------------------------------------------------
// Helper: Recalculate performance & attendance
// ---------------------------------------------------------------------
const recalculateMetrics = async (employeeId) => {
  try {
    const employee = await Employee.findById(employeeId).select("joiningDate internshipEndDate createdAt").lean();
    if (!employee) return;
    const now = new Date();
    const [tasks, records] = await Promise.all([
      Task.find({ employeeId }).select("status reviewStatus dueDate submissions assignedBy").lean(),
      Attendance.find({ employeeId }).select("date status hoursWorked").lean()
    ]);
    const taskStats = computeTaskStats(tasks, now);
    const att = computeAttendanceStats(records, {
      from: employee.joiningDate || employee.createdAt, to: now,
      joiningDate: employee.joiningDate, endDate: employee.internshipEndDate
    });

    await Employee.findByIdAndUpdate(employeeId, {
      attendance: att.percentage ?? 0,
      performance: performanceScore(taskStats.completionRate, att.percentage)
    });
  } catch (error) {
    console.error("Error recalculating metrics:", error);
  }
};

// ---------------------------------------------------------------------
// EMPLOYEE: Login
// ---------------------------------------------------------------------
export const login = async (req, res) => {
  try {
    const { identifier, password, email, loginId } = req.body;
    // Strings only (an object here would become a query operator)
    const rawId = identifier || email || loginId;
    const userIdentifier = typeof rawId === "string" ? rawId.trim() : "";

    if (!userIdentifier || !password || typeof password !== "string") {
      return res.status(400).json({
        success: false,
        message: "Identifier and password required"
      });
    }

    const employee = await Employee.findOne({
      deletedAt: null, // soft-deleted interns can't log in
      $or: [
        { email: userIdentifier.toLowerCase() }, // emails are stored lower-case
        { loginId: userIdentifier }
      ]
    });

    if (!employee) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    // Verify password
    const decryptedPassword = decryptPassword(employee.password);
    const isPasswordValid = password === decryptedPassword;

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    // Create JWT token (optional now)
    const token = jwt.sign(
      {
        id: employee._id,
        role: "employee",
        email: employee.email
      },
      process.env.JWT_SECRET || "employee_secret_key_2024",
      { expiresIn: "7d" }
    );

    await recalculateMetrics(employee._id);
    const updatedEmployee = await Employee.findById(employee._id).select('-password');

    res.json({
      success: true,
      message: "Login successful",
      token,
      employee: {
        _id: updatedEmployee._id,
        id: updatedEmployee._id,
        name: updatedEmployee.name,
        email: updatedEmployee.email,
        loginId: updatedEmployee.loginId,
        position: updatedEmployee.position,
        department: updatedEmployee.department,
        employeeType: updatedEmployee.employeeType,
        performance: updatedEmployee.performance,
        attendance: updatedEmployee.attendance,
        status: updatedEmployee.status,
        joiningDate: updatedEmployee.joiningDate,
        internshipEndDate: updatedEmployee.internshipEndDate,
        internshipStatus: updatedEmployee.internshipStatus || "Ongoing",
        batch: updatedEmployee.batch || "",
        workMode: workModeOf(updatedEmployee)
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// ---------------------------------------------------------------------
// GET ALL EMPLOYEES
// ---------------------------------------------------------------------
export const getAll = async (req, res) => {
  try {
    const { workMode } = req.query;
    if (invalidWorkMode(workMode)) {
      return res.status(400).json({ success: false, message: `workMode must be one of ${WORK_MODES.join(", ")}` });
    }
    // WFO also matches older records that have no workMode yet
    const filter = !workMode ? {}
      : workMode === "WFO" ? { $or: [{ workMode: "WFO" }, { workMode: { $exists: false } }, { workMode: null }] }
      : { workMode };
    filter.deletedAt = null; // soft-deleted interns are hidden

    const employees = await Employee.find(filter)
      .select('-password')
      .sort({ createdAt: -1 })
      .lean();

    // Per-intern stats come from MongoDB aggregations (cached ~30 s, shared by
    // concurrent requests) instead of loading every task/attendance document.
    const now = new Date();
    const monthStart = startOfMonth(now);
    const [taskStatsMap, attMap] = await Promise.all([
      taskStatsByEmployee(now),
      attendanceWeightByEmployee(monthStart, now),
    ]);

    const employeesWithDetails = employees.map((emp) => {
      const k = String(emp._id);
      const ts = taskStatsMap[k] || { total: 0, completed: 0, inReview: 0, overdue: 0, completionRate: 0 };
      const attPct = attendancePercent(attMap[k], {
        from: monthStart, to: now, joiningDate: emp.joiningDate, endDate: emp.internshipEndDate
      });
      return {
        ...emp,
        workMode: workModeOf(emp),
        performance: performanceScore(ts.completionRate, attPct),
        attendancePercentage: attPct ?? 0,
        taskCompletion: ts.completionRate,
        taskStats: { total: ts.total, completed: ts.completed, inReview: ts.inReview, overdue: ts.overdue }
      };
    });

    res.json({
      success: true,
      employees: employeesWithDetails,
      count: employeesWithDetails.length
    });
  } catch (err) {
    console.error("Get all employees error:", err);
    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

// ---------------------------------------------------------------------
// CREATE EMPLOYEE
// ---------------------------------------------------------------------
export const createEmployee = async (req, res) => {
  const {
    name, email, phone, department, position, salary, joiningDate,
    status = "Active", employeeType = "Employee", loginId, password,
    internshipEndDate, batch, workMode,
  } = req.body;

  if (invalidWorkMode(workMode)) {
    return res.status(400).json({ success: false, message: `Work mode must be one of ${WORK_MODES.join(", ")}` });
  }

  const missingSalary = salary === undefined || salary === null || salary === "";
  if (!name || !email || !department || !position || missingSalary || !joiningDate || !loginId || !password) {
    return res.status(400).json({
      success: false,
      message: "All required fields must be provided"
    });
  }

  try {
    const existingEmployee = await Employee.findOne({
      $or: [{ email }, { loginId }]
    });

    if (existingEmployee) {
      return res.status(400).json({
        success: false,
        message: "Email or Login ID already exists"
      });
    }
    if (phone && phoneKey(phone).length >= 10) {
      const index = await loadDuplicateIndex();
      if (index.byPhone.has(phoneKey(phone))) {
        return res.status(400).json({ success: false, message: "This mobile number already belongs to another intern" });
      }
    }

    const encryptedPassword = encryptPassword(password);

    const employee = await Employee.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: phone?.trim(),
      department: Number(department),
      position: position.trim(),
      salary: Number(salary),
      joiningDate: new Date(joiningDate),
      status,
      employeeType,
      loginId: loginId.trim(),
      password: encryptedPassword,
      pendingSalary: Number(salary),
      paidSalary: 0,
      ...(internshipEndDate ? { internshipEndDate: new Date(internshipEndDate) } : {}),
      ...(batch?.trim() ? { batch: batch.trim() } : {}),
      workMode: workMode || "WFO",
      source: "admin",
      createdBy: { id: req.user?._id, role: "admin", name: req.user?.email },
    });
    await logActivity(actorFromReq(req), {
      action: "intern.create", entity: "intern", entityId: employee._id, summary: `Added ${employee.name} (${employee.email})`,
    });

    const employeeResponse = employee.toObject();
    delete employeeResponse.password;

    res.status(201).json({
      success: true,
      message: "Employee created successfully",
      employee: employeeResponse,
      credentials: {
        name,
        email,
        loginId,
        password
      }
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "Email or Login ID already exists"
      });
    }
    console.error("Create employee error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};


// ---------------------------------------------------------------------
// INTERN SELF-REGISTRATION (via QR invite)
// ---------------------------------------------------------------------
const INTERN_INVITE_PURPOSE = "intern-invite";
const INTERN_INVITE_TTL = "7d";
// Department ids used by the admin panel (client DEPARTMENTS list)
const VALID_DEPARTMENTS = [1, 2, 3, 4, 5, 6];

// Admin-only: issue a signed, expiring invite token to embed in the QR.
// The token has no `id`, so it can never pass protect / protectEmployee.
export const createInternInvite = async (req, res) => {
  try {
    const token = jwt.sign(
      { purpose: INTERN_INVITE_PURPOSE, issuedBy: String(req.user._id) },
      process.env.JWT_SECRET,
      { expiresIn: INTERN_INVITE_TTL }
    );
    const { exp } = jwt.decode(token);
    res.json({ success: true, token, expiresAt: new Date(exp * 1000) });
  } catch (err) {
    console.error("Create intern invite error:", err);
    res.status(500).json({ success: false, message: "Could not create invite" });
  }
};

// Public, but requires a valid invite. Only the intern's own details are
// accepted — type, salary and status are fixed here, not taken from the body.
export const selfRegisterIntern = async (req, res) => {
  const { invite, name, email, phone, department, position, joiningDate, loginId, password } = req.body;

  try {
    const decoded = jwt.verify(invite || "", process.env.JWT_SECRET);
    if (decoded.purpose !== INTERN_INVITE_PURPOSE) throw new Error("wrong purpose");
  } catch {
    return res.status(401).json({
      success: false,
      message: "This registration link is invalid or has expired. Please ask the admin for a new QR code."
    });
  }

  const dept = Number(department);
  if (!name?.trim() || !email?.trim() || !loginId?.trim() || !password) {
    return res.status(400).json({ success: false, message: "Name, email, login ID and password are required" });
  }
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
    return res.status(400).json({ success: false, message: "Please enter a valid email" });
  }
  if (!VALID_DEPARTMENTS.includes(dept)) {
    return res.status(400).json({ success: false, message: "Please select a department" });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });
  }
  const joinDate = joiningDate ? new Date(joiningDate) : new Date();
  if (isNaN(joinDate.getTime())) {
    return res.status(400).json({ success: false, message: "Invalid joining date" });
  }

  try {
    const cleanEmail = email.trim().toLowerCase();
    const cleanLoginId = loginId.trim();
    const existing = await Employee.findOne({ $or: [{ email: cleanEmail }, { loginId: cleanLoginId }] });
    if (existing) {
      return res.status(400).json({ success: false, message: "Email or Login ID already exists" });
    }
    if (phone && phoneKey(phone).length >= 10 && (await loadDuplicateIndex()).byPhone.has(phoneKey(phone))) {
      return res.status(400).json({ success: false, message: "This mobile number is already registered" });
    }

    const employee = await Employee.create({
      name: name.trim(),
      email: cleanEmail,
      phone: phone?.trim(),
      department: dept,
      position: position?.trim() || "Intern",
      salary: 0,
      joiningDate: joinDate,
      status: "Active",
      employeeType: "Intern",
      loginId: cleanLoginId,
      password: encryptPassword(String(password)),
      pendingSalary: 0,
      paidSalary: 0,
      source: "self",
      createdBy: { role: "public", name: name.trim() },
    });
    await logActivity({ role: "public", name: employee.name, email: employee.email }, {
      action: "intern.create", entity: "intern", entityId: employee._id, summary: `${employee.name} self-registered via QR invite`,
    });

    res.status(201).json({
      success: true,
      message: "Registration successful",
      employee: { name: employee.name, email: employee.email, loginId: employee.loginId }
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: "Email or Login ID already exists" });
    }
    console.error("Intern self-register error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};


// ---------------------------------------------------------------------
// BATCH CREATE EMPLOYEES (Multiple at once)
// ---------------------------------------------------------------------
export const batchCreateEmployees = async (req, res) => {
  try {
    const employeesData = req.body;

    // Check if input is an array
    if (!Array.isArray(employeesData)) {
      return res.status(400).json({
        success: false,
        message: "Request body must be an array of employees"
      });
    }

    // Validate each employee
    const errors = [];
    const validEmployees = [];

    for (let i = 0; i < employeesData.length; i++) {
      const emp = employeesData[i];
      const {
        name, email, phone, department, position, salary, joiningDate,
        status = "Active", employeeType = "Employee", loginId, password, workMode,
      } = emp;

      if (invalidWorkMode(workMode)) {
        errors.push(`Employee ${i + 1} (${name || 'No Name'}): Work mode must be WFO, WFH or Hybrid`);
        continue;
      }

      // Check required fields
      const missingSalary = salary === undefined || salary === null || salary === "";
      if (!name || !email || !department || !position || missingSalary || !joiningDate || !loginId || !password) {
        errors.push(`Employee ${i + 1} (${name || 'No Name'}): Missing required fields`);
        continue;
      }

      // Check for duplicates in batch
      const duplicateInBatch = validEmployees.some(e =>
        e.email === email.trim().toLowerCase() || e.loginId === loginId.trim()
      );

      if (duplicateInBatch) {
        errors.push(`Employee ${i + 1} (${name}): Email or Login ID duplicate in this batch`);
        continue;
      }

      validEmployees.push({
        ...emp,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone?.trim() || "0000000000",
        department: Number(department),
        position: position.trim(),
        salary: Number(salary),
        joiningDate: new Date(joiningDate),
        status,
        employeeType,
        loginId: loginId.trim(),
        password: encryptPassword(password),
        pendingSalary: Number(salary),
        paidSalary: 0,
        workMode: workMode || "WFO",
      });
    }

    if (errors.length > 0 && validEmployees.length === 0) {
      return res.status(400).json({
        success: false,
        message: "All employees have validation errors",
        errors
      });
    }

    // Check for existing employees in database
    const existingEmails = await Employee.find({
      email: { $in: validEmployees.map(e => e.email) }
    }).select('email loginId');

    const existingLoginIds = await Employee.find({
      loginId: { $in: validEmployees.map(e => e.loginId) }
    }).select('email loginId');

    const existingEmailSet = new Set(existingEmails.map(e => e.email));
    const existingLoginIdSet = new Set(existingLoginIds.map(e => e.loginId));

    const finalEmployees = [];
    const duplicateErrors = [];

    for (const emp of validEmployees) {
      if (existingEmailSet.has(emp.email)) {
        duplicateErrors.push(`Email ${emp.email} already exists`);
        continue;
      }
      if (existingLoginIdSet.has(emp.loginId)) {
        duplicateErrors.push(`Login ID ${emp.loginId} already exists`);
        continue;
      }
      finalEmployees.push(emp);
    }

    if (finalEmployees.length === 0) {
      return res.status(400).json({
        success: false,
        message: "All employees already exist in database",
        errors: duplicateErrors
      });
    }

    // Create employees in database
    const createdEmployees = await Employee.insertMany(finalEmployees, {
      ordered: false // Continue even if some fail
    });

    // Remove passwords from response
    const employeesResponse = createdEmployees.map(emp => {
      const empObj = emp.toObject();
      delete empObj.password;
      return empObj;
    });

    const successCount = createdEmployees.length;
    const failedCount = employeesData.length - successCount;
    await logActivity(actorFromReq(req), {
      action: "intern.import", entity: "import",
      summary: `Bulk-added ${successCount} of ${employeesData.length} from the Interns page`,
      details: { imported: successCount, failed: failedCount },
    });

    res.status(201).json({
      success: true,
      message: `Successfully created ${successCount} employees. ${failedCount > 0 ? `${failedCount} failed.` : ''}`,
      count: successCount,
      employees: employeesResponse,
      summary: {
        total: employeesData.length,
        success: successCount,
        failed: failedCount,
        errors: errors.concat(duplicateErrors).slice(0, 10) // Limit errors in response
      }
    });

  } catch (err) {
    console.error("Batch create employees error:", err);

    if (err.code === 11000) {
      // Handle duplicate key error
      const duplicates = err.writeErrors?.map(error => error.errmsg) || [];
      return res.status(400).json({
        success: false,
        message: "Some employees have duplicate emails or login IDs",
        duplicates
      });
    }

    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// ---------------------------------------------------------------------
// GET EMPLOYEE BY ID
// ---------------------------------------------------------------------
export const getEmployeeById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Employee ID is required"
      });
    }

    const employee = await Employee.findById(id).select('-password');

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found"
      });
    }

    const tasks = await Task.find({ employeeId: id });
    const completedTasks = tasks.filter(task => task.status === "Completed").length;
    const taskCompletionRate = tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0;

    const totalDaysAttended = await Attendance.countDocuments({
      employeeId: id,
      clockIn: { $exists: true },
      clockOut: { $exists: true }
    });

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const currentMonthAttendance = await Attendance.countDocuments({
      employeeId: id,
      date: { $gte: startOfMonth },
      status: "Present"
    });

    const recentTasks = await Task.find({ employeeId: id })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('title status priority dueDate');

    const recentAttendance = await Attendance.find({ employeeId: id })
      .sort({ date: -1 })
      .limit(7)
      .select('date clockIn clockOut status hoursWorked');

    const employeeData = {
      _id: employee._id,
      id: employee._id,
      name: employee.name,
      email: employee.email,
      phone: employee.phone || "",
      loginId: employee.loginId,
      position: employee.position,
      department: employee.department,
      employeeType: employee.employeeType,
      workMode: workModeOf(employee),
      status: employee.status,
      salary: employee.salary,
      pendingSalary: employee.pendingSalary,
      paidSalary: employee.paidSalary,
      joiningDate: employee.joiningDate,
      performance: employee.performance,
      attendance: employee.attendance,
      stats: {
        taskCompletionRate,
        totalTasks: tasks.length,
        completedTasks,
        totalDaysAttended,
        currentMonthAttendance,
        attendancePercentage: Math.round((currentMonthAttendance / 22) * 100)
      },
      recentActivity: {
        tasks: recentTasks,
        attendance: recentAttendance
      }
    };

    res.json({
      success: true,
      employee: employeeData
    });

  } catch (err) {
    console.error("Get employee by ID error:", err);

    if (err.name === 'CastError') {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID format"
      });
    }

    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// ---------------------------------------------------------------------
// UPDATE EMPLOYEE
// ---------------------------------------------------------------------
export const updateEmployee = async (req, res) => {
  const { id } = req.params;
  const ALLOWED = [
    "name", "email", "phone", "department", "position", "salary", "joiningDate", "status",
    "employeeType", "loginId", "internshipEndDate", "internshipStatus", "batch", "workMode"
  ];
  const updates = {};
  for (const key of ALLOWED) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }
  if (updates.internshipEndDate === "" || updates.internshipEndDate === null) {
    delete updates.internshipEndDate;
    updates.$unset = { internshipEndDate: 1 };
  }
  if (typeof updates.email === "string") updates.email = updates.email.trim().toLowerCase();
  if (updates.workMode === "" || updates.workMode === null) delete updates.workMode;
  if (invalidWorkMode(updates.workMode)) {
    return res.status(400).json({ success: false, message: `Work mode must be one of ${WORK_MODES.join(", ")}` });
  }

  try {
    if (updates.salary !== undefined && updates.salary !== "") {
      const current = await Employee.findById(id);
      if (!current) {
        return res.status(404).json({
          success: false,
          message: "Employee not found"
        });
      }

      const newSalary = Number(updates.salary);
      const diff = newSalary - current.salary;

      updates.pendingSalary = Math.max(0, current.pendingSalary + diff);
      updates.salary = newSalary;
    }

    if (updates.department) updates.department = Number(updates.department);
    updates.updatedBy = { id: req.user?._id, role: "admin", name: req.user?.email };
    const before = await Employee.findById(id).select("-password").lean();

    const employee = await Employee.findByIdAndUpdate(id, updates, {
      new: true,
      runValidators: true,
    }).select('-password');

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found"
      });
    }

    const fields = Object.keys(updates).filter((k) => !["updatedBy", "$unset", "pendingSalary"].includes(k));
    if (updates.$unset?.internshipEndDate) fields.push("internshipEndDate");
    // Salary values stay out: intern history is visible to employers
    const changes = Object.fromEntries(fields.filter((k) => !/salary/i.test(k)).map((k) => [k, { from: before?.[k] ?? null, to: employee[k] ?? null }]));
    await logActivity(actorFromReq(req), {
      action: "intern.update", entity: "intern", entityId: employee._id,
      summary: `Updated ${employee.name}: ${fields.join(", ")}`, details: { fields, changes },
    });

    res.json({
      success: true,
      message: "Employee updated successfully",
      employee
    });
  } catch (err) {
    console.error("Update employee error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// ---------------------------------------------------------------------
// DELETE EMPLOYEE
// ---------------------------------------------------------------------
export const deleteEmployee = async (req, res) => {
  const { id } = req.params;
  try {
    // Soft delete: the account can no longer log in and is hidden, but its
    // tasks and attendance are kept and an admin can restore it.
    const employee = await Employee.findOneAndUpdate(
      { _id: id, deletedAt: null },
      { $set: { deletedAt: new Date(), deletedBy: { id: req.user?._id, role: "admin", name: req.user?.email } } },
      { new: true }
    );
    if (employee) {
      await logActivity(actorFromReq(req), {
        action: "intern.delete", entity: "intern", entityId: employee._id, summary: `Deleted ${employee.name} (${employee.email})`,
      });
    }
    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found"
      });
    }

    res.json({
      success: true,
      message: "Employee deleted successfully"
    });
  } catch (err) {
    console.error("Delete employee error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// ---------------------------------------------------------------------
// RESET PASSWORD
// ---------------------------------------------------------------------
export const resetPassword = async (req, res) => {
  const { id } = req.params;
  const { newPassword } = req.body;

  if (!newPassword || newPassword.trim().length < 6) {
    return res.status(400).json({
      success: false,
      message: "Password must be at least 6 characters"
    });
  }

  try {
    const encryptedPassword = encryptPassword(newPassword.trim());
    const employee = await Employee.findByIdAndUpdate(
      id,
      { password: encryptedPassword },
      { new: true }
    ).select('-password');

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found"
      });
    }

    res.json({
      success: true,
      message: "Password reset successfully",
      credentials: {
        name: employee.name,
        email: employee.email,
        loginId: employee.loginId,
        password: newPassword.trim(),
      },
    });
  } catch (err) {
    console.error("Reset password error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// ---------------------------------------------------------------------
// CHANGE PASSWORD
// ---------------------------------------------------------------------


export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;
    const employeeId = req.employee?._id; // set by protectEmployee

    // ---------------------- VALIDATION ----------------------
    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "All fields are required."
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "New passwords do not match."
      });
    }

    
    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters long."
      });
    }

    if (!employeeId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized request. Token missing."
      });
    }

    // ---------------------- FIND EMPLOYEE ----------------------
    const employee = await Employee.findById(employeeId);

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found."
      });
    }

    // ---------------------- CHECK CURRENT PASSWORD ----------------------
    const isMatched = decryptPassword(employee.password) === currentPassword;

    if (!isMatched) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect."
      });
    }

    // ---------------------- UPDATE PASSWORD ----------------------
    if (currentPassword === newPassword) {
      return res.status(400).json({
        success: false,
        message: "New password must be different from the current one."
      });
    }

    employee.password = encryptPassword(newPassword);
    await employee.save();

    return res.status(200).json({
      success: true,
      message: "Password updated successfully."
    });

  } catch (error) {
    console.error("Change Password Error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error.",
      error: error.message
    });
  }
};


// ---------------------------------------------------------------------
// GET EMPLOYEE PASSWORD
// ---------------------------------------------------------------------
export const getEmployeePassword = async (req, res) => {
  const { id } = req.params;

  try {
    const employee = await Employee.findById(id);
    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found"
      });
    }

    const decryptedPassword = decryptPassword(employee.password);

    res.json({
      success: true,
      employee: {
        id: employee._id,
        name: employee.name,
        email: employee.email,
        loginId: employee.loginId,
      },
      password: decryptedPassword
    });
  } catch (err) {
    console.error("Get employee password error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// ---------------------------------------------------------------------
// TASK MANAGEMENT - ADD TASK FUNCTION
// ---------------------------------------------------------------------
// Interns create personal tasks for themselves. Admin calls (TaskAdmin) are
// routed to the assignment flow so they get review + notifications.
export const addTask = async (req, res) => {
  try {
    if (req.isAdmin) return assignTaskAdmin(req, res);

    const employeeId = req.employee?._id;   // from token, never from body
    if (!employeeId) {
      return res.status(401).json({ success: false, message: "Not authorized" });
    }

    const { title, description, type, priority, dueDate, progress, notes } = req.body;

    if (!title?.trim()) {
      return res.status(400).json({ success: false, message: "Title is required" });
    }
    if (type && !TASK_TYPES.includes(type)) {
      return res.status(400).json({ success: false, message: "Invalid task type" });
    }
    if (priority && !PRIORITIES.includes(priority)) {
      return res.status(400).json({ success: false, message: "Invalid priority" });
    }

    const pct = Math.min(100, Math.max(0, Number(progress) || 0));
    const task = await Task.create({
      employeeId,
      title: title.trim(),
      description: description || "",
      type: type || "Daily",
      priority: priority || "medium",
      dueDate: dueDate ? new Date(dueDate) : undefined,
      progress: pct,
      status: pct === 100 ? "Completed" : pct > 0 ? "In Progress" : "Pending",
      completedAt: pct === 100 ? new Date() : undefined,
      notes: notes || "",
      assignedBy: "self",
    });

    res.status(201).json({ success: true, task });
  } catch (error) {
    console.error("Add task error:", error);
    res.status(500).json({ success: false, message: "Could not create task" });
  }
};

// Fields each role may change through PATCH /task/:id
const ADMIN_TASK_FIELDS = ["title", "description", "requirements", "type", "priority", "dueDate", "status", "progress", "notes", "allowResubmission"];
const INTERN_TASK_FIELDS = ["progress", "notes"];
const INTERN_SELF_TASK_FIELDS = ["title", "description", "type", "priority", "dueDate", "progress", "status", "notes"];

export const updateTask = async (req, res) => {
  const { id } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid task ID format" });
    }

    const filter = req.isAdmin ? { _id: id } : { _id: id, employeeId: req.employee._id };
    const existing = await Task.findOne(filter);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Task not found" });
    }

    const allowed = req.isAdmin
      ? ADMIN_TASK_FIELDS
      : existing.assignedBy === "admin" ? INTERN_TASK_FIELDS : INTERN_SELF_TASK_FIELDS;

    const updateData = { lastUpdated: new Date() };
    for (const key of allowed) {
      if (req.body[key] !== undefined) updateData[key] = req.body[key];
    }
    if (updateData.type && !TASK_TYPES.includes(updateData.type)) {
      return res.status(400).json({ success: false, message: "Invalid task type" });
    }
    if (updateData.priority && !PRIORITIES.includes(updateData.priority)) {
      return res.status(400).json({ success: false, message: "Invalid priority" });
    }
    if (typeof updateData.status === "string") {
      // Older admin UI sends lowercase statuses ("completed", "in progress")
      const match = TASK_STATUSES.find((st) => st.toLowerCase() === updateData.status.toLowerCase());
      if (!match) return res.status(400).json({ success: false, message: "Invalid status" });
      updateData.status = match;
    }

    const reviewed = existing.assignedBy === "admin" && !req.isAdmin;
    if (updateData.progress !== undefined) {
      const pct = Math.min(100, Math.max(0, Number(updateData.progress) || 0));
      updateData.progress = pct;
      // Interns can't self-complete admin-assigned work; that happens on approval
      if (reviewed) {
        if (pct === 100) updateData.progress = 99;
        if (existing.status !== "Completed") updateData.status = pct > 0 ? "In Progress" : "Pending";
      } else if (updateData.status === undefined) {
        updateData.status = pct === 100 ? "Completed" : pct > 0 ? "In Progress" : "Pending";
      }
    }
    if (updateData.status === "Completed" && existing.status !== "Completed") {
      updateData.completedAt = new Date();
      updateData.progress = 100;
    } else if (updateData.status && updateData.status !== "Completed") {
      updateData.completedAt = null;
    }

    const task = await Task.findByIdAndUpdate(
      id,
      updateData,
      { new: true, runValidators: true }
    ).populate('employeeId', 'name email');

    if (req.isAdmin && existing.assignedBy === "admin") {
      const changed = ["title", "description", "requirements", "dueDate", "priority"].some((k) => req.body[k] !== undefined);
      if (changed) {
        await notify(existing.employeeId, {
          type: "task_updated",
          title: `Task updated: ${task.title}`,
          message: "An admin updated the details of this task.",
          link: "/employee/dashboard/my/tasks"
        });
      }
    }

    res.json({
      success: true,
      message: "Task updated successfully",
      task
    });

  } catch (err) {
    console.error("Update task error:", err);

    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: err.message });
    }

    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};

export const deleteTask = async (req, res) => {
  const { id } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid task ID format" });
    }

    // Interns may delete only their own personal tasks, never admin-assigned work
    const filter = req.isAdmin
      ? { _id: id }
      : { _id: id, employeeId: req.employee._id, assignedBy: { $ne: "admin" } };
    const task = await Task.findOneAndDelete(filter);

    if (!task) {
      return res.status(404).json({
        success: false,
        message: req.isAdmin ? "Task not found" : "Task not found or it was assigned by an admin",
      });
    }

    res.json({
      success: true,
      message: "Task deleted successfully",
      deletedTask: {
        id: task._id,
        title: task.title,
      },
    });
  } catch (err) {
    console.error("Delete task error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// ---------------------------------------------------------------------
// GET TASKS
// ---------------------------------------------------------------------
export const getTasks = async (req, res) => {
  try {
    const tasks = await Task.find({})
      .sort({ createdAt: -1 })
      .populate('employeeId', 'name email');

    res.json({
      success: true,
      tasks,
      count: tasks.length
    });
  } catch (err) {
    console.error("Get tasks error:", err);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: err.message,
    });
  }
};

// ---------------------------------------------------------------------
// GET EMPLOYEE TASKS
// ---------------------------------------------------------------------
export const getEmployeeTasks = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Employee ID is required",
      });
    }

    const employee = await Employee.findById(id).select("name email position department");
    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    const tasks = await Task.find({ employeeId: id })
      .sort({ createdAt: -1 })
      .populate("employeeId", "name email position department");

    res.json({
      success: true,
      tasks,
      employee: {
        _id: employee._id,
        name: employee.name,
        email: employee.email,
        position: employee.position,
        department: employee.department,
      },
      count: tasks.length,
    });
  } catch (err) {
    console.error("Get employee tasks error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message,
    });
  }
};

// ---------------------------------------------------------------------
// GET EMPLOYEE ATTENDANCE
// ---------------------------------------------------------------------
export const getEmployeeAttendance = async (req, res) => {
  try {
    const { id } = req.params;
    const { startDate, endDate } = req.query;

    let query = { employeeId: id };

    if (startDate && endDate) {
      query.date = {
        $gte: new Date(startDate),
        $lte: new Date(endDate)
      };
    }

    const attendance = await Attendance.find(query)
      .sort({ date: -1 })
      .populate('employeeId', 'name email position department')
      .limit(100);

    const totalDaysAttended = await Attendance.countDocuments({
      employeeId: id,
      clockIn: { $exists: true },
      clockOut: { $exists: true }
    });

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

    const currentMonthDaysAttended = await Attendance.countDocuments({
      employeeId: id,
      date: { $gte: startOfMonth, $lte: endOfMonth },
      clockIn: { $exists: true },
      clockOut: { $exists: true }
    });

    res.json({
      success: true,
      attendance,
      count: attendance.length,
      stats: {
        totalDaysAttended,
        currentMonthDaysAttended
      }
    });
  } catch (err) {
    console.error("Get employee attendance error:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};

// ---------------------------------------------------------------------
// GET EMPLOYEE PERFORMANCE
// ---------------------------------------------------------------------
export const getEmployeePerformance = async (req, res) => {
  try {
    const employeeId = req.params.id;

    const employee = await Employee.findById(employeeId);
    if (!employee) {
      return res.status(404).json({
        success: false,
        message: 'Employee not found'
      });
    }

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const tasks = await Task.find({
      employeeId: employeeId,
      createdAt: { $gte: thirtyDaysAgo }
    });

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter(task =>
      task.status === 'Completed' || task.status === 'completed'
    ).length;

    const taskCompletionRate = totalTasks > 0 ?
      Math.round((completedTasks / totalTasks) * 100) : 0;

    const attendanceRecords = await Attendance.find({
      employeeId: employeeId,
      date: { $gte: thirtyDaysAgo }
    });

    const totalAttendanceDays = attendanceRecords.length;
    const presentDays = attendanceRecords.filter(record =>
      record.status === 'Present' || record.status === 'present'
    ).length;

    const attendanceRate = totalAttendanceDays > 0 ?
      Math.round((presentDays / totalAttendanceDays) * 100) : 0;

    const performanceScore = Math.round(
      (taskCompletionRate * 0.6) +
      (attendanceRate * 0.4)
    );

    const finalPerformanceScore = Math.min(100, Math.max(0, performanceScore));

    let performanceLevel;
    if (finalPerformanceScore >= 90) {
      performanceLevel = 'Excellent';
    } else if (finalPerformanceScore >= 80) {
      performanceLevel = 'Very Good';
    } else if (finalPerformanceScore >= 70) {
      performanceLevel = 'Good';
    } else if (finalPerformanceScore >= 60) {
      performanceLevel = 'Satisfactory';
    } else {
      performanceLevel = 'Needs Improvement';
    }

    const performanceData = {
      success: true,
      performance: finalPerformanceScore,
      performanceLevel: performanceLevel,
      breakdown: {
        taskCompletion: {
          rate: taskCompletionRate,
          completed: completedTasks,
          total: totalTasks
        },
        attendance: {
          rate: attendanceRate,
          present: presentDays,
          total: totalAttendanceDays,
          period: 'last 30 days'
        }
      },
      employee: {
        id: employee._id,
        name: employee.name,
        email: employee.email,
        department: employee.department,
        position: employee.position
      }
    };

    res.status(200).json(performanceData);

  } catch (error) {
    console.error('Get employee performance error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while calculating performance',
      error: error.message
    });
  }
};

// ---------------------------------------------------------------------
// GET CURRENT EMPLOYEE
// ---------------------------------------------------------------------
export const getCurrentEmployee = async (req, res) => {
  try {
    // Ensure authenticated user exists in request
    const employeeId = req.employee?.id;

    if (!employeeId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized - Employee ID missing from token"
      });
    }

    // Fetch employee excluding password
    const employee = await Employee.findById(employeeId).select("-password");

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found"
      });
    }

    // Fetch tasks & attendance for this employee only
    const tasks = await Task.find({ employeeId: employee._id });

    // Task analytics
    const completedTasks = tasks.filter(task =>
      ["Completed", "completed"].includes(task.status)
    ).length;

    const taskCompletionRate =
      tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0;

    // Attendance analytics
    const totalDaysAttended = await Attendance.countDocuments({
      employeeId: employee._id,
      clockIn: { $exists: true },
      clockOut: { $exists: true }
    });

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const currentMonthAttendance = await Attendance.countDocuments({
      employeeId: employee._id,
      date: { $gte: startOfMonth },
      status: "Present"
    });

    // Fetch recent tasks and attendance
    const recentTasks = await Task.find({ employeeId: employee._id })
      .sort({ createdAt: -1 })
      .limit(5)
      .select("title status priority dueDate createdAt");

    const recentAttendance = await Attendance.find({ employeeId: employee._id })
      .sort({ date: -1 })
      .limit(7)
      .select("date clockIn clockOut status hoursWorked");

    // Preparing response payload
    const employeeData = {
      _id: employee._id,
      id: employee._id,
      name: employee.name,
      email: employee.email,
      phone: employee.phone || "",
      loginId: employee.loginId,
      position: employee.position,
      department: employee.department,
      employeeType: employee.employeeType,
      status: employee.status,
      joiningDate: employee.joiningDate,
      internshipEndDate: employee.internshipEndDate,
      internshipStatus: employee.internshipStatus || "Ongoing",
      batch: employee.batch || "",
      workMode: workModeOf(employee),
      program: employee.program || "",
      college: employee.college || "",
      degree: employee.degree || "",
      graduationYear: employee.graduationYear || null,
      profileMissing: employee.employeeType === "Intern" ? profileMissing(employee) : [],
      performance: employee.performance,
      createdAt: employee.createdAt,
      updatedAt: employee.updatedAt,

      stats: {
        totalTasks: tasks.length,
        completedTasks,
        pendingTasks: tasks.length - completedTasks,
        taskCompletionRate,
        totalDaysAttended,
        currentMonthAttendance,
        attendancePercentage: Math.round((currentMonthAttendance / 22) * 100),
        overallPerformance: employee.performance || taskCompletionRate
      },

      recentActivity: {
        tasks: recentTasks,
        attendance: recentAttendance
      }
    };

    return res.status(200).json({
      success: true,
      message: "Employee data retrieved successfully",
      employee: employeeData
    });

  } catch (error) {
    console.error("Get current employee error:", error);

    res.status(500).json({
      success: false,
      message: "Server error while fetching employee data",
      error: error.message
    });
  }
};


// ---------------------------------------------------------------------
// UPDATE PROFILE
// ---------------------------------------------------------------------
export const updateProfile = async (req, res) => {
  try {
    // Department, position and internship fields are admin-managed
    const { name, email, phone } = req.body;
    const employeeId = req.employee?._id;

    // ----------- AUTH CHECK -----------
    if (!employeeId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized request"
      });
    }

    // ----------- REQUIRED FIELDS VALIDATION -----------
    if (!name?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Name is required"
      });
    }

    if (!email?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Email is required"
      });
    }

    const formattedEmail = email.trim().toLowerCase();

    if (!/^[\w.-]+@[\w.-]+\.\w+$/.test(formattedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Invalid email format"
      });
    }

    // ----------- FIND EMPLOYEE -----------
    const employee = await Employee.findById(employeeId);

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found"
      });
    }

    // ----------- UNIQUE EMAIL CHECK -----------
    if (formattedEmail !== employee.email.toLowerCase()) {
      const exists = await Employee.findOne({
        email: formattedEmail,
        _id: { $ne: employeeId }
      });

      if (exists) {
        return res.status(400).json({
          success: false,
          message: "Email already in use"
        });
      }
    }

    // ----------- UPDATE DATA -----------
    const updatedData = {
      name: name.trim(),
      email: formattedEmail,
      updatedAt: new Date()
    };

    if (typeof phone === "string") {
      const cleanPhone = phone.trim();
      if (cleanPhone && !/^[+\d][\d\s-]{6,19}$/.test(cleanPhone)) {
        return res.status(400).json({ success: false, message: "Invalid phone number" });
      }
      updatedData.phone = cleanPhone;
    }
    if (name.trim().length > 100) {
      return res.status(400).json({ success: false, message: "Name is too long" });
    }

    // Optional profile details (same rules as the staff forms)
    const extra = {};
    for (const k of ["program", "college", "degree", "graduationYear"]) {
      if (req.body[k] !== undefined && String(req.body[k] ?? "").trim() !== String(employee[k] ?? "").trim()) extra[k] = req.body[k];
    }
    const locked = ["program", "college", "degree"].filter((k) => k in extra && String(employee[k] ?? "").trim() !== "");
    if (locked.length) {
      return res.status(403).json({
        success: false,
        message: "Course, domain and college can be changed only through the one-time internship details update.",
      });
    }
    if (Object.keys(extra).length) {
      const { data, errors } = normalizeIntern(extra, { partial: true });
      if (errors.length) return res.status(400).json({ success: false, message: errors[0], errors });
      Object.assign(updatedData, data);
    }
    // The email is the login: keep them together (a different legacy login ID stays)
    if (formattedEmail !== employee.email.toLowerCase() && (!employee.loginId || employee.loginId.toLowerCase() === employee.email.toLowerCase())) {
      updatedData.loginId = formattedEmail;
    }

    const updatedEmployee = await Employee.findByIdAndUpdate(
      employeeId,
      { $set: updatedData },
      { new: true, runValidators: true }
    ).select("-password");

    // ----------- STATS REBUILDING -----------
    const tasks = await Task.find({ employeeId });
    const completedTasks = tasks.filter(t => ["Completed", "completed"].includes(t.status)).length;
    const taskCompletionRate = tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0;

    const totalDaysAttended = await Attendance.countDocuments({
      employeeId,
      clockIn: { $exists: true },
      clockOut: { $exists: true }
    });

    // ----------- SUCCESS RESPONSE -----------
    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      employee: {
        _id: updatedEmployee._id,
        name: updatedEmployee.name,
        email: updatedEmployee.email,
        phone: updatedEmployee.phone || "",
        loginId: updatedEmployee.loginId,
        department: updatedEmployee.department,
        position: updatedEmployee.position,
        employeeType: updatedEmployee.employeeType,
        status: updatedEmployee.status,
        joiningDate: updatedEmployee.joiningDate,
        internshipEndDate: updatedEmployee.internshipEndDate,
        internshipStatus: updatedEmployee.internshipStatus,
        batch: updatedEmployee.batch,
        workMode: workModeOf(updatedEmployee),
        program: updatedEmployee.program || "",
        college: updatedEmployee.college || "",
        degree: updatedEmployee.degree || "",
        graduationYear: updatedEmployee.graduationYear || null,
        profileMissing: updatedEmployee.employeeType === "Intern" ? profileMissing(updatedEmployee) : [],
        stats: {
          totalTasks: tasks.length,
          completedTasks,
          taskCompletionRate,
          totalDaysAttended
        }
      }
    });

  } catch (error) {
    console.error("UpdateProfile Error:", error);

    // Duplicate email error
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "Email already exists"
      });
    }

    // Mongoose validation errors
    if (error.name === "ValidationError") {
      const messages = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: messages
      });
    }

    // Fallback
    return res.status(500).json({
      success: false,
      message: "Server error. Please try again later.",
      error: error.message
    });
  }
};

export const updateTaskByEmployee = async (req, res) => {
  const { taskId } = req.params;
  // Ownership comes from the token, not the URL
  const employeeId = req.employee._id;
  const updates = {};
  for (const key of ["progress", "notes"]) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }

  try {
    if (!employeeId || !taskId) {
      return res.status(400).json({
        success: false,
        message: "Employee ID and Task ID are required"
      });
    }

    const updateData = {
      ...updates,
      updatedAt: new Date()
    };

    // Auto-update status based on progress
    if (updates.progress !== undefined) {
      updates.progress = Math.min(100, Math.max(0, Number(updates.progress) || 0));
      const current = await Task.findOne({ _id: taskId, employeeId }).select("assignedBy");
      if (current?.assignedBy === "admin" && updates.progress === 100) updates.progress = 99;
      updateData.progress = updates.progress;
      if (updates.progress === 100) {
        updateData.status = "Completed";
        updateData.completedAt = new Date();
      } else if (updates.progress > 0) {
        updateData.status = "In Progress";
      } else {
        updateData.status = "Pending";
      }
    }

    // Find task by employeeId + taskId
    const task = await Task.findOneAndUpdate(
      { _id: taskId, employeeId },
      updateData,
      { new: true, runValidators: true }
    ).populate("employeeId", "name email");

    if (!task) {
      return res.status(404).json({
        success: false,
        message: "Task not found for this employee"
      });
    }

    res.status(200).json({
      success: true,
      message: "Task updated successfully",
      task: {
        _id: task._id,
        title: task.title,
        description: task.description,
        status: task.status,
        priority: task.priority,
        progress: task.progress,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        employee: {
          _id: task.employeeId._id,
          name: task.employeeId.name,
          email: task.employeeId.email
        }
      }
    });

  } catch (err) {
    console.error("Update Task Error:", err);

    if (err.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid ID format"
      });
    }

    res.status(500).json({
      success: false,
      message: "Server error",
      error: err.message
    });
  }
};
export const getEmployeeWithTasks = async (req, res) => {
  try {
    const { id } = req.params;

    const employee = await Employee.findById(id)
      .select("name email") // ✅ only name & email
      .populate({
        path: "tasks",
        select: "title description status priority progress createdAt updatedAt",
        options: { sort: { createdAt: -1 } }
      });

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found"
      });
    }

    res.status(200).json({
      success: true,
      employee: {
        _id: employee._id,
        name: employee.name,
        email: employee.email,
        tasks: employee.tasks
      }
    });
  } catch (error) {
    console.error("Get Employee With Tasks Error:", error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};
export const getMyTasks = async (req, res) => {
  try {
    // req.employee comes from protectEmployee middleware
    const employeeId = req.employee._id;

    if (!employeeId) {
      return res.status(401).json({
        success: false,
        message: 'Authentication failed - employee ID not found',
      });
    }

    const tasks = await Task.find({ employeeId })
      .sort({ createdAt: -1 })          // newest tasks first
      .select('-__v')                   // remove mongoose version key
      .lean();                          // faster plain JS objects

    res.status(200).json({
      success: true,
      count: tasks.length,
      data: tasks,
    });
  } catch (error) {
    console.error('Error fetching employee tasks:', error);

    res.status(500).json({
      success: false,
      message: 'Server error while fetching tasks',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined,
    });
  }
};