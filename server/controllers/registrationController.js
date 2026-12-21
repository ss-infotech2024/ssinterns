// src/controllers/registrationController.js
// Public intern registration forms (QR codes) and the review/approval flow.
import crypto from "crypto";
import mongoose from "mongoose";
import RegistrationForm from "../models/registrationFormModel.js";
import Registration from "../models/registrationModel.js";
import Employee from "../models/employeeModel.js";
import { normalizeIntern, loadDuplicateIndex, duplicateErrors, makeLoginId, phoneKey, DEPARTMENTS } from "../utils/internData.js";
import { encryptPassword, generatePassword } from "../utils/internPassword.js";
import { logActivity } from "../utils/activity.js";
import { withTransaction } from "../utils/transaction.js";

const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const newFormId = () => crypto.randomBytes(9).toString("base64url"); // 12 url-safe chars

const publicForm = (f) => ({
  formId: f.formId,
  title: f.title,
  description: f.description || "",
  programs: f.programs || [],
  enabled: f.enabled,
});

const validateFormInput = (body, { partial = false } = {}) => {
  const data = {};
  const errors = [];
  const has = (k) => body[k] !== undefined;
  if (!partial || has("title")) {
    const t = String(body.title || "").trim();
    if (t.length < 3 || t.length > 150) errors.push("Title must be 3–150 characters");
    else data.title = t;
  }
  if (has("description")) data.description = String(body.description || "").trim().slice(0, 2000);
  if (has("programs")) {
    const list = Array.isArray(body.programs) ? body.programs : String(body.programs || "").split(",");
    data.programs = [...new Set(list.map((p) => String(p).trim()).filter(Boolean))].slice(0, 30).map((p) => p.slice(0, 100));
  }
  if (has("defaultDepartment")) {
    const d = Number(body.defaultDepartment);
    if (!DEPARTMENTS.some((x) => x.id === d)) errors.push("Invalid department");
    else data.defaultDepartment = d;
  }
  if (has("enabled")) data.enabled = Boolean(body.enabled);
  return { data, errors };
};

/* ============================ ADMIN: forms ============================ */
export const listForms = async (req, res) => {
  const forms = await RegistrationForm.find({}).sort({ createdAt: -1 }).lean();
  const counts = await Registration.aggregate([{ $group: { _id: { form: "$form", status: "$status" }, n: { $sum: 1 } } }]);
  const byForm = {};
  for (const c of counts) {
    const k = String(c._id.form);
    byForm[k] ||= { pending: 0, approved: 0, rejected: 0, total: 0 };
    const status = c._id.status === "processing" ? "pending" : c._id.status;
    byForm[k][status] = (byForm[k][status] || 0) + c.n;
    byForm[k].total += c.n;
  }
  res.json({
    success: true,
    forms: forms.map((f) => ({ ...f, stats: byForm[String(f._id)] || { pending: 0, approved: 0, rejected: 0, total: 0 } })),
  });
};

export const createForm = async (req, res) => {
  const { data, errors } = validateFormInput(req.body || {});
  if (errors.length) return res.status(400).json({ success: false, message: errors[0] });
  const form = await RegistrationForm.create({ ...data, formId: newFormId(), createdBy: { id: req.actor.id, role: "admin" } });
  await logActivity(req.actor, { action: "form.create", entity: "form", entityId: form._id, summary: `Created registration form "${form.title}"` });
  res.status(201).json({ success: true, form });
};

export const updateForm = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid form id" });
  const { data, errors } = validateFormInput(req.body || {}, { partial: true });
  if (errors.length) return res.status(400).json({ success: false, message: errors[0] });
  const form = await RegistrationForm.findByIdAndUpdate(req.params.id, { $set: data }, { new: true });
  if (!form) return res.status(404).json({ success: false, message: "Form not found" });
  const what = data.enabled !== undefined && Object.keys(data).length === 1 ? (data.enabled ? "Enabled" : "Disabled") : "Updated";
  await logActivity(req.actor, { action: "form.update", entity: "form", entityId: form._id, summary: `${what} registration form "${form.title}"` });
  res.json({ success: true, form });
};

// Staff (admins + employers): read-only list of OPEN forms so employers can
// share the QR code / link. Creating, editing and closing forms stays admin-only.
export const listSharedForms = async (req, res) => {
  const forms = await RegistrationForm.find({ enabled: true }).sort({ createdAt: -1 }).lean();
  const counts = await Registration.aggregate([
    { $match: { form: { $in: forms.map((f) => f._id) } } },
    { $group: { _id: { form: "$form", status: "$status" }, n: { $sum: 1 } } },
  ]);
  const stats = {};
  for (const c of counts) {
    const k = String(c._id.form);
    stats[k] ||= { pending: 0, total: 0 };
    stats[k].total += c.n;
    if (["pending", "processing"].includes(c._id.status)) stats[k].pending += c.n;
  }
  res.json({
    success: true,
    forms: forms.map((f) => ({
      _id: f._id, ...publicForm(f), createdAt: f.createdAt, stats: stats[String(f._id)] || { pending: 0, total: 0 },
    })),
  });
};

/* ============================ PUBLIC ============================ */
export const getPublicForm = async (req, res) => {
  const form = await RegistrationForm.findOne({ formId: String(req.params.formId).slice(0, 40) }).lean();
  if (!form) return res.status(404).json({ success: false, message: "This registration form does not exist" });
  res.json({ success: true, form: publicForm(form) });
};

export const submitRegistration = async (req, res) => {
  const body = req.body || {};
  // Honeypot: real users never fill this hidden field
  if (body.website) return res.status(201).json({ success: true, message: "Registration received" });

  const form = await RegistrationForm.findOne({ formId: String(req.params.formId).slice(0, 40) });
  if (!form) return res.status(404).json({ success: false, message: "This registration form does not exist" });
  if (!form.enabled) return res.status(403).json({ success: false, message: "This registration form is closed" });

  // Reuse intern validation (department is set on approval, not by the student)
  const { data, errors } = normalizeIntern({
    name: body.fullName, email: body.email, phone: body.phone, department: form.defaultDepartment,
    college: body.college, degree: body.degree, graduationYear: body.graduationYear,
    program: body.program, workMode: body.workMode, address: body.address,
  });
  if (!data.college) errors.push("College name is required");
  if (!data.degree) errors.push("Degree / course is required");
  if (!data.program) errors.push("Technology / internship program is required");
  if (form.programs?.length && data.program && !form.programs.includes(data.program)) errors.push("Please choose a program from the list");
  let resumeUrl = "";
  if (body.resumeUrl) {
    try {
      const u = new URL(String(body.resumeUrl).trim());
      if (!["http:", "https:"].includes(u.protocol)) throw new Error("bad protocol");
      resumeUrl = u.href.slice(0, 500);
    } catch {
      errors.push("Resume link must be a valid http(s) URL");
    }
  }
  if (errors.length) return res.status(400).json({ success: false, message: errors[0], errors });

  // Already an intern, or already applied and waiting?
  const index = await loadDuplicateIndex();
  if (duplicateErrors({ email: data.email, phone: data.phone }, index).length) {
    return res.status(409).json({ success: false, message: "You are already registered with this email or mobile number. Please contact the coordinator." });
  }
  const pk = phoneKey(data.phone);
  const pending = await Registration.exists({ status: { $in: ["pending", "processing"] }, $or: [{ email: data.email }, { phoneKey: pk }] });
  if (pending) {
    return res.status(409).json({ success: false, message: "An application with this email or mobile number is already under review." });
  }

  const reg = await Registration.create({
    form: form._id, fullName: data.name, email: data.email, phone: data.phone, phoneKey: pk,
    college: data.college, degree: data.degree, graduationYear: data.graduationYear, program: data.program,
    workMode: data.workMode, address: data.address, resumeUrl,
  });
  await RegistrationForm.updateOne({ _id: form._id }, { $inc: { submissionCount: 1 } });
  await logActivity({ role: "public", name: data.name, email: data.email }, {
    action: "registration.submit", entity: "registration", entityId: reg._id, summary: `${data.name} applied via "${form.title}"`,
  });
  res.status(201).json({ success: true, message: "Registration received" });
};

/* ============================ REVIEW (admin + employer) ============================ */
export const listRegistrations = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
  const filter = {};
  if (["pending", "approved", "rejected"].includes(req.query.status)) {
    filter.status = req.query.status === "pending" ? { $in: ["pending", "processing"] } : req.query.status;
  }
  if (req.query.form && isId(req.query.form)) filter.form = req.query.form;
  if (req.query.q) {
    const re = { $regex: String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100), $options: "i" };
    filter.$or = [{ fullName: re }, { email: re }, { phone: re }, { college: re }];
  }
  const [items, total, counts] = await Promise.all([
    Registration.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate("form", "title formId").lean(),
    Registration.countDocuments(filter),
    Registration.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  const c = Object.fromEntries(counts.map((x) => [x._id, x.n]));
  res.json({
    success: true, registrations: items, total, page, pages: Math.ceil(total / limit),
    counts: { pending: (c.pending || 0) + (c.processing || 0), approved: c.approved || 0, rejected: c.rejected || 0 },
  });
};

export const approveRegistration = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid registration id" });
  const reviewer = { id: req.actor.id, role: req.actor.role, name: req.actor.name || req.actor.email };

  // 1) Claim it atomically so two reviewers can't approve the same application
  const reg = await Registration.findOneAndUpdate(
    { _id: req.params.id, status: "pending" },
    { $set: { status: "processing" } },
    { new: true }
  ).populate("form", "defaultDepartment title");
  if (!reg) return res.status(409).json({ success: false, message: "This application is not pending (already reviewed?)" });
  const release = () => Registration.updateOne({ _id: reg._id, status: "processing" }, { $set: { status: "pending" } });

  try {
    const overrides = req.body || {};
    const { data, errors } = normalizeIntern({
      name: reg.fullName, email: reg.email, phone: reg.phone,
      department: overrides.department ?? reg.form?.defaultDepartment ?? 3,
      position: overrides.position || reg.program || "Intern",
      joiningDate: overrides.joiningDate || new Date(),
      internshipEndDate: overrides.internshipEndDate || undefined,
      workMode: overrides.workMode || reg.workMode, batch: overrides.batch,
      college: reg.college, degree: reg.degree, graduationYear: reg.graduationYear, program: reg.program, address: reg.address,
    });
    if (errors.length) {
      await release();
      return res.status(400).json({ success: false, message: errors[0], errors });
    }
    const index = await loadDuplicateIndex();
    const dup = duplicateErrors(data, index);
    if (dup.length) {
      await release();
      return res.status(409).json({ success: false, message: dup[0] });
    }

    const loginId = makeLoginId(data.email, index.loginIds);
    const password = generatePassword(10);

    // 2) Create the account and mark the application approved together
    const intern = await withTransaction(async (session) => {
      const opts = session ? { session } : undefined;
      const [created] = await Employee.create([{
        ...data, loginId, password: encryptPassword(password), employeeType: "Intern", status: "Active",
        salary: 0, pendingSalary: 0, paidSalary: 0, source: "registration", createdBy: reviewer,
      }], opts);
      const done = await Registration.updateOne(
        { _id: reg._id, status: "processing" },
        { $set: { status: "approved", intern: created._id, reviewedBy: reviewer, reviewedAt: new Date(), reviewNote: String(overrides.note || "").slice(0, 1000) } },
        opts
      );
      if (!done.modifiedCount) {
        // Without a transaction, undo the account we just created
        if (!session) await Employee.deleteOne({ _id: created._id });
        throw new Error("Application changed during approval");
      }
      return created;
    });

    await logActivity(req.actor, {
      action: "registration.approve", entity: "registration", entityId: reg._id,
      summary: `Approved ${reg.fullName}; created intern account ${loginId}`, details: { internId: intern._id },
    });
    res.json({
      success: true,
      message: "Application approved and intern account created",
      internId: intern._id,
      credentials: { name: data.name, email: data.email, loginId, password }, // shown once to the reviewer
    });
  } catch (err) {
    await release().catch(() => {});
    if (err.code === 11000) return res.status(409).json({ success: false, message: "Email or login ID already exists" });
    console.error("Approve registration error:", err.message);
    res.status(500).json({ success: false, message: "Could not approve this application. Nothing was created." });
  }
};

export const rejectRegistration = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid registration id" });
  const reason = String(req.body?.reason || "").trim().slice(0, 1000);
  if (!reason) return res.status(400).json({ success: false, message: "Please give a reason for rejecting" });
  const reg = await Registration.findOneAndUpdate(
    { _id: req.params.id, status: "pending" },
    { $set: { status: "rejected", reviewNote: reason, reviewedAt: new Date(), reviewedBy: { id: req.actor.id, role: req.actor.role, name: req.actor.name || req.actor.email } } },
    { new: true }
  );
  if (!reg) return res.status(409).json({ success: false, message: "This application is not pending (already reviewed?)" });
  await logActivity(req.actor, {
    action: "registration.reject", entity: "registration", entityId: reg._id, summary: `Rejected application from ${reg.fullName}`,
  });
  res.json({ success: true, message: "Application rejected" });
};
