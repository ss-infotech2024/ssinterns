// src/controllers/internController.js
// Intern workflow: overview, task submission & review, notifications,
// announcements, attendance summaries and the admin internship overview.
import mongoose from "mongoose";
import { cached } from "../utils/cache.js";
import { startOfDay, endOfDay, addDays, startOfMonth } from "date-fns";
import Employee from "../models/employeeModel.js";
import Task from "../models/taskModel.js";
import Attendance from "../models/attendenceModel.js";
import Notification from "../models/notificationModel.js";
import Announcement from "../models/announcementModel.js";
import {
  computeTaskStats,
  computeAttendanceStats,
  computeInternshipProgress,
  monthRange,
  taskBucket,
  isTaskCompleted,
  performanceScore,
  performanceLevel
} from "../utils/internMetrics.js";

const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const TASK_TYPES = ["Daily", "Weekly", "Monthly", "Project"];
const PRIORITIES = ["low", "medium", "high", "urgent"];

// Profile fields an intern may see about themselves (no salary figures)
const SELF_FIELDS =
  "name email phone loginId position department employeeType status joiningDate internshipEndDate internshipStatus batch workMode createdAt";

const isValidUrl = (s) => {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

export const notify = async (recipients, payload) => {
  try {
    const list = (Array.isArray(recipients) ? recipients : [recipients]).filter(Boolean);
    if (!list.length) return;
    await Notification.insertMany(list.map((recipient) => ({ recipient, ...payload })));
  } catch (err) {
    // Notifications are best-effort; never fail the main action because of them
    console.error("Notification error:", err.message);
  }
};

const announcementFilterFor = (employee) => ({
  $or: [{ department: null }, { department: { $exists: false } }, { department: employee.department }]
});

/* =====================================================================
   INTERN: OVERVIEW (single call that powers the intern dashboard)
   ===================================================================== */
export const getMyOverview = async (req, res) => {
  try {
    const employee = await Employee.findById(req.employee._id).select(SELF_FIELDS).lean();
    employee.workMode = employee.workMode || "WFO";
    const now = new Date();
    const { start: mStart, end: mEnd } = monthRange();

    const [tasks, monthRecords, allRecords, announcements, unread, todayRecord] = await Promise.all([
      Task.find({ employeeId: employee._id }).sort({ createdAt: -1 }).lean(),
      Attendance.find({ employeeId: employee._id, date: { $gte: mStart, $lte: mEnd } }).lean(),
      Attendance.find({ employeeId: employee._id }).select("date status hoursWorked").lean(),
      Announcement.find(announcementFilterFor(employee)).sort({ createdAt: -1 }).limit(3).lean(),
      Notification.countDocuments({ recipient: employee._id, read: false }),
      Attendance.findOne({ employeeId: employee._id, date: { $gte: startOfDay(now), $lte: endOfDay(now) } }).lean()
    ]);

    const taskStats = computeTaskStats(tasks, now);
    const internship = computeInternshipProgress(employee, now);
    const monthAttendance = computeAttendanceStats(monthRecords, {
      from: mStart, to: now, joiningDate: employee.joiningDate, endDate: employee.internshipEndDate
    });
    const overallAttendance = computeAttendanceStats(allRecords, {
      from: employee.joiningDate || employee.createdAt, to: now,
      joiningDate: employee.joiningDate, endDate: employee.internshipEndDate
    });

    const withBucket = tasks.map((t) => ({ ...t, bucket: taskBucket(t, now) }));
    const priorityRank = { urgent: 0, high: 1, medium: 2, low: 3 };
    const todayTasks = withBucket
      .filter((t) => ["today", "overdue"].includes(t.bucket) ||
        (t.bucket === "upcoming" && !t.dueDate && t.type === "Daily" && new Date(t.createdAt) >= startOfDay(now)))
      .sort((a, b) => (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9))
      .slice(0, 6);
    const upcoming = withBucket
      .filter((t) => t.bucket === "upcoming" && t.dueDate && new Date(t.dueDate) <= addDays(now, 7))
      .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
      .slice(0, 5);

    // Activity feed from submission/review history
    const activity = [];
    for (const t of tasks) {
      if (t.assignedBy === "admin") {
        activity.push({ kind: "assigned", at: t.createdAt, taskId: t._id, title: t.title });
      }
      for (const s of t.submissions || []) {
        activity.push({ kind: "submitted", at: s.submittedAt, taskId: t._id, title: t.title });
        if (s.reviewedAt && s.reviewStatus !== "Submitted") {
          activity.push({
            kind: s.reviewStatus === "Approved" ? "approved" : "rejected",
            at: s.reviewedAt, taskId: t._id, title: t.title, feedback: s.feedback
          });
        }
      }
    }
    activity.sort((a, b) => new Date(b.at) - new Date(a.at));

    const score = performanceScore(taskStats.completionRate, overallAttendance.percentage);

    res.json({
      success: true,
      profile: employee,
      internship,
      tasks: taskStats,
      attendance: {
        month: monthAttendance,
        overall: overallAttendance,
        today: todayRecord
          ? {
              clockIn: todayRecord.clockIn, clockOut: todayRecord.clockOut || null, status: todayRecord.status,
              hoursWorked: todayRecord.hoursWorked || 0, autoClockIn: !!todayRecord.autoClockIn,
            }
          : null
      },
      performance: { score, level: performanceLevel(score) },
      todayTasks,
      upcoming,
      recentActivity: activity.slice(0, 8),
      announcements,
      unreadNotifications: unread
    });
  } catch (err) {
    console.error("Get my overview error:", err);
    res.status(500).json({ success: false, message: "Could not load your overview" });
  }
};

/* =====================================================================
   INTERN: TASK DETAIL & SUBMISSION
   ===================================================================== */
export const getMyTaskById = async (req, res) => {
  const { id } = req.params;
  if (!isId(id)) return res.status(400).json({ success: false, message: "Invalid task ID" });

  const task = await Task.findOne({ _id: id, employeeId: req.employee._id }).lean();
  if (!task) return res.status(404).json({ success: false, message: "Task not found" });
  res.json({ success: true, task: { ...task, bucket: taskBucket(task) } });
};

export const submitMyTask = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) return res.status(400).json({ success: false, message: "Invalid task ID" });

    const text = String(req.body.text || "").trim();
    const link = String(req.body.link || "").trim();

    if (!text && !link) {
      return res.status(400).json({ success: false, message: "Add a description of your work or a link to it" });
    }
    if (text.length > 5000) {
      return res.status(400).json({ success: false, message: "Description is too long (max 5000 characters)" });
    }
    if (link && !isValidUrl(link)) {
      return res.status(400).json({ success: false, message: "Please enter a valid link starting with http:// or https://" });
    }

    const task = await Task.findOne({ _id: id, employeeId: req.employee._id });
    if (!task) return res.status(404).json({ success: false, message: "Task not found" });

    if (task.reviewStatus === "Approved") {
      return res.status(400).json({ success: false, message: "This task is already approved" });
    }
    if (task.reviewStatus === "Submitted") {
      return res.status(400).json({ success: false, message: "Your submission is already awaiting review" });
    }
    if (task.reviewStatus === "Rejected" && task.allowResubmission === false) {
      return res.status(400).json({ success: false, message: "Resubmission is not allowed for this task" });
    }

    const now = new Date();
    task.submissions.push({ text, link, submittedAt: now, reviewStatus: "Submitted" });
    task.submittedAt = now;
    task.lastUpdated = now;

    if (task.assignedBy === "admin") {
      // Admin-assigned work waits for review before it counts as completed
      task.reviewStatus = "Submitted";
      if (task.status === "Pending" || task.status === "On Hold") task.status = "In Progress";
      task.progress = Math.max(task.progress || 0, 90);
    } else {
      // Personal tasks have no reviewer: submitting completes them
      task.reviewStatus = "Approved";
      task.submissions[task.submissions.length - 1].reviewStatus = "Approved";
      task.submissions[task.submissions.length - 1].reviewedAt = now;
      task.status = "Completed";
      task.progress = 100;
      task.completedAt = now;
    }

    await task.save();
    res.json({ success: true, message: task.assignedBy === "admin" ? "Submitted for review" : "Task completed", task });
  } catch (err) {
    console.error("Submit task error:", err);
    res.status(500).json({ success: false, message: "Could not submit task" });
  }
};

/* =====================================================================
   INTERN: NOTIFICATIONS & ANNOUNCEMENTS
   ===================================================================== */
export const getMyNotifications = async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
  const [items, unread] = await Promise.all([
    Notification.find({ recipient: req.employee._id }).sort({ createdAt: -1 }).limit(limit).lean(),
    Notification.countDocuments({ recipient: req.employee._id, read: false })
  ]);
  res.json({ success: true, notifications: items, unread });
};

export const markMyNotificationsRead = async (req, res) => {
  const filter = { recipient: req.employee._id, read: false };
  if (req.body?.id) {
    if (!isId(req.body.id)) return res.status(400).json({ success: false, message: "Invalid id" });
    filter._id = req.body.id;
  }
  await Notification.updateMany(filter, { $set: { read: true } });
  res.json({ success: true });
};

export const getMyAnnouncements = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 10));
  const filter = announcementFilterFor(req.employee);
  const [items, total] = await Promise.all([
    Announcement.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).select("-createdBy").lean(),
    Announcement.countDocuments(filter)
  ]);
  res.json({ success: true, announcements: items, total, page, pages: Math.ceil(total / limit) });
};

/* =====================================================================
   INTERN: MONTHLY ATTENDANCE SUMMARY
   ===================================================================== */
export const getMyAttendanceSummary = async (req, res) => {
  try {
    const employee = req.employee;
    const { start, end } = monthRange(req.query.month);
    const now = new Date();
    const to = end < now ? end : now;

    const records = await Attendance.find({ employeeId: employee._id, date: { $gte: start, $lte: end } })
      .sort({ date: -1 })
      .select("date clockIn clockOut hoursWorked status location.name location.distanceFromOffice")
      .lean();

    const summary = start > now
      ? { workingDays: 0, daysAttended: 0, counts: {}, totalHours: 0, percentage: null }
      : computeAttendanceStats(records, {
          from: start, to, joiningDate: employee.joiningDate, endDate: employee.internshipEndDate
        });

    res.json({
      success: true,
      month: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`,
      summary,
      records
    });
  } catch (err) {
    console.error("Attendance summary error:", err);
    res.status(500).json({ success: false, message: "Could not load attendance summary" });
  }
};

/* =====================================================================
   ADMIN: TASKS (list, assign, review)
   ===================================================================== */
export const getAllTasksAdmin = async (req, res) => {
  try {
    const { status, reviewStatus, employeeId, q, assignedBy } = req.query;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit) || 500));

    const filter = {};
    if (status) filter.status = status;
    if (reviewStatus) filter.reviewStatus = reviewStatus;
    if (assignedBy) filter.assignedBy = assignedBy;
    if (employeeId) {
      if (!isId(employeeId)) return res.status(400).json({ success: false, message: "Invalid employeeId" });
      filter.employeeId = employeeId;
    }
    if (q) {
      const safe = String(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100);
      filter.title = { $regex: safe, $options: "i" };
    }
    // Hide tasks that belong to soft-deleted interns
    const deletedIds = await Employee.find({ deletedAt: { $ne: null } }).distinct("_id");
    if (deletedIds.length) {
      filter.employeeId = filter.employeeId
        ? { $eq: filter.employeeId, $nin: deletedIds }
        : { $nin: deletedIds };
    }

    const [tasks, total] = await Promise.all([
      Task.find(filter)
        .sort({ lastUpdated: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("employeeId", "name email department position")
        .lean(),
      Task.countDocuments(filter)
    ]);

    res.json({ success: true, tasks, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    console.error("Admin get tasks error:", err);
    res.status(500).json({ success: false, message: "Could not load tasks" });
  }
};

// Assign one task to one or many interns. Skips interns that already have an
// open task with the same title due the same day (duplicate protection).
export const assignTaskAdmin = async (req, res) => {
  try {
    const { title, description, requirements, type, priority, dueDate, notes } = req.body;
    let ids = req.body.employeeIds || (req.body.employeeId ? [req.body.employeeId] : []);
    if (!Array.isArray(ids)) ids = [ids];
    ids = [...new Set(ids.map(String))];

    if (!title?.trim()) return res.status(400).json({ success: false, message: "Title is required" });
    if (!ids.length) return res.status(400).json({ success: false, message: "Select at least one intern" });
    if (ids.some((i) => !isId(i))) return res.status(400).json({ success: false, message: "Invalid intern ID" });
    if (type && !TASK_TYPES.includes(type)) return res.status(400).json({ success: false, message: "Invalid task type" });
    if (priority && !PRIORITIES.includes(priority)) return res.status(400).json({ success: false, message: "Invalid priority" });

    const due = dueDate ? new Date(dueDate) : undefined;
    if (due && isNaN(due.getTime())) return res.status(400).json({ success: false, message: "Invalid due date" });

    const interns = await Employee.find({ _id: { $in: ids } }).select("_id name").lean();
    if (interns.length !== ids.length) {
      return res.status(404).json({ success: false, message: "One or more interns were not found" });
    }

    const cleanTitle = title.trim();
    const dupFilter = {
      employeeId: { $in: ids },
      title: { $regex: `^${cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
      status: { $ne: "Completed" }
    };
    if (due) dupFilter.dueDate = { $gte: startOfDay(due), $lte: endOfDay(due) };
    else dupFilter.dueDate = { $exists: false };
    const dups = await Task.find(dupFilter).select("employeeId").lean();
    const dupSet = new Set(dups.map((d) => String(d.employeeId)));

    const targets = interns.filter((i) => !dupSet.has(String(i._id)));
    const skipped = interns.filter((i) => dupSet.has(String(i._id))).map((i) => i.name);

    if (!targets.length) {
      return res.status(409).json({
        success: false,
        message: "This task is already assigned (and still open) for the selected intern(s)",
        skipped
      });
    }

    const created = await Task.insertMany(
      targets.map((i) => ({
        employeeId: i._id,
        title: cleanTitle,
        description: description?.trim() || "",
        requirements: requirements?.trim() || "",
        type: type || "Daily",
        priority: priority || "medium",
        dueDate: due,
        notes: notes?.trim() || "",
        status: "Pending",
        progress: 0,
        assignedBy: "admin",
        reviewStatus: "Not Submitted"
      }))
    );

    await notify(targets.map((i) => i._id), {
      type: "task_assigned",
      title: `New task: ${cleanTitle}`,
      message: due ? `Due ${due.toDateString()}` : "No due date",
      link: "/employee/dashboard/my/tasks"
    });

    const populated = await Task.find({ _id: { $in: created.map((c) => c._id) } })
      .populate("employeeId", "name email department position")
      .lean();

    res.status(201).json({
      success: true,
      message: `Task assigned to ${created.length} intern${created.length > 1 ? "s" : ""}` +
        (skipped.length ? ` (skipped ${skipped.length} duplicate${skipped.length > 1 ? "s" : ""})` : ""),
      tasks: populated,
      task: populated[0],
      skipped
    });
  } catch (err) {
    console.error("Assign task error:", err);
    res.status(500).json({ success: false, message: "Could not assign task" });
  }
};

export const reviewTaskAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    const { decision, feedback, allowResubmission } = req.body;
    if (!isId(id)) return res.status(400).json({ success: false, message: "Invalid task ID" });
    if (!["approve", "reject"].includes(decision)) {
      return res.status(400).json({ success: false, message: "Decision must be approve or reject" });
    }
    const cleanFeedback = String(feedback || "").trim().slice(0, 2000);
    if (decision === "reject" && !cleanFeedback) {
      return res.status(400).json({ success: false, message: "Please explain what needs to change" });
    }

    const task = await Task.findById(id);
    if (!task) return res.status(404).json({ success: false, message: "Task not found" });
    if (task.reviewStatus !== "Submitted") {
      return res.status(400).json({ success: false, message: "Only submitted tasks can be reviewed" });
    }

    const now = new Date();
    const last = task.submissions[task.submissions.length - 1];
    const approved = decision === "approve";

    if (last) {
      last.reviewStatus = approved ? "Approved" : "Rejected";
      last.feedback = cleanFeedback;
      last.reviewedAt = now;
    }
    task.reviewStatus = approved ? "Approved" : "Rejected";
    task.feedback = cleanFeedback;
    task.reviewedAt = now;
    task.lastUpdated = now;
    if (typeof allowResubmission === "boolean") task.allowResubmission = allowResubmission;

    if (approved) {
      task.status = "Completed";
      task.progress = 100;
      task.completedAt = now;
    } else {
      task.status = "In Progress";
      task.completedAt = undefined;
    }
    await task.save();

    await notify(task.employeeId, {
      type: approved ? "task_approved" : "task_rejected",
      title: approved ? `Approved: ${task.title}` : `Changes requested: ${task.title}`,
      message: cleanFeedback || (approved ? "Great work!" : ""),
      link: "/employee/dashboard/submissions"
    });

    await task.populate("employeeId", "name email department position");
    res.json({ success: true, message: approved ? "Submission approved" : "Submission rejected", task });
  } catch (err) {
    console.error("Review task error:", err);
    res.status(500).json({ success: false, message: "Could not review task" });
  }
};

/* =====================================================================
   ADMIN: ANNOUNCEMENTS
   ===================================================================== */
export const listAnnouncementsAdmin = async (req, res) => {
  const items = await Announcement.find({}).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ success: true, announcements: items });
};

export const createAnnouncementAdmin = async (req, res) => {
  try {
    const title = String(req.body.title || "").trim();
    const body = String(req.body.body || "").trim();
    const priority = req.body.priority === "important" ? "important" : "normal";
    const department = req.body.department ? Number(req.body.department) : null;

    if (!title || !body) return res.status(400).json({ success: false, message: "Title and message are required" });
    if (title.length > 200 || body.length > 5000) {
      return res.status(400).json({ success: false, message: "Title or message is too long" });
    }
    if (department !== null && !Number.isInteger(department)) {
      return res.status(400).json({ success: false, message: "Invalid department" });
    }

    const announcement = await Announcement.create({ title, body, priority, department, createdBy: req.user._id });

    const recipientFilter = { status: "Active" };
    if (department !== null) recipientFilter.department = department;
    const recipients = await Employee.find(recipientFilter).select("_id").lean();
    await notify(recipients.map((r) => r._id), {
      type: "announcement",
      title: `Announcement: ${title}`,
      message: body.slice(0, 200),
      link: "/employee/dashboard/announcements"
    });

    res.status(201).json({ success: true, announcement });
  } catch (err) {
    console.error("Create announcement error:", err);
    res.status(500).json({ success: false, message: "Could not create announcement" });
  }
};

export const deleteAnnouncementAdmin = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid id" });
  const doc = await Announcement.findByIdAndDelete(req.params.id);
  if (!doc) return res.status(404).json({ success: false, message: "Announcement not found" });
  res.json({ success: true, message: "Announcement deleted" });
};

/* =====================================================================
   ADMIN: INTERNSHIP LIFECYCLE
   ===================================================================== */
export const updateInternshipStatusAdmin = async (req, res) => {
  const { id } = req.params;
  const { internshipStatus } = req.body;
  if (!isId(id)) return res.status(400).json({ success: false, message: "Invalid intern ID" });
  if (!["Ongoing", "Completed", "Discontinued"].includes(internshipStatus)) {
    return res.status(400).json({ success: false, message: "Invalid internship status" });
  }

  const update = { internshipStatus };
  // Completing an internship stamps the end date if none was planned
  const emp = await Employee.findById(id).select("internshipEndDate name");
  if (!emp) return res.status(404).json({ success: false, message: "Intern not found" });
  if (internshipStatus === "Completed" && !emp.internshipEndDate) update.internshipEndDate = new Date();

  const updated = await Employee.findByIdAndUpdate(id, { $set: update }, { new: true }).select("-password");
  await notify(id, {
    type: "internship",
    title: `Internship status: ${internshipStatus}`,
    message: internshipStatus === "Completed" ? "Congratulations on completing your internship!" : "",
    link: "/employee/dashboard/profile"
  });
  res.json({ success: true, message: "Internship status updated", employee: updated });
};

// Full progress card for one intern (admin view)
export const getInternProgressAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) return res.status(400).json({ success: false, message: "Invalid intern ID" });
    const employee = await Employee.findById(id).select("-password").lean();
    if (!employee) return res.status(404).json({ success: false, message: "Intern not found" });
    employee.workMode = employee.workMode || "WFO";

    const now = new Date();
    const { start: mStart } = monthRange();
    const [tasks, records] = await Promise.all([
      Task.find({ employeeId: id }).sort({ createdAt: -1 }).lean(),
      Attendance.find({ employeeId: id }).select("date status hoursWorked clockIn clockOut").sort({ date: -1 }).lean()
    ]);

    const taskStats = computeTaskStats(tasks, now);
    const overall = computeAttendanceStats(records, {
      from: employee.joiningDate || employee.createdAt, to: now,
      joiningDate: employee.joiningDate, endDate: employee.internshipEndDate
    });
    const month = computeAttendanceStats(records.filter((r) => new Date(r.date) >= mStart), {
      from: mStart, to: now, joiningDate: employee.joiningDate, endDate: employee.internshipEndDate
    });
    const score = performanceScore(taskStats.completionRate, overall.percentage);

    res.json({
      success: true,
      employee,
      internship: computeInternshipProgress(employee, now),
      tasks: taskStats,
      attendance: { overall, month, recent: records.slice(0, 10) },
      performance: { score, level: performanceLevel(score) },
      recentTasks: tasks.slice(0, 10)
    });
  } catch (err) {
    console.error("Intern progress error:", err);
    res.status(500).json({ success: false, message: "Could not load intern progress" });
  }
};

/* =====================================================================
   ADMIN: INTERNSHIP OVERVIEW (dashboard statistics)
   ===================================================================== */
// The dashboard is read by every admin and is expensive (whole-dataset
// statistics), so it is computed at most once per ADMIN_OVERVIEW_CACHE_MS and
// shared by all concurrent callers.
const OVERVIEW_TTL_MS = Number(process.env.ADMIN_OVERVIEW_CACHE_MS) || 20_000;
export const getAdminOverview = async (req, res) => {
  try {
    res.json(await cached("admin-overview", OVERVIEW_TTL_MS, buildAdminOverview));
  } catch (err) {
    console.error("Admin overview error:", err);
    res.status(500).json({ success: false, message: "Could not load overview" });
  }
};

const buildAdminOverview = async () => {
  {
    const now = new Date();
    const todayStart = startOfDay(now);
    const todayEnd = endOfDay(now);
    const mStart = startOfMonth(now);
    const soon = addDays(now, 14);

    const [interns, tasks, monthRecords, todayRecords, recentTasks, reviewQueue] = await Promise.all([
      Employee.find({ deletedAt: null })
        .select("name email department position status employeeType joiningDate internshipEndDate internshipStatus batch workMode")
        .lean(),
      Task.find({}).select("employeeId status reviewStatus dueDate submissions assignedBy").lean(),
      Attendance.find({ date: { $gte: mStart, $lte: todayEnd } }).select("employeeId date status hoursWorked").lean(),
      Attendance.find({ date: { $gte: todayStart, $lte: todayEnd } }).select("employeeId clockIn clockOut status").lean(),
      Task.find({ $or: [{ submittedAt: { $exists: true } }, { assignedBy: "admin" }] })
        .sort({ lastUpdated: -1 })
        .limit(10)
        .select("title employeeId reviewStatus status submittedAt reviewedAt createdAt lastUpdated assignedBy")
        .populate("employeeId", "name")
        .lean(),
      Task.find({ reviewStatus: "Submitted" })
        .sort({ submittedAt: 1 })
        .limit(6)
        .select("title employeeId submittedAt dueDate")
        .populate("employeeId", "name")
        .lean()
    ]);

    const isOngoing = (i) => !i.internshipStatus || i.internshipStatus === "Ongoing";
    const activeInterns = interns.filter((i) => i.status === "Active" && isOngoing(i));
    const completedInterns = interns.filter((i) => i.internshipStatus === "Completed");
    const upcoming = activeInterns
      .filter((i) => i.internshipEndDate && new Date(i.internshipEndDate) >= todayStart && new Date(i.internshipEndDate) <= soon)
      .sort((a, b) => new Date(a.internshipEndDate) - new Date(b.internshipEndDate))
      .map((i) => ({ _id: i._id, name: i.name, internshipEndDate: i.internshipEndDate, department: i.department }));

    // Group tasks & month attendance per intern
    const tasksBy = new Map();
    for (const t of tasks) {
      const k = String(t.employeeId);
      if (!tasksBy.has(k)) tasksBy.set(k, []);
      tasksBy.get(k).push(t);
    }
    const attBy = new Map();
    for (const r of monthRecords) {
      const k = String(r.employeeId);
      if (!attBy.has(k)) attBy.set(k, []);
      attBy.get(k).push(r);
    }

    const perIntern = activeInterns.map((i) => {
      const k = String(i._id);
      const ts = computeTaskStats(tasksBy.get(k) || [], now);
      const att = computeAttendanceStats(attBy.get(k) || [], {
        from: mStart, to: now, joiningDate: i.joiningDate, endDate: i.internshipEndDate
      });
      const score = performanceScore(ts.completionRate, att.percentage);
      const reasons = [];
      if (ts.overdue >= 2) reasons.push(`${ts.overdue} overdue tasks`);
      if (ts.rejected >= 2) reasons.push(`${ts.rejected} rejected submissions`);
      if (att.percentage !== null && att.workingDays >= 3 && att.percentage < 60) {
        reasons.push(`${att.percentage}% attendance this month`);
      }
      return {
        _id: i._id, name: i.name, department: i.department, position: i.position,
        tasks: { total: ts.total, completed: ts.completed, overdue: ts.overdue, inReview: ts.inReview },
        attendance: att.percentage, score, reasons
      };
    });

    const withTasks = perIntern.filter((p) => p.tasks.total > 0 || p.attendance !== null);
    const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
    const globalStats = computeTaskStats(tasks, now);
    const pendingSubmissions = tasks.filter(
      (t) => t.assignedBy === "admin" && !isTaskCompleted(t) && ["Not Submitted", "Rejected", undefined].includes(t.reviewStatus)
    ).length;

    const presentToday = new Set(todayRecords.map((r) => String(r.employeeId)));
    const activeIds = new Set(activeInterns.map((i) => String(i._id)));
    const presentActive = [...presentToday].filter((id) => activeIds.has(id)).length;
    const clockedInNow = todayRecords.filter((r) => r.clockIn && !r.clockOut).length;

    return {
      success: true,
      generatedAt: now,
      interns: {
        total: interns.length,
        active: activeInterns.length,
        inactive: interns.filter((i) => i.status !== "Active").length,
        completed: completedInterns.length,
        upcomingCompletions: upcoming,
        // Active internships by work mode (missing = WFO)
        byWorkMode: activeInterns.reduce(
          (acc, i) => { acc[i.workMode || "WFO"] = (acc[i.workMode || "WFO"] || 0) + 1; return acc; },
          { WFO: 0, WFH: 0, Hybrid: 0 }
        )
      },
      tasks: {
        total: globalStats.total,
        completed: globalStats.completed,
        pendingSubmissions,
        awaitingReview: globalStats.inReview,
        overdue: globalStats.overdue,
        approvalRate: globalStats.approvalRate
      },
      attendance: {
        presentToday: presentActive,
        clockedInNow,
        activeInterns: activeInterns.length,
        todayRate: activeInterns.length ? Math.round((presentActive / activeInterns.length) * 100) : null,
        monthAverage: avg(perIntern.map((p) => p.attendance).filter((v) => v !== null))
      },
      performance: {
        averageScore: avg(withTasks.map((p) => p.score)),
        top: [...withTasks].sort((a, b) => b.score - a.score).slice(0, 5)
      },
      needsAttention: perIntern.filter((p) => p.reasons.length).sort((a, b) => b.reasons.length - a.reasons.length).slice(0, 8),
      reviewQueue,
      recentActivity: recentTasks
    };
  }
};
