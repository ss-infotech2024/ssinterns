// src/jobs/handlers.js
// What each background job type does. Handlers must be safe to retry.
import Employee from "../models/employeeModel.js";
import Job from "../models/jobModel.js";
import { performImport } from "../controllers/commonInternController.js";
import { reportProgress } from "./queue.js";
import { DEPARTMENTS } from "../utils/internData.js";

const actorOf = (job) => ({ id: job.createdBy.id, role: job.createdBy.role, name: job.createdBy.name, email: job.createdBy.email });

const importInterns = async (job) => {
  const { rows, fileName, dateFormat = null } = job.payload;
  const result = await performImport({
    rows, fileName, dateFormat, actor: actorOf(job), jobId: job._id,
    onProgress: (done, total) => reportProgress(job._id, done, total),
    // Persist each login as soon as it exists, so a crash can't lose it
    onCredential: (c) => Job.updateOne({ _id: job._id }, { $push: { credentials: c } }),
  });
  const { credentials, ...rest } = result; // credentials already saved incrementally
  return { result: rest };
};

// ---- Export (CSV opens directly in Excel; UTF-8 BOM keeps names intact) ----
const csvCell = (v) => {
  let s = v === undefined || v === null ? "" : String(v);
  // Neutralise spreadsheet formula injection (=, +, -, @ at the start)
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const deptName = (id) => DEPARTMENTS.find((d) => d.id === Number(id))?.name || "";

const EXPORT_COLUMNS = [
  ["Full Name", (i) => i.name], ["Email", (i) => i.email], ["Mobile", (i) => i.phone], ["Department", (i) => deptName(i.department)],
  ["Position", (i) => i.position], ["Joining Date", (i) => day(i.joiningDate)], ["Internship End Date", (i) => day(i.internshipEndDate)],
  ["Work Mode", (i) => i.workMode || "WFO"], ["Batch", (i) => i.batch], ["College", (i) => i.college], ["Degree", (i) => i.degree],
  ["Graduation Year", (i) => i.graduationYear], ["Development / Technology", (i) => i.program], ["Login ID", (i) => i.loginId],
  ["Status", (i) => i.status], ["Internship Status", (i) => i.internshipStatus || "Ongoing"], ["Added On", (i) => day(i.createdAt)],
];

const exportInterns = async (job) => {
  const f = job.payload?.filters || {};
  const filter = { deletedAt: null };
  if (f.department) filter.department = Number(f.department);
  if (["WFH", "Hybrid"].includes(f.workMode)) filter.workMode = f.workMode;
  if (f.workMode === "WFO") filter.workMode = { $in: ["WFO", null] };
  if (["Active", "Inactive"].includes(f.status)) filter.status = f.status;
  if (["Completed", "Discontinued"].includes(f.internshipStatus)) filter.internshipStatus = f.internshipStatus;
  if (f.internshipStatus === "Ongoing") filter.internshipStatus = { $in: ["Ongoing", null] };

  const total = await Employee.countDocuments(filter);
  await reportProgress(job._id, 0, total);
  const lines = [EXPORT_COLUMNS.map(([h]) => csvCell(h)).join(",")];
  let n = 0;
  // Stream with a cursor: constant memory however many interns there are
  const cursor = Employee.find(filter).select("-password -salary -pendingSalary -paidSalary").sort({ createdAt: -1 }).lean().cursor({ batchSize: 500 });
  for await (const intern of cursor) {
    lines.push(EXPORT_COLUMNS.map(([, get]) => csvCell(get(intern))).join(","));
    if (++n % 500 === 0) await reportProgress(job._id, n, total);
  }
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    result: { rows: n },
    file: { name: `interns_${stamp}.csv`, mime: "text/csv; charset=utf-8", content: "﻿" + lines.join("\r\n") },
  };
};

export const handlers = {
  "intern-import": importInterns,
  "intern-export": exportInterns,
};
