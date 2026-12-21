// src/controllers/employerController.js
// Admin: manage employer accounts. Employer: log in and manage own account.
import mongoose from "mongoose";
import Employer from "../models/employerModel.js";
import ActivityLog from "../models/activityLogModel.js";
import ImportBatch from "../models/importBatchModel.js";
import { generateToken } from "../utils/generateToken.js";
import { generatePassword } from "../utils/internPassword.js";
import { logActivity } from "../utils/activity.js";

const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD = 8;

// Only these fields are ever returned (never password)
const publicEmployer = (e) => ({
  _id: e._id,
  name: e.name,
  email: e.email,
  phone: e.phone || "",
  organization: e.organization || "",
  role: "employer",
  status: e.status,
  lastLoginAt: e.lastLoginAt,
  createdAt: e.createdAt,
  updatedAt: e.updatedAt,
});

const validateProfile = (body, { partial = false } = {}) => {
  const data = {};
  const errors = [];
  const has = (k) => body[k] !== undefined;
  if (!partial || has("name")) {
    const name = String(body.name || "").trim();
    if (name.length < 2 || name.length > 100) errors.push("Name must be 2–100 characters");
    else data.name = name;
  }
  if (!partial || has("email")) {
    const email = String(body.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) errors.push("A valid email is required");
    else data.email = email;
  }
  if (has("phone")) {
    const phone = String(body.phone || "").trim();
    if (phone && !/^[+\d][\d\s()-]{6,19}$/.test(phone)) errors.push("Phone number is invalid");
    else data.phone = phone;
  }
  if (has("organization")) {
    const org = String(body.organization || "").trim();
    if (org.length > 150) errors.push("Organization is too long");
    else data.organization = org;
  }
  return { data, errors };
};

/* ======================= EMPLOYER (self) ======================= */
export const employerLogin = async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  if (!email || !password) return res.status(400).json({ success: false, message: "Email and password are required" });

  const employer = await Employer.findOne({ email }).select("+password");
  if (!employer || !(await employer.comparePassword(password))) {
    return res.status(401).json({ success: false, message: "Invalid email or password" });
  }
  if (employer.status !== "Active") {
    return res.status(403).json({ success: false, message: "Your employer account is inactive. Contact the administrator." });
  }
  employer.lastLoginAt = new Date();
  await employer.save();

  const token = generateToken({ id: employer._id, role: "employer" });
  res.json({ success: true, token, role: "employer", employer: publicEmployer(employer) });
};

export const getMe = async (req, res) => {
  res.json({ success: true, employer: publicEmployer(req.employer) });
};

export const updateMe = async (req, res) => {
  // Employers may edit their own contact details, never role/status/email
  const { data, errors } = validateProfile(
    { name: req.body?.name, phone: req.body?.phone, organization: req.body?.organization },
    { partial: true }
  );
  if (errors.length) return res.status(400).json({ success: false, message: errors[0] });
  Object.assign(req.employer, data);
  await req.employer.save();
  res.json({ success: true, employer: publicEmployer(req.employer) });
};

export const changeMyPassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) return res.status(400).json({ success: false, message: "Both passwords are required" });
  if (String(newPassword).length < MIN_PASSWORD) {
    return res.status(400).json({ success: false, message: `New password must be at least ${MIN_PASSWORD} characters` });
  }
  const employer = await Employer.findById(req.employer._id).select("+password");
  if (!(await employer.comparePassword(String(currentPassword)))) {
    return res.status(401).json({ success: false, message: "Current password is incorrect" });
  }
  employer.password = String(newPassword);
  employer.passwordChangedAt = new Date();
  await employer.save();
  // Issue a fresh token so this session survives the password change
  const token = generateToken({ id: employer._id, role: "employer" });
  res.json({ success: true, message: "Password changed", token });
};

/* ======================= ADMIN ======================= */
export const listEmployers = async (req, res) => {
  const q = String(req.query.q || "").trim();
  const filter = {};
  if (req.query.status === "Active" || req.query.status === "Inactive") filter.status = req.query.status;
  if (q) {
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100);
    filter.$or = [{ name: { $regex: safe, $options: "i" } }, { email: { $regex: safe, $options: "i" } }, { organization: { $regex: safe, $options: "i" } }];
  }
  const employers = await Employer.find(filter).sort({ createdAt: -1 }).lean();

  // Interns added + imports per employer, for the admin table
  const ids = employers.map((e) => e._id);
  const [added, imports] = await Promise.all([
    ActivityLog.aggregate([
      { $match: { "actor.id": { $in: ids }, action: "intern.create" } },
      { $group: { _id: "$actor.id", count: { $sum: 1 } } },
    ]),
    ImportBatch.aggregate([
      { $match: { "importedBy.id": { $in: ids } } },
      { $group: { _id: "$importedBy.id", batches: { $sum: 1 }, imported: { $sum: "$imported" } } },
    ]),
  ]);
  const addedBy = Object.fromEntries(added.map((a) => [String(a._id), a.count]));
  const importBy = Object.fromEntries(imports.map((a) => [String(a._id), a]));

  res.json({
    success: true,
    employers: employers.map((e) => ({
      ...publicEmployer(e),
      stats: {
        internsAdded: addedBy[String(e._id)] || 0,
        importBatches: importBy[String(e._id)]?.batches || 0,
        internsImported: importBy[String(e._id)]?.imported || 0,
      },
    })),
  });
};

export const createEmployer = async (req, res) => {
  const { data, errors } = validateProfile(req.body || {});
  const password = req.body?.password ? String(req.body.password) : generatePassword(12);
  if (password.length < MIN_PASSWORD) errors.push(`Password must be at least ${MIN_PASSWORD} characters`);
  if (errors.length) return res.status(400).json({ success: false, message: errors[0], errors });

  if (await Employer.exists({ email: data.email })) {
    return res.status(409).json({ success: false, message: "An employer with this email already exists" });
  }
  try {
    const employer = await Employer.create({ ...data, password, createdBy: req.user._id });
    await logActivity(req.actor, {
      action: "employer.create", entity: "employer", entityId: employer._id, summary: `Created employer ${employer.email}`,
    });
    // Password is returned once so the admin can share it; it is stored hashed
    res.status(201).json({ success: true, employer: publicEmployer(employer), credentials: { email: employer.email, password } });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: "An employer with this email already exists" });
    throw err;
  }
};

export const updateEmployer = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid employer id" });
  const { data, errors } = validateProfile(req.body || {}, { partial: true });
  if (errors.length) return res.status(400).json({ success: false, message: errors[0] });

  const employer = await Employer.findById(req.params.id);
  if (!employer) return res.status(404).json({ success: false, message: "Employer not found" });
  if (data.email && data.email !== employer.email && (await Employer.exists({ email: data.email }))) {
    return res.status(409).json({ success: false, message: "Another employer already uses this email" });
  }
  const changed = Object.keys(data).filter((k) => String(employer[k] ?? "") !== String(data[k] ?? ""));
  Object.assign(employer, data);
  await employer.save();
  await logActivity(req.actor, {
    action: "employer.update", entity: "employer", entityId: employer._id,
    summary: `Updated employer ${employer.email}`, details: { fields: changed },
  });
  res.json({ success: true, employer: publicEmployer(employer) });
};

export const setEmployerStatus = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid employer id" });
  const { status } = req.body || {};
  if (!["Active", "Inactive"].includes(status)) return res.status(400).json({ success: false, message: "Status must be Active or Inactive" });
  const employer = await Employer.findByIdAndUpdate(req.params.id, { $set: { status } }, { new: true });
  if (!employer) return res.status(404).json({ success: false, message: "Employer not found" });
  await logActivity(req.actor, {
    action: "employer.status", entity: "employer", entityId: employer._id,
    summary: `${status === "Active" ? "Activated" : "Deactivated"} employer ${employer.email}`,
  });
  res.json({ success: true, employer: publicEmployer(employer) });
};

export const resetEmployerPassword = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid employer id" });
  const password = req.body?.password ? String(req.body.password) : generatePassword(12);
  if (password.length < MIN_PASSWORD) {
    return res.status(400).json({ success: false, message: `Password must be at least ${MIN_PASSWORD} characters` });
  }
  const employer = await Employer.findById(req.params.id).select("+password");
  if (!employer) return res.status(404).json({ success: false, message: "Employer not found" });
  employer.password = password;
  employer.passwordChangedAt = new Date(); // signs the employer out everywhere
  await employer.save();
  await logActivity(req.actor, {
    action: "employer.password_reset", entity: "employer", entityId: employer._id, summary: `Reset password for ${employer.email}`,
  });
  res.json({ success: true, message: "Password reset", credentials: { email: employer.email, password } });
};

export const deleteEmployer = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid employer id" });
  // Interns they added stay in the common database; logs keep the employer's name
  const employer = await Employer.findByIdAndDelete(req.params.id);
  if (!employer) return res.status(404).json({ success: false, message: "Employer not found" });
  await logActivity(req.actor, {
    action: "employer.delete", entity: "employer", entityId: employer._id, summary: `Deleted employer ${employer.email}`,
  });
  res.json({ success: true, message: "Employer deleted" });
};

export const getEmployerActivity = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid employer id" });
  const employer = await Employer.findById(req.params.id).lean();
  if (!employer) return res.status(404).json({ success: false, message: "Employer not found" });
  const [activity, imports] = await Promise.all([
    ActivityLog.find({ "actor.id": employer._id }).sort({ createdAt: -1 }).limit(100).lean(),
    ImportBatch.find({ "importedBy.id": employer._id }).sort({ createdAt: -1 }).limit(50).select("-failedRows -internIds").lean(),
  ]);
  res.json({ success: true, employer: publicEmployer(employer), activity, imports });
};
