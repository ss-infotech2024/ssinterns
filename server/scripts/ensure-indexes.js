// server/scripts/ensure-indexes.js
// Creates the indexes the app relies on, SAFELY:
//   - read-only duplicate check first; a UNIQUE index is only created when the
//     existing data has no duplicates (otherwise it reports them and skips it)
//   - backfills Employee.phoneKey (digits-only last 10) where missing
//   - never deletes or modifies any other data
// Usage (PowerShell, from server/):
//   $env:INDEX_MONGO_URI = Read-Host "MongoDB URI"
//   node scripts/ensure-indexes.js --dry-run
//   node scripts/ensure-indexes.js --confirm-db=<db name from dry run>
//   Remove-Item Env:INDEX_MONGO_URI
import mongoose from "mongoose";
import Employee from "../models/employeeModel.js";
import Task from "../models/taskModel.js";
import Attendance from "../models/attendenceModel.js";
import Leave from "../models/leave.js";
import Notification from "../models/notificationModel.js";
import ActivityLog from "../models/activityLogModel.js";
import Registration from "../models/registrationModel.js";
import ImportBatch from "../models/importBatchModel.js";
import Job from "../models/jobModel.js";
import Employer from "../models/employerModel.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const confirmDb = args.find((a) => a.startsWith("--confirm-db="))?.split("=")[1];
const uri = (process.env.INDEX_MONGO_URI || "").trim();
const fail = (m) => { console.error(`\n✖ ${m}\n`); process.exit(1); };
if (!uri) fail("INDEX_MONGO_URI is not set.");
if (!dryRun && !confirmDb) fail("Run with --dry-run first, then --confirm-db=<database name>.");

await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000, autoIndex: false });
const dbName = mongoose.connection.name;
console.log(`Connected to "${dbName}" on ${mongoose.connection.host}${dryRun ? " (dry run)" : ""}`);
if (!dryRun && confirmDb !== dbName) fail(`--confirm-db="${confirmDb}" does not match "${dbName}". Nothing changed.`);

try {
  // 1) phoneKey backfill (needed by the duplicate-phone index)
  const missing = await Employee.countDocuments({ phoneKey: { $exists: false }, phone: { $nin: [null, ""] } });
  console.log(`Employees missing phoneKey: ${missing}`);
  if (!dryRun && missing) {
    const cursor = Employee.find({ phoneKey: { $exists: false }, phone: { $nin: [null, ""] } }).select("phone").lean().cursor();
    const ops = [];
    for await (const e of cursor) {
      const d = String(e.phone).replace(/\D/g, "");
      if (d.length >= 10) ops.push({ updateOne: { filter: { _id: e._id }, update: { $set: { phoneKey: d.slice(-10) } } } });
    }
    if (ops.length) await Employee.bulkWrite(ops, { ordered: false, timestamps: false });
    console.log(`✔ phoneKey set on ${ops.length} records`);
  }

  // 2) Regular (non-unique) indexes declared in the schemas
  for (const M of [Employee, Task, Attendance, Leave, Notification, ActivityLog, Registration, ImportBatch, Job, Employer]) {
    if (dryRun) { console.log(`would sync indexes: ${M.modelName}`); continue; }
    await M.createIndexes();
    console.log(`✔ indexes: ${M.modelName}`);
  }

  // 3) Unique indexes that also prevent concurrent duplicates — only if clean
  const uniqueIndexes = [
    { model: Attendance, keys: { employeeId: 1, date: 1 }, name: "uniq_employee_day", label: "one attendance record per intern per day" },
    { model: Employee, keys: { phoneKey: 1 }, name: "uniq_phoneKey", label: "one account per mobile number",
      options: { partialFilterExpression: { phoneKey: { $type: "string" }, deletedAt: null } } },
  ];
  for (const u of uniqueIndexes) {
    const match = u.options?.partialFilterExpression || {};
    const dups = await u.model.aggregate([
      { $match: match },
      { $group: { _id: Object.fromEntries(Object.keys(u.keys).map((k) => [k, `$${k}`])), n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
      { $count: "groups" },
    ]);
    const groups = dups[0]?.groups || 0;
    if (groups) {
      console.log(`⚠ ${u.label}: ${groups} duplicate group(s) exist — unique index SKIPPED. Clean them up, then re-run.`);
      continue;
    }
    if (dryRun) { console.log(`would create unique index ${u.name} (${u.label}) — no duplicates found`); continue; }
    await u.model.collection.createIndex(u.keys, { unique: true, name: u.name, ...(u.options || {}) });
    console.log(`✔ unique index ${u.name} (${u.label})`);
  }
} finally {
  await mongoose.disconnect();
}
