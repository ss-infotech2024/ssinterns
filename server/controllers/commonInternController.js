// src/controllers/commonInternController.js
// The COMMON intern database, shared by admins and every employer.
// There is deliberately no employer ownership: no employerId filter anywhere.
import mongoose from "mongoose";
import Employee from "../models/employeeModel.js";
import ImportBatch from "../models/importBatchModel.js";
import ActivityLog from "../models/activityLogModel.js";
import {
  normalizeIntern, loadDuplicateIndex, duplicateErrors, phoneKey, INTERN_FIELDS, STAFF_HIDDEN_FIELDS, withIdentityLock,
} from "../utils/internData.js";
import { DATE_FORMATS } from "../utils/dateParse.js";
import { encryptPassword, generatePassword } from "../utils/internPassword.js";
import { logActivity } from "../utils/activity.js";

const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const MAX_IMPORT_ROWS = 1000;
const NOT_DELETED = { deletedAt: null }; // matches null and missing

const by = (actor) => ({ id: actor.id, role: actor.role, name: actor.name || actor.email });
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100);

const toStaffView = (e) => {
  const { password, salary, pendingSalary, paidSalary, ...rest } = e;
  return { ...rest, workMode: e.workMode || "WFO" };
};

/* ------------------------------ LIST / GET ------------------------------ */
export const listInterns = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const all = req.query.limit === "all";
  const limit = all ? 0 : Math.min(200, Math.max(1, parseInt(req.query.limit) || 25));

  const filter = { ...NOT_DELETED };
  // Admins can look at the recycle bin
  if (req.query.deleted === "true" && req.actor.role === "admin") {
    delete filter.deletedAt;
    filter.deletedAt = { $ne: null };
  }
  if (req.query.department) filter.department = Number(req.query.department);
  if (["WFO", "WFH", "Hybrid"].includes(req.query.workMode)) {
    if (req.query.workMode === "WFO") filter.$and = [{ $or: [{ workMode: "WFO" }, { workMode: null }] }];
    else filter.workMode = req.query.workMode;
  }
  if (["Active", "Inactive"].includes(req.query.status)) filter.status = req.query.status;
  if (["Ongoing", "Completed", "Discontinued"].includes(req.query.internshipStatus)) {
    filter.internshipStatus = req.query.internshipStatus === "Ongoing" ? { $in: ["Ongoing", null] } : req.query.internshipStatus;
  }
  if (["Intern", "Employee"].includes(req.query.type)) filter.employeeType = req.query.type;
  if (req.query.batch) filter.batch = String(req.query.batch).slice(0, 100);
  if (req.query.q) {
    const re = { $regex: escapeRe(req.query.q), $options: "i" };
    (filter.$and ||= []).push({ $or: [{ name: re }, { email: re }, { phone: re }, { loginId: re }, { college: re }, { program: re }] });
  }

  const sortKey = { name: { name: 1 }, joiningDate: { joiningDate: -1 }, recent: { createdAt: -1 } }[req.query.sort] || { createdAt: -1 };
  const query = Employee.find(filter).select(STAFF_HIDDEN_FIELDS).sort(sortKey).lean();
  if (!all) query.skip((page - 1) * limit).limit(limit);
  const [items, total] = await Promise.all([query, Employee.countDocuments(filter)]);

  res.json({ success: true, interns: items.map(toStaffView), total, page, pages: all ? 1 : Math.ceil(total / limit) });
};

export const getIntern = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid intern id" });
  const filter = { _id: req.params.id };
  if (req.actor.role !== "admin") Object.assign(filter, NOT_DELETED);
  const intern = await Employee.findOne(filter).select(STAFF_HIDDEN_FIELDS).lean();
  if (!intern) return res.status(404).json({ success: false, message: "Intern not found" });
  const history = await ActivityLog.find({ entity: "intern", entityId: intern._id }).sort({ createdAt: -1 }).limit(20).lean();
  res.json({ success: true, intern: toStaffView(intern), history });
};

/* ------------------------------ CREATE ------------------------------ */
// Builds the document for a validated intern. The login ID is the email address.
const buildIntern = (data, index, actor, source) => {
  const loginId = data.email;
  index.loginIds.add(loginId);
  const password = data.password || generatePassword(10);
  const doc = {
    ...data,
    loginId,
    password: encryptPassword(password),
    employeeType: "Intern",       // never taken from input
    status: "Active",
    salary: 0,
    pendingSalary: 0,
    paidSalary: 0,
    source,
    createdBy: by(actor),
  };
  return { doc, credentials: { name: data.name, email: data.email, loginId, password } };
};

export const createIntern = async (req, res) => {
  const { data, errors } = normalizeIntern(req.body || {});
  if (errors.length) return res.status(400).json({ success: false, message: errors[0], errors });

  return withIdentityLock(data, async () => {
  const index = await loadDuplicateIndex();
  const dup = duplicateErrors(data, index);
  if (dup.length) return res.status(409).json({ success: false, message: dup[0], errors: dup });

  const { doc, credentials } = buildIntern(data, index, req.actor, req.actor.role);
  try {
    const intern = await Employee.create(doc);
    await logActivity(req.actor, {
      action: "intern.create", entity: "intern", entityId: intern._id, summary: `Added intern ${intern.name} (${intern.email})`,
    });
    res.status(201).json({ success: true, intern: toStaffView(intern.toObject()), credentials });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: "An intern with this email or mobile number already exists" });
    throw err;
  }
  });
};

/* ------------------------------ UPDATE ------------------------------ */
export const updateIntern = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid intern id" });
  const input = {};
  for (const k of INTERN_FIELDS) if (req.body?.[k] !== undefined) input[k] = req.body[k];
  // Only admins may switch an account on/off here
  if (req.actor.role === "admin" && ["Active", "Inactive"].includes(req.body?.status)) input.status = req.body.status;

  const intern = await Employee.findOne({ _id: req.params.id, ...NOT_DELETED });
  if (!intern) return res.status(404).json({ success: false, message: "Intern not found" });

  // Older records may predate the stricter name / mobile / technology rules.
  // Re-sending an unchanged value must not block editing other fields.
  for (const k of ["name", "phone", "program"]) {
    if (k in input && String(input[k] ?? "").trim() === String(intern[k] ?? "").trim()) delete input[k];
  }

  const { data, errors } = normalizeIntern(input, { partial: true });
  if (errors.length) return res.status(400).json({ success: false, message: errors[0], errors });
  if (input.status) data.status = input.status;

  // The email is the login: keep them together when the email changes
  // (accounts with a different, legacy login ID keep that login ID)
  const oldEmail = String(intern.email || "").toLowerCase();
  if (data.email && data.email !== oldEmail && (!intern.loginId || String(intern.loginId).toLowerCase() === oldEmail)) {
    data.loginId = data.email;
  }

  if (data.email || data.phone) {
    const index = await loadDuplicateIndex(intern._id);
    const dup = duplicateErrors({ email: data.email, phone: data.phone }, index);
    if (dup.length) return res.status(409).json({ success: false, message: dup[0], errors: dup });
  }

  const changed = Object.keys(data).filter((k) => {
    const before = intern[k] instanceof Date ? intern[k].toISOString() : String(intern[k] ?? "");
    const after = data[k] instanceof Date ? data[k].toISOString() : String(data[k] ?? "");
    return before !== after;
  });
  if (!changed.length) return res.json({ success: true, intern: toStaffView(intern.toObject()), message: "No changes" });

  // Old and new values for the audit log (never the one-time update flag:
  // staff corrections leave the intern's own one-time permission untouched)
  const changes = Object.fromEntries(changed.map((k) => [k, { from: intern[k] ?? null, to: data[k] ?? null }]));
  for (const k of changed) intern[k] = data[k];
  if (data.internshipEndDate === null) intern.internshipEndDate = undefined;
  intern.updatedBy = by(req.actor);
  await intern.save();

  await logActivity(req.actor, {
    action: "intern.update", entity: "intern", entityId: intern._id,
    summary: `Updated ${intern.name}: ${changed.join(", ")}`, details: { fields: changed, changes },
  });
  res.json({ success: true, intern: toStaffView(intern.toObject()) });
};

/* ------------------------------ DELETE / RESTORE ------------------------------ */
export const softDeleteIntern = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid intern id" });
  const intern = await Employee.findOneAndUpdate(
    { _id: req.params.id, ...NOT_DELETED },
    { $set: { deletedAt: new Date(), deletedBy: by(req.actor) } },
    { new: true }
  );
  if (!intern) return res.status(404).json({ success: false, message: "Intern not found" });
  await logActivity(req.actor, {
    action: "intern.delete", entity: "intern", entityId: intern._id, summary: `Deleted intern ${intern.name} (${intern.email})`,
  });
  res.json({ success: true, message: "Intern deleted. An admin can restore it from the activity log." });
};

export const restoreIntern = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid intern id" });
  const intern = await Employee.findOneAndUpdate(
    { _id: req.params.id, deletedAt: { $ne: null } },
    { $set: { deletedAt: null, updatedBy: by(req.actor) }, $unset: { deletedBy: 1 } },
    { new: true }
  );
  if (!intern) return res.status(404).json({ success: false, message: "Deleted intern not found" });
  await logActivity(req.actor, {
    action: "intern.restore", entity: "intern", entityId: intern._id, summary: `Restored intern ${intern.name}`,
  });
  res.json({ success: true, intern: toStaffView(intern.toObject()) });
};

/* ------------------------------ BULK IMPORT ------------------------------ */
// Validates rows against required fields, each other and the database.
// dateFormat says how text dates in the file are written (see utils/dateParse.js).
const isDateError = (e) => /^(Joining date|Internship end date)/.test(e);
const isMissingError = (e) => / is required$/.test(e);

const validateRows = (rows, index, dateFormat = null) => {
  const seenEmail = new Map();
  const seenPhone = new Map();
  const valid = [];
  const invalid = [];
  const counts = { duplicates: 0, missingRequired: 0, dateErrors: 0 };

  rows.forEach((raw, i) => {
    const rowNo = Number(raw?._row) || i + 2; // spreadsheet row (header is row 1)
    const { _row, ...fields } = raw || {};
    const { data, errors } = normalizeIntern(fields, { dateFormat });
    const dupes = [];
    // Duplicates are checked even when other fields are wrong, so the preview
    // shows every problem with the row at once
    if (data.email || data.phone) {
      dupes.push(...duplicateErrors({ email: data.email, phone: data.phone }, index));
      const pk = phoneKey(data.phone);
      if (data.email && seenEmail.has(data.email)) dupes.push(`Email duplicates row ${seenEmail.get(data.email)} in this file`);
      if (pk && seenPhone.has(pk)) dupes.push(`Mobile number duplicates row ${seenPhone.get(pk)} in this file`);
      if (data.email && !seenEmail.has(data.email)) seenEmail.set(data.email, rowNo);
      if (pk && !seenPhone.has(pk)) seenPhone.set(pk, rowNo);
    }
    errors.push(...dupes);
    if (errors.length) {
      if (dupes.length) counts.duplicates++;
      if (errors.some(isMissingError)) counts.missingRequired++;
      if (errors.some(isDateError)) counts.dateErrors++;
      invalid.push({ row: rowNo, data: fields, errors });
    } else valid.push({ row: rowNo, data });
  });
  return { valid, invalid, counts };
};

// Optional dateFormat from the request; undefined when it is not a known format
const readDateFormat = (req, res) => {
  const f = req.body?.dateFormat;
  if (f === undefined || f === null || f === "") return null;
  if (!DATE_FORMATS.includes(f)) {
    res.status(400).json({ success: false, message: `Unknown date format. Use one of ${DATE_FORMATS.join(", ")}` });
    return undefined;
  }
  return f;
};

const readRows = (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length) {
    res.status(400).json({ success: false, message: "The file has no data rows" });
    return null;
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    res.status(400).json({ success: false, message: `Import at most ${MAX_IMPORT_ROWS} rows at a time` });
    return null;
  }
  return rows;
};

export const previewImport = async (req, res) => {
  const rows = readRows(req, res);
  if (!rows) return;
  const dateFormat = readDateFormat(req, res);
  if (dateFormat === undefined) return;
  const index = await loadDuplicateIndex();
  const { valid, invalid, counts } = validateRows(rows, index, dateFormat);
  res.json({ success: true, total: rows.length, valid, invalid, counts, dateFormat });
};

/**
 * Import validated rows into the common intern database.
 * Shared by the synchronous endpoint and the background job handler.
 * With a jobId it is retry-safe: rows a previous attempt of the same job
 * already saved are recognised (importJob field) instead of duplicated, and
 * each generated login is handed to onCredential as soon as it exists.
 */
export const performImport = async ({ rows, fileName, actor, dateFormat = null, jobId = null, onProgress, onCredential }) => {
  const created = [];
  const credentials = [];
  let pending = rows;

  if (jobId) {
    const already = await Employee.find({ importJob: jobId }).select("_id email").lean();
    const done = new Set(already.map((e) => e.email));
    created.push(...already.map((e) => e._id));
    pending = rows.filter((r) => !done.has(String(r?.email || "").trim().toLowerCase()));
  }

  // Re-validate on the server; never trust a preview the client sends back
  const index = await loadDuplicateIndex();
  const { valid, invalid } = validateRows(pending, index, dateFormat);
  const failed = [...invalid];

  // One by one so a race (someone adds the same email meanwhile) fails just
  // that row; the unique email index makes the outcome correct either way
  let n = 0;
  for (const { row, data } of valid) {
    const { doc, credentials: cred } = buildIntern(data, index, actor, "import");
    if (jobId) doc.importJob = jobId;
    try {
      const intern = await withIdentityLock(data, async () => {
        const clash = await Employee.exists({ $or: [{ email: data.email }, ...(phoneKey(data.phone).length >= 10 ? [{ phoneKey: phoneKey(data.phone) }] : [])] });
        if (clash) { const e = new Error("dup"); e.code = 11000; throw e; }
        return Employee.create(doc);
      });
      created.push(intern._id);
      const c = { row, ...cred };
      credentials.push(c);
      if (onCredential) await onCredential(c);
    } catch (err) {
      failed.push({ row, data, errors: [err.code === 11000 ? "An intern with this email or mobile number already exists" : "Could not save this row"] });
    }
    if (onProgress && (++n % 10 === 0 || n === valid.length)) await onProgress(n + (rows.length - pending.length), rows.length);
  }
  failed.sort((a, b) => a.row - b.row);

  const batch = await ImportBatch.create({
    importedBy: { ...by(actor), email: actor.email },
    fileName,
    totalRows: rows.length,
    imported: created.length,
    failed: failed.length,
    failedRows: failed.slice(0, 500),
    internIds: created,
  });
  await logActivity(actor, {
    action: "intern.import", entity: "import", entityId: batch._id,
    summary: `Imported ${created.length} of ${rows.length} interns from ${fileName}`,
    details: { imported: created.length, failed: failed.length },
  });
  return { batchId: batch._id, summary: { total: rows.length, imported: created.length, failed: failed.length }, failed, credentials };
};

export const commitImport = async (req, res) => {
  const rows = readRows(req, res);
  if (!rows) return;
  const fileName = String(req.body?.fileName || "upload").slice(0, 255);
  const dateFormat = readDateFormat(req, res);
  if (dateFormat === undefined) return;

  // ?async=1 -> run as a background job and return immediately (HTTP 202).
  // The same file queued twice while the first is still running returns the
  // existing job instead of importing twice.
  if (req.query.async === "1") {
    const { enqueue, hashOf } = await import("../jobs/queue.js");
    const { job, duplicate } = await enqueue({
      type: "intern-import",
      payload: { rows, fileName, dateFormat },
      dedupeKey: `import:${req.actor.id}:${hashOf({ rows, dateFormat })}`,
      createdBy: { ...by(req.actor), email: req.actor.email },
      total: rows.length,
    });
    return res.status(202).json({ success: true, jobId: job._id, status: job.status, duplicate });
  }

  const result = await performImport({ rows, fileName, actor: req.actor, dateFormat });
  res.status(result.summary.imported ? 201 : 200).json({
    success: true,
    ...result,
    // Generated logins are returned once (not stored in plain text) so they can be shared
  });
};

export const importHistory = async (req, res) => {
  const filter = {};
  // Employers see their own import history; admins see everyone's
  if (req.actor.role === "employer") filter["importedBy.id"] = req.actor.id;
  else if (req.query.employerId && isId(req.query.employerId)) filter["importedBy.id"] = req.query.employerId;
  const batches = await ImportBatch.find(filter).sort({ createdAt: -1 }).limit(100).select("-internIds -failedRows").lean();
  res.json({ success: true, batches });
};

export const importBatchFailures = async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid id" });
  const batch = await ImportBatch.findById(req.params.id).select("failedRows importedBy fileName").lean();
  if (!batch) return res.status(404).json({ success: false, message: "Import not found" });
  if (req.actor.role === "employer" && String(batch.importedBy.id) !== String(req.actor.id)) {
    return res.status(404).json({ success: false, message: "Import not found" });
  }
  res.json({ success: true, fileName: batch.fileName, failedRows: batch.failedRows });
};

/* ------------------------------ STATS (dashboards) ------------------------------ */
export const internStats = async (req, res) => {
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [total, active, addedThisMonth, byMode, recent] = await Promise.all([
    Employee.countDocuments(NOT_DELETED),
    Employee.countDocuments({ ...NOT_DELETED, status: "Active", internshipStatus: { $in: ["Ongoing", null] } }),
    Employee.countDocuments({ ...NOT_DELETED, createdAt: { $gte: monthStart } }),
    Employee.aggregate([{ $match: NOT_DELETED }, { $group: { _id: { $ifNull: ["$workMode", "WFO"] }, count: { $sum: 1 } } }]),
    Employee.find(NOT_DELETED).sort({ createdAt: -1 }).limit(6).select("name email department workMode createdAt createdBy").lean(),
  ]);
  res.json({
    success: true,
    total, active, addedThisMonth,
    byWorkMode: Object.fromEntries(byMode.map((m) => [m._id, m.count])),
    recent: recent.map(toStaffView),
  });
};
