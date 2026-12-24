// src/utils/internData.js
// Shared validation, normalisation and duplicate detection for interns.
// Used by single create/update, bulk import and registration approval so every
// path applies the same rules.
import Employee, { WORK_MODES } from "../models/employeeModel.js";
import { parseDateWithFormat, dateError } from "./dateParse.js";

// Keep in sync with client/src/constants/departments.js
export const DEPARTMENTS = [
  { id: 1, name: "Sales" },
  { id: 2, name: "Marketing" },
  { id: 3, name: "Development" },
  { id: 4, name: "HR" },
  { id: 5, name: "Finance" },
  { id: 6, name: "Operations" },
];

const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
// Letters (any language), spaces and . ' - ; at least two letters overall
const NAME_RE = /^[\p{L}][\p{L}\p{M}\s.'-]*$/u;
const letterCount = (s) => (String(s).match(/\p{L}/gu) || []).length;

// "Development / Technology" options. Keep in sync with
// client/src/constants/technologies.js. "Other" lets staff type their own.
export const TECHNOLOGIES = [
  "MERN Stack", "MEAN Stack", "Full Stack Java", "Python / Django", "PHP / Laravel", "React.js", "Node.js",
  "Angular", ".NET", "Android", "Flutter", "UI/UX Design", "Data Science / AI-ML", "Software Testing",
  "Digital Marketing", "Cloud / DevOps",
];

/**
 * Development / Technology: a listed option (any capitalisation, saved with the
 * canonical spelling) or a specific custom technology from "Other".
 * Returns { value } or { error }.
 */
export const normalizeTechnology = (raw) => {
  const v = String(raw ?? "").trim().replace(/\s+/g, " ");
  if (!v) return { error: "Development / Technology is required" };
  const listed = TECHNOLOGIES.find((t) => t.toLowerCase() === v.toLowerCase());
  if (listed) return { value: listed };
  if (/^other$/i.test(v)) return { error: "Development / Technology: type the technology when choosing Other" };
  if (v.length > 60) return { error: "Development / Technology is too long (max 60 characters)" };
  if (letterCount(v) < 2 || !/^[\p{L}\p{N}][\p{L}\p{N}\s.+#/&()\-]*$/u.test(v)) {
    return { error: `Development / Technology "${v}" is not a valid technology name` };
  }
  return { value: v };
};

/**
 * Mobile numbers. Indian mobiles: 10 digits starting 6-9, optionally written
 * with +91 / 91 / 0 in front. Other countries: must start with + and the
 * country code, 8-15 digits in total. Returns { value } or { error }.
 */
export const normalizeMobile = (raw) => {
  const phone = String(raw ?? "").trim();
  if (!phone) return { error: "Mobile number is required" };
  if (!/^\+?[\d\s()-]+$/.test(phone)) return { error: `Mobile number "${phone}" contains invalid characters` };
  const digits = phone.replace(/\D/g, "");
  let national = null;
  if (phone.startsWith("+")) {
    if (digits.startsWith("91")) national = digits.slice(2);
    else if (digits.length >= 8 && digits.length <= 15) return { value: phone.replace(/\s+/g, " ") };
    else return { error: `Mobile number "${phone}" is not a valid international number` };
  } else if (digits.length === 10) national = digits;
  else if (digits.length === 11 && digits.startsWith("0")) national = digits.slice(1);
  else if (digits.length === 12 && digits.startsWith("91")) national = digits.slice(2);
  else return { error: `Mobile number "${phone}" must be a 10-digit mobile number (or start with + for other countries)` };
  if (!/^[6-9]\d{9}$/.test(national)) return { error: `Mobile number "${phone}" is not a valid Indian mobile number` };
  return { value: phone.replace(/\s+/g, " ") };
};

// Fields staff may set through the common intern APIs
export const INTERN_FIELDS = [
  "name", "email", "phone", "department", "position", "joiningDate", "internshipEndDate",
  "internshipStatus", "batch", "workMode", "college", "degree", "graduationYear", "program", "branch",
];

// Last 10 digits, so "+91 98765-43210" and "9876543210" match
export const phoneKey = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

const str = (v) => (v === undefined || v === null ? "" : String(v).trim());

const parseDepartment = (v) => {
  if (v === undefined || v === null || str(v) === "") return null;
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


/**
 * Validate + normalise intern input.
 * partial=true (updates) only checks fields that are present.
 * Returns { data, errors } — data only contains recognised fields.
 */
export const DEFAULT_DEPARTMENT = 3; // Development

// Details an intern is asked to fill in themselves after logging in
export const PROFILE_FIELDS = [
  ["phone", "Mobile number"], ["program", "Development / Technology"], ["college", "College"],
  ["degree", "Degree / course"], ["graduationYear", "Graduation year"],
];
export const profileMissing = (e) =>
  PROFILE_FIELDS.filter(([k]) => e?.[k] === undefined || e?.[k] === null || String(e[k]).trim() === "").map(([k, label]) => ({ field: k, label }));

/**
 * Options:
 *   partial        updates: only validate fields that are present
 *   dateFormat     source format for text dates (bulk import); see utils/dateParse.js
 *   requireProgram Development / Technology is mandatory (public registration form);
 *                  staff may leave it blank and the intern completes it later
 */
export const normalizeIntern = (raw = {}, { partial = false, dateFormat = null, requireProgram = false } = {}) => {
  const data = {};
  const errors = [];
  const has = (k) => raw[k] !== undefined;
  const need = (k) => !partial || has(k);

  if (need("name")) {
    const name = str(raw.name).replace(/\s+/g, " ");
    if (!name) errors.push("Full name is required");
    else if (name.length > 100) errors.push("Full name is too long");
    else if (!NAME_RE.test(name) || letterCount(name) < 2) errors.push(`Full name "${name}" must have at least 2 letters (letters, spaces, . ' - only)`);
    else data.name = name;
  }
  if (need("email")) {
    const email = str(raw.email).toLowerCase();
    if (!email) errors.push("Email is required");
    else if (!EMAIL_RE.test(email) || email.length > 150 || email.includes("..")) errors.push(`Email "${email}" is not a valid email address`);
    else data.email = email;
  }
  if (need("phone")) {
    const m = normalizeMobile(raw.phone);
    if (m.error) errors.push(m.error);
    else data.phone = m.value;
  }
  if (need("department")) {
    const dept = parseDepartment(raw.department);
    // Optional: new interns without one get Development (other modules such as
    // leave requests expect every intern to have a department); edits keep the old value
    if (dept === null) { if (!partial) data.department = DEFAULT_DEPARTMENT; }
    else if (dept === undefined) errors.push(`Department must be one of ${DEPARTMENTS.map((d) => d.name).join(", ")}`);
    else data.department = dept;
  }
  if (has("position") || !partial) data.position = str(raw.position).slice(0, 100) || "Intern";

  // With a dateFormat (imports) text dates are parsed strictly in that format;
  // without one, only unambiguous values (ISO, Excel serial, Date) are accepted.
  const readDate = (key, label) => {
    const r = parseDateWithFormat(raw[key], dateFormat);
    if (r.empty) return { empty: true };
    if (r.date) return { date: r.date };
    return { error: dateError(label, str(raw[key]), dateFormat, r.error) };
  };
  if (has("joiningDate") || !partial) {
    const r = readDate("joiningDate", "Joining date");
    if (r.error) errors.push(r.error);
    else data.joiningDate = r.date || new Date();
  }
  if (has("internshipEndDate")) {
    const r = readDate("internshipEndDate", "Internship end date");
    if (r.error) errors.push(r.error);
    else data.internshipEndDate = r.date || null; // empty clears it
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
  if (has("program") || requireProgram) {
    const t = normalizeTechnology(raw.program);
    if (t.error && (requireProgram || str(raw.program))) errors.push(t.error);
    else if (t.value) data.program = t.value;
    else data.program = "";
  }
  // College is optional; address is no longer collected (old values stay stored)
  for (const [k, max] of [["batch", 100], ["college", 150], ["degree", 100], ["branch", 100]]) {
    if (has(k)) {
      const v = str(raw[k]);
      if (v.length > max) errors.push(`${k[0].toUpperCase() + k.slice(1)} is too long`);
      else data[k] = v;
    }
  }
  // Login ID is always the email address; a supplied loginId is ignored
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
  // The email doubles as the login ID, so it must not be another account's login ID either
  if (data.email && !index.byEmail.has(data.email) && index.loginIds.has(data.email)) errors.push("Email is already used as another account's login ID");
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
