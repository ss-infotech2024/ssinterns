// src/utils/internMetrics.js
// Single source of truth for intern task / attendance / progress maths, so the
// intern dashboard and the admin dashboard always agree.
import { startOfDay, endOfDay, startOfMonth, endOfMonth, addDays } from "date-fns";

const DAY_MS = 24 * 60 * 60 * 1000;

// Attendance weights per status. "Late" is what clock-out records for 4–8h days.
export const ATTENDANCE_WEIGHT = { Present: 1, Late: 1, "Half Day": 0.5, Absent: 0 };

// Working days are Mon–Fri (matches the 22-days-a-month figure used before).
export const countWorkingDays = (from, to) => {
  let start = startOfDay(from);
  const end = startOfDay(to);
  let count = 0;
  while (start <= end) {
    const d = start.getDay();
    if (d !== 0 && d !== 6) count++;
    start = addDays(start, 1);
  }
  return count;
};

export const isTaskCompleted = (t) =>
  t.status === "Completed" || t.reviewStatus === "Approved";

// Buckets a task for the intern UI. Order matters: completed wins, then review.
export const taskBucket = (t, now = new Date()) => {
  if (isTaskCompleted(t)) return "completed";
  if (t.reviewStatus === "Submitted") return "in_review";
  if (t.dueDate && new Date(t.dueDate) < startOfDay(now)) return "overdue";
  if (t.dueDate && new Date(t.dueDate) <= endOfDay(now)) return "today";
  return "upcoming";
};

export const computeTaskStats = (tasks, now = new Date()) => {
  const stats = {
    total: tasks.length,
    completed: 0,
    pending: 0,
    inReview: 0,
    overdue: 0,
    dueToday: 0,
    rejected: 0,
    approvedSubmissions: 0,
    rejectedSubmissions: 0,
    approvalRate: null,
    completionRate: 0
  };

  for (const t of tasks) {
    const bucket = taskBucket(t, now);
    if (bucket === "completed") stats.completed++;
    else if (bucket === "in_review") stats.inReview++;
    else {
      stats.pending++;
      if (bucket === "overdue") stats.overdue++;
      if (bucket === "today") stats.dueToday++;
    }
    if (t.reviewStatus === "Rejected") stats.rejected++;
    // Only reviewed (admin-assigned) work counts; personal tasks auto-approve
    if (t.assignedBy !== "admin") continue;
    for (const s of t.submissions || []) {
      if (s.reviewStatus === "Approved") stats.approvedSubmissions++;
      if (s.reviewStatus === "Rejected") stats.rejectedSubmissions++;
    }
  }

  const reviewed = stats.approvedSubmissions + stats.rejectedSubmissions;
  stats.approvalRate = reviewed > 0 ? Math.round((stats.approvedSubmissions / reviewed) * 100) : null;
  stats.completionRate = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;
  return stats;
};

// records: attendance docs for ONE intern. Range is clipped to the internship.
export const computeAttendanceStats = (records, { from, to, joiningDate, endDate }) => {
  let rangeStart = startOfDay(from);
  let rangeEnd = startOfDay(to);
  if (joiningDate && startOfDay(new Date(joiningDate)) > rangeStart) rangeStart = startOfDay(new Date(joiningDate));
  if (endDate && startOfDay(new Date(endDate)) < rangeEnd) rangeEnd = startOfDay(new Date(endDate));

  const workingDays = rangeStart <= rangeEnd ? countWorkingDays(rangeStart, rangeEnd) : 0;

  // One record per day is the norm, but be defensive and keep the best one
  const byDay = new Map();
  for (const r of records) {
    const key = startOfDay(new Date(r.date)).getTime();
    const w = ATTENDANCE_WEIGHT[r.status] ?? 0;
    if (!byDay.has(key) || byDay.get(key).w < w) byDay.set(key, { w, r });
  }

  let attended = 0;
  const counts = { Present: 0, Late: 0, "Half Day": 0, Absent: 0 };
  let hours = 0;
  for (const { w, r } of byDay.values()) {
    attended += w;
    counts[r.status] = (counts[r.status] || 0) + 1;
    hours += r.hoursWorked || 0;
  }

  return {
    workingDays,
    daysAttended: attended,
    counts,
    totalHours: Math.round(hours * 10) / 10,
    percentage: workingDays > 0 ? Math.min(100, Math.round((attended / workingDays) * 100)) : null
  };
};

export const monthRange = (monthStr) => {
  // monthStr "YYYY-MM"; falls back to the current month
  let base = new Date();
  if (/^\d{4}-\d{2}$/.test(monthStr || "")) {
    const [y, m] = monthStr.split("-").map(Number);
    base = new Date(y, m - 1, 1);
  }
  return { start: startOfMonth(base), end: endOfMonth(base) };
};

export const computeInternshipProgress = (employee, now = new Date()) => {
  const start = employee.joiningDate ? startOfDay(new Date(employee.joiningDate)) : null;
  const end = employee.internshipEndDate ? startOfDay(new Date(employee.internshipEndDate)) : null;
  const today = startOfDay(now);

  const result = {
    startDate: start,
    endDate: end,
    status: employee.internshipStatus || "Ongoing",
    totalDays: null,
    daysElapsed: start ? Math.max(0, Math.floor((today - start) / DAY_MS)) : null,
    daysRemaining: null,
    percentage: null
  };

  if (start && end && end >= start) {
    result.totalDays = Math.round((end - start) / DAY_MS) || 1;
    result.daysRemaining = Math.max(0, Math.ceil((end - today) / DAY_MS));
    result.percentage = Math.min(100, Math.max(0, Math.round((result.daysElapsed / result.totalDays) * 100)));
  }
  if (result.status === "Completed") result.percentage = 100;
  return result;
};

// Same weighting the existing performance endpoint uses (60% tasks, 40% attendance)
export const performanceScore = (taskCompletionRate, attendancePct) =>
  Math.min(100, Math.max(0, Math.round(taskCompletionRate * 0.6 + (attendancePct ?? 0) * 0.4)));

export const performanceLevel = (score) => {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Very Good";
  if (score >= 70) return "Good";
  if (score >= 60) return "Satisfactory";
  return "Needs Improvement";
};
