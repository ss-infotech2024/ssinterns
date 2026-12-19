// Formatting + task-state helpers shared by the intern pages.
// Task bucketing mirrors server/utils/internMetrics.js (taskBucket).
import { format, formatDistanceToNowStrict, isToday, isTomorrow, startOfDay, endOfDay } from "date-fns";
import { DEPARTMENTS } from "../../constants/departments";
import { workModeInfo } from "../../constants/workModes";

// Work mode label + Badge tone; a missing value counts as WFO
const WORK_MODE_TONE = { WFO: "blue", WFH: "green", Hybrid: "violet" };
export const workModeDisplay = (mode) => {
  const m = workModeInfo(mode);
  return { ...m, tone: WORK_MODE_TONE[m.id] || "slate" };
};

export const departmentName = (id) => DEPARTMENTS.find((d) => d.id === Number(id))?.name || "—";

export const fmtDate = (d, pattern = "d MMM yyyy") => (d ? format(new Date(d), pattern) : "—");
export const fmtTime = (d) => (d ? format(new Date(d), "h:mm a") : "—");
export const fmtRelative = (d) => (d ? formatDistanceToNowStrict(new Date(d), { addSuffix: true }) : "");

export const fmtDue = (d) => {
  if (!d) return "No due date";
  const date = new Date(d);
  if (isToday(date)) return "Due today";
  if (isTomorrow(date)) return "Due tomorrow";
  if (date < startOfDay(new Date())) return `Overdue · ${format(date, "d MMM")}`;
  return `Due ${format(date, "d MMM")}`;
};

export const isTaskCompleted = (t) => t.status === "Completed" || t.reviewStatus === "Approved";

export const taskBucket = (t, now = new Date()) => {
  if (isTaskCompleted(t)) return "completed";
  if (t.reviewStatus === "Submitted") return "in_review";
  if (t.dueDate && new Date(t.dueDate) < startOfDay(now)) return "overdue";
  if (t.dueDate && new Date(t.dueDate) <= endOfDay(now)) return "today";
  return "upcoming";
};

// What the intern should read on the badge
export const taskState = (t) => {
  if (t.reviewStatus === "Approved") return { label: "Approved", tone: "green" };
  if (t.status === "Completed") return { label: "Completed", tone: "green" };
  if (t.reviewStatus === "Submitted") return { label: "In review", tone: "violet" };
  if (t.reviewStatus === "Rejected") return { label: "Changes requested", tone: "red" };
  if (taskBucket(t) === "overdue") return { label: "Overdue", tone: "red" };
  if (t.status === "In Progress") return { label: "In progress", tone: "blue" };
  if (t.status === "On Hold") return { label: "On hold", tone: "amber" };
  return { label: "To do", tone: "slate" };
};

export const PRIORITY = {
  urgent: { label: "Urgent", tone: "red" },
  high: { label: "High", tone: "amber" },
  medium: { label: "Medium", tone: "blue" },
  low: { label: "Low", tone: "slate" },
};

export const canSubmit = (t) =>
  !isTaskCompleted(t) &&
  t.reviewStatus !== "Submitted" &&
  !(t.reviewStatus === "Rejected" && t.allowResubmission === false);

export const ATTENDANCE_TONE = { Present: "green", Late: "amber", "Half Day": "amber", Absent: "red" };
// "Late" is what the server records for 4–8 hour days; show it as such
export const ATTENDANCE_LABEL = { Present: "Present", Late: "Short day", "Half Day": "Half day", Absent: "Absent" };

export const readStoredIntern = () => {
  try {
    return JSON.parse(localStorage.getItem("employeeData") || "null");
  } catch {
    return null;
  }
};
