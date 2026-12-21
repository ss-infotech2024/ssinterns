// src/utils/internData.js
// Shared validation, normalisation and duplicate detection for interns.
// Used by single create/update, bulk import and registration approval so every
// path applies the same rules.
import Employee, { WORK_MODES } from "../models/employeeModel.js";

// Keep in sync with client/src/constants/departments.js
export const DEPARTMENTS = [
  { id: 1, name: "Sales" },
  { id: 2, name: "Marketing" },
  { id: 3, name: "Development" },
  { id: 4, name: "HR" },
  { id: 5, name: "Finance" },
  { id: 6, name: "Operations" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOGIN_RE = /^[a-zA-Z0-9._-]{3,50}$/;

// Fields staff may set through the common intern APIs
export const INTERN_FIELDS = [
  "name", "email", "phone", "department", "position", "joiningDate", "internshipEndDate",
  "internshipStatus", "batch", "workMode", "college", "degree", "graduationYear", "program", "address",
];

// Last 10 digits, so "+91 98765-43210" and "9876543210" match
export const phoneKey = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

const str = (v) => (v === undefined || v === null ? "" : String(v).trim());

const parseDepartment = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (Number.isInteger(n) && DEPARTMENTS.some((d) => d.id === n)) return n;
  const byName = DEPARTMENTS.find((d) => d.name.toLowerCase() === str(v).toLowerCase());
  return byName ? byName.id : undefined; // undefined = invalid
};

const parseWorkMode = (v) => {
  const s = str(v).toLowerCase();
  if (!s) return null;
  const labels = { "work from office": "WFO", "work from home": "WFH", "office": "WFO", "remote": "WFH" };
  return WORK_MODES.find((m) => m.toLowerCase() === s) || labels[s] || undefined;
};

// Accepts ISO strings, Date objects and Excel serial day numbers
const parseDate = (v) => {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "number" || /^\d{5}$/.test(str(v))) {
    const n = Number(v);
    if (n > 20000 && n < 80000) return new Date(Date.UTC(1899, 11, 30) + n * 86400000);
  }
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
};

/**
 * Validate + normalise intern input.
 * partial=true (updates) only checks fields that are present.
 * Returns { data, errors } — data only contains recognised fields.
 */
export const normalizeIntern = (raw = {}, { partial = false } = {}) => {
  const data = {};
  const errors = [];
  const has = (k) => raw[k] !== undefined;
  const need = (k) => !partial || has(k);

  if (need("name")) {
    const name = str(raw.name);
    if (name.length < 2) errors.push("Full name is required");
    else if (name.length > 100) errors.push("Full name is too long");
    else data.name = name;
  }
  if (need("email")) {
    const email = str(raw.email).toLowerCase();
    if (!email) errors.push("Email is required");
    else if (!EMAIL_RE.test(email) || email.length > 150) errors.push("Email is invalid");
    else data.email = email;
  }
  if (need("phone")) {
    const phone = str(raw.phone);
    const digits = phone.replace(/\D/g, "");
    if (!phone) errors.push("Mobile number is required");
    else if (digits.length < 10 || digits.length > 15 || !/^[+\d\s()-]+$/.test(phone)) errors.push("Mobile number is invalid");
    else data.phone = phone;
  }
  if (need("department")) {
    const dept = parseDepartment(raw.department);
    if (dept === null) errors.push("Department is required");
    else if (dept === undefined) errors.push(`Department must be one of ${DEPARTMENTS.map((d) => d.name).join(", ")}`);
    else data.department = dept;
  }
  if (has("position") || !partial) data.position = str(raw.position).slice(0, 100) || "Intern";

  if (has("joiningDate") || !partial) {
    const d = parseDate(raw.joiningDate);
    if (d === undefined) errors.push("Joining date is invalid");
    else data.joiningDate = d || new Date();
  }
  if (has("internshipEndDate")) {
    const d = parseDate(raw.internshipEndDate);
    if (d === undefined) errors.push("Internship end date is invalid");
    else data.internshipEndDate = d; // null clears it
  }
  if (data.joiningDate && data.internshipEndDate && data.internshipEndDate < data.joiningDate) {
    errors.push("Internship end date is before the joining date");
  }
  if (has("internshipStatus") && str(raw.internshipStatus)) {
    if (!["Ongoing", "Completed", "Discontinued"].includes(raw.internshipStatus)) errors.push("Invalid internship status");
    else data.internshipStatus = raw.internshipStatus;
  }
  if (has("workMode") || !partial) {
    const wm = parseWorkMode(raw.workMode);
    if (wm === undefined) errors.push("Work mode must be WFO, WFH or Hybrid");
    else if (wm) data.workMode = wm;
    else if (!partial) data.workMode = "WFO";
  }
  if (has("graduationYear") && str(raw.graduationYear)) {
    const y = Number(raw.graduationYear);
    if (!Number.isInteger(y) || y < 1990 || y > 2100) errors.push("Graduation year is invalid");
    else data.graduationYear = y;
  }
  for (const [k, max] of [["batch", 100], ["college", 150], ["degree", 100], ["program", 100], ["address", 500]]) {
    if (has(k)) {
      const v = str(raw[k]);
      if (v.length > max) errors.push(`${k[0].toUpperCase() + k.slice(1)} is too long`);
      else data[k] = v;
    }
  }
  if (has("loginId") && str(raw.loginId)) {
    if (!LOGIN_RE.test(str(raw.loginId))) errors.push("Login ID must be 3–50 letters, numbers, dots, dashes or underscores");
    else data.loginId = str(raw.loginId);
  }
  if (has("password") && str(raw.password)) {
    if (String(raw.password).length < 6) errors.push("Password must be at least 6 characters");
    else data.password = String(raw.password);
  }
  return { data, errors };
};

/**
 * Index of every existing account (including soft-deleted ones, whose email
 * and login are still taken) for duplicate checks.
 */
export const loadDuplicateIndex = async (excludeId = null) => {
  const all = await Employee.find(excludeId ? { _id: { $ne: excludeId } } : {})
    .select("email phone loginId name deletedAt")
    .lean();
  const byEmail = new Map();
  const byPhone = new Map();
  const loginIds = new Set();
  for (const e of all) {
    if (e.email) byEmail.set(String(e.email).toLowerCase(), e);
    const pk = phoneKey(e.phone);
    if (pk.length >= 10 && !byPhone.has(pk)) byPhone.set(pk, e);
    if (e.loginId) loginIds.add(String(e.loginId).toLowerCase());
  }
  return { byEmail, byPhone, loginIds };
};

export const duplicateErrors = (data, index) => {
  const errors = [];
  const hit = (e, what) =>
    errors.push(`${what} already belongs to ${e.deletedAt ? "a deleted intern" : "an existing intern"} (${e.name || e.email})`);
  if (data.email && index.byEmail.has(data.email)) hit(index.byEmail.get(data.email), "Email");
  const pk = phoneKey(data.phone);
  if (pk.length >= 10 && index.byPhone.has(pk)) hit(index.byPhone.get(pk), "Mobile number");
  if (data.loginId && index.loginIds.has(data.loginId.toLowerCase())) errors.push("Login ID is already taken");
  return errors;
};

// email local part -> unique login id (john.doe, john.doe2, …)
export const makeLoginId = (email, taken) => {
  const base = (String(email).split("@")[0] || "intern").replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 40) || "intern";
  let id = base.length >= 3 ? base : `${base}intern`;
  let n = 1;
  while (taken.has(id.toLowerCase())) id = `${base}${++n}`;
  taken.add(id.toLowerCase());
  return id;
};

// What staff (admins and employers) may see about an intern: no password or salary data
export const STAFF_HIDDEN_FIELDS = "-password -salary -pendingSalary -paidSalary";

// Serialises account creation for the same email / mobile number within this
// instance, so "check for duplicates, then insert" can't race. Locks are taken
// in a fixed order (email, then phone) so they can't deadlock. Across several
// instances the unique indexes (scripts/ensure-indexes.js) are the backstop.
import { withKeyLock } from "./keyLock.js";
export const withIdentityLock = ({ email, phone }, fn) => {
  const e = String(email || "").trim().toLowerCase();
  const p = phoneKey(phone);
  const byPhone = p.length >= 10 ? () => withKeyLock(`intern-phone:${p}`, fn) : fn;
  return e ? withKeyLock(`intern-email:${e}`, byPhone) : byPhone();
};
