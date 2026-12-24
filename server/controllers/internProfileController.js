// src/controllers/internProfileController.js
// One-time self-service update of an intern's internship details.
// The permission lives in MongoDB (Employee.oneTimeUpdateUsedAt) and is
// consumed by the same conditional, atomic update that saves the changes,
// so it can't be used twice even by simultaneous requests, and it is never
// consumed when validation fails.
import Employee from "../models/employeeModel.js";
import ActivityLog from "../models/activityLogModel.js";
import { normalizeTechnology, TECHNOLOGIES } from "../utils/internData.js";
import { parseDateWithFormat } from "../utils/dateParse.js";
import { withTransaction } from "../utils/transaction.js";

export const ALREADY_USED_MESSAGE =
  "You have already used your one-time profile update. Contact the administrator for any further changes.";

// Request field -> Employee field
const FIELD_MAP = {
  startDate: "joiningDate", endDate: "internshipEndDate", course: "degree", domain: "program", college: "college", branch: "branch",
};
const LABELS = {
  joiningDate: "Internship start date", internshipEndDate: "Internship end date", degree: "Course", program: "Domain",
  college: "College name", branch: "Branch",
};
export const BRANCH_SUGGESTIONS = [
  "Computer Science", "Information Technology", "Electronics & Telecommunication", "Electronics", "Electrical",
  "Mechanical", "Civil", "Artificial Intelligence & Data Science", "Computer Applications", "Commerce", "Management",
];
const MAX_DURATION_MONTHS = 24;

const DAY_MS = 86400000;
const dayKey = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
// Same rule as the intern profile page: months = round(days / 30)
export const durationMonths = (start, end) => {
  if (!start || !end) return null;
  const days = Math.round((new Date(end) - new Date(start)) / DAY_MS);
  return days > 0 ? Math.max(1, Math.round(days / 30)) : null;
};
const addMonthsUTC = (d, n) => {
  const x = new Date(d);
  const day = x.getUTCDate();
  const r = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
};
const str = (v) => (v === undefined || v === null ? "" : String(v).trim().replace(/\s+/g, " "));

const view = (e) => ({
  startDate: e.joiningDate || null,
  endDate: e.internshipEndDate || null,
  durationMonths: durationMonths(e.joiningDate, e.internshipEndDate),
  course: e.degree || "",
  domain: e.program || "",
  college: e.college || "",
  branch: e.branch || "",
});

export const getInternshipDetails = async (req, res) => {
  const e = await Employee.findOne({ _id: req.employee._id, deletedAt: null })
    .select("employeeType joiningDate internshipEndDate degree program college branch oneTimeUpdateUsedAt").lean();
  if (!e) return res.status(404).json({ success: false, message: "Account not found" });
  const isIntern = e.employeeType === "Intern";
  res.json({
    success: true,
    details: view(e),
    canEdit: isIntern && !e.oneTimeUpdateUsedAt,
    usedAt: e.oneTimeUpdateUsedAt || null,
    message: e.oneTimeUpdateUsedAt ? ALREADY_USED_MESSAGE : isIntern ? "" : "Only interns can update internship details here.",
    options: { technologies: TECHNOLOGIES, branches: BRANCH_SUGGESTIONS, maxDurationMonths: MAX_DURATION_MONTHS },
  });
};

/**
 * Body (all optional, only changed values matter):
 *   startDate, endDate        "YYYY-MM-DD"
 *   durationMonths            sets the end date from the start date when endDate isn't given
 *   course, domain, college, branch
 */
export const updateInternshipDetails = async (req, res) => {
  const body = req.body || {};
  const e = await Employee.findOne({ _id: req.employee._id, deletedAt: null }).lean();
  if (!e) return res.status(404).json({ success: false, message: "Account not found" });
  if (e.employeeType !== "Intern") return res.status(403).json({ success: false, message: "Only interns can update internship details here." });
  if (e.oneTimeUpdateUsedAt) return res.status(409).json({ success: false, alreadyUsed: true, message: ALREADY_USED_MESSAGE });

  const errors = [];
  const has = (k) => body[k] !== undefined;

  // ---- Dates and duration ----
  let start = e.joiningDate ? new Date(e.joiningDate) : null;
  let end = e.internshipEndDate ? new Date(e.internshipEndDate) : null;
  if (has("startDate")) {
    const r = parseDateWithFormat(body.startDate, "YYYY-MM-DD");
    if (r.date) start = r.date;
    else errors.push(r.empty ? "Internship start date is required" : "Internship start date is not a valid date");
  }
  if (has("endDate")) {
    const r = parseDateWithFormat(body.endDate, "YYYY-MM-DD");
    if (r.date) end = r.date;
    else if (r.empty) errors.push("Internship end date is required");
    else errors.push("Internship end date is not a valid date");
  }
  let months = null;
  if (has("durationMonths") && str(body.durationMonths) !== "") {
    months = Number(body.durationMonths);
    if (!Number.isInteger(months) || months < 1 || months > MAX_DURATION_MONTHS) {
      errors.push(`Internship duration must be between 1 and ${MAX_DURATION_MONTHS} months`);
      months = null;
    }
  }
  if (!errors.length && start) {
    // A duration on its own sets the end date; with an end date the two must agree
    if (months && !has("endDate")) end = addMonthsUTC(start, months);
    if (end && end <= start) errors.push("Internship end date must be after the start date");
    else if (months && end && durationMonths(start, end) !== months) {
      errors.push(`The duration (${months} months) doesn't match the start and end dates (${durationMonths(start, end)} months)`);
    } else if (end && durationMonths(start, end) > MAX_DURATION_MONTHS) {
      errors.push(`An internship can last at most ${MAX_DURATION_MONTHS} months`);
    }
  }

  // ---- Text fields ----
  const next = { joiningDate: start, internshipEndDate: end };
  if (has("course")) {
    const v = str(body.course);
    if (!v) errors.push("Course is required");
    else if (v.length > 100) errors.push("Course is too long");
    else next.degree = v;
  }
  if (has("domain")) {
    const t = normalizeTechnology(body.domain);
    if (t.error) errors.push(t.error.replace("Development / Technology", "Domain"));
    else next.program = t.value;
  }
  if (has("college")) {
    const v = str(body.college);
    if (!v) errors.push("College name is required");
    else if (v.length > 150) errors.push("College name is too long");
    else next.college = v;
  }
  if (has("branch")) {
    const v = str(body.branch);
    if (!v) errors.push("Branch is required");
    else if (v.length > 100) errors.push("Branch is too long");
    else next.branch = v;
  }
  // Failed validation: nothing saved, permission not used
  if (errors.length) return res.status(400).json({ success: false, message: errors[0], errors });

  // Only fields that actually change
  const changes = {};
  for (const field of Object.values(FIELD_MAP)) {
    if (!(field in next)) continue;
    const before = e[field], after = next[field];
    const same = field === "joiningDate" || field === "internshipEndDate"
      ? dayKey(before) === dayKey(after)
      : String(before ?? "") === String(after ?? "");
    if (!same) changes[field] = { from: before ?? null, to: after };
  }
  if (!Object.keys(changes).length) {
    return res.status(400).json({ success: false, message: "Nothing has changed. Your one-time update has not been used." });
  }

  const now = new Date();
  const set = { oneTimeUpdateUsedAt: now, updatedBy: { id: e._id, role: "intern", name: e.name } };
  for (const [k, c] of Object.entries(changes)) set[k] = c.to;

  try {
    const updated = await withTransaction(async (session) => {
      const opts = { new: true, runValidators: true, ...(session ? { session } : {}) };
      // The condition is the permission: only one request can match it
      const doc = await Employee.findOneAndUpdate({ _id: e._id, deletedAt: null, oneTimeUpdateUsedAt: null }, { $set: set }, opts)
        .select("-password -salary -pendingSalary -paidSalary");
      if (!doc) return null;
      const log = ActivityLog.create([{
        actor: { id: e._id, role: "intern", name: e.name, email: e.email },
        action: "intern.self_update", entity: "intern", entityId: e._id,
        summary: `${e.name} used the one-time update: ${Object.keys(changes).map((k) => LABELS[k]).join(", ")}`,
        details: { oneTime: true, changes },
      }], session ? { session } : undefined);
      // In a transaction the log and the update commit together; without one
      // (standalone MongoDB) the update stands even if logging fails
      if (session) await log;
      else await log.catch((err) => console.error("One-time update audit log failed:", err.message));
      return doc;
    });
    if (!updated) return res.status(409).json({ success: false, alreadyUsed: true, message: ALREADY_USED_MESSAGE });

    res.json({
      success: true,
      message: "Your internship details were updated. This was your one-time update.",
      details: view(updated),
      canEdit: false,
      usedAt: updated.oneTimeUpdateUsedAt,
      changed: Object.keys(changes).map((k) => LABELS[k]),
    });
  } catch (err) {
    if (err.name === "ValidationError") return res.status(400).json({ success: false, message: Object.values(err.errors)[0]?.message || "Invalid data" });
    throw err;
  }
};
