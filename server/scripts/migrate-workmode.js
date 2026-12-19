// server/scripts/migrate-workmode.js
// One-off backfill: sets workMode = "WFO" on interns that don't have one yet.
//
//  - Only touches records where workMode is missing or null; a work mode an
//    admin already assigned is never overwritten.
//  - Only the workMode field is written; nothing is deleted.
//  - Safe to run repeatedly (a second run updates 0 records).
//  - The database must be passed explicitly in MIGRATE_MONGO_URI (server/.env is
//    NOT read), and writes need --confirm-db=<name> matching the connected DB.
//    Run with --dry-run first.
//
// Usage (PowerShell, from the server folder):
//   $env:MIGRATE_MONGO_URI = Read-Host "MongoDB URI"
//   node scripts/migrate-workmode.js --dry-run
//   node scripts/migrate-workmode.js --confirm-db=<name shown by the dry run>
//   Remove-Item Env:MIGRATE_MONGO_URI
import mongoose from "mongoose";
import Employee from "../models/employeeModel.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const confirmDb = args.find((a) => a.startsWith("--confirm-db="))?.split("=")[1];
const uri = (process.env.MIGRATE_MONGO_URI || "").trim();

const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};

if (!uri) fail("MIGRATE_MONGO_URI is not set.");
if (!/^mongodb(\+srv)?:\/\//.test(uri)) fail("MIGRATE_MONGO_URI does not look like a MongoDB connection string.");
if (!dryRun && !confirmDb) fail("Run with --dry-run first, then --confirm-db=<database name> to apply.");

try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
} catch (err) {
  fail(`Could not connect: ${String(err.message).split(uri).join("***")}`);
}

const dbName = mongoose.connection.name;
console.log(`Connected to database "${dbName}" on ${mongoose.connection.host}`);

const missing = { $or: [{ workMode: { $exists: false } }, { workMode: null }] };

try {
  if (!dryRun && confirmDb !== dbName) {
    fail(`--confirm-db="${confirmDb}" does not match the connected database "${dbName}". Nothing was changed.`);
  }

  const total = await Employee.countDocuments();
  const toUpdate = await Employee.countDocuments(missing);
  const byMode = await Employee.aggregate([{ $group: { _id: "$workMode", count: { $sum: 1 } } }]);
  console.log(`Interns: ${total} total, ${toUpdate} without a work mode`);
  console.log("Current work modes:", Object.fromEntries(byMode.map((m) => [m._id ?? "(missing)", m.count])));

  if (dryRun) {
    console.log(`\nDry run: would set workMode = "WFO" on ${toUpdate} record(s). To apply: --confirm-db=${dbName}`);
  } else {
    // $set only workMode, only where it is missing/null; bypass timestamps so
    // updatedAt keeps reflecting real edits
    const result = await Employee.updateMany(missing, { $set: { workMode: "WFO" } }, { timestamps: false });
    console.log(`✔ Set workMode = "WFO" on ${result.modifiedCount} record(s)`);
    const left = await Employee.countDocuments(missing);
    console.log(left === 0 ? "✔ Every intern now has a work mode" : `⚠ ${left} record(s) still without a work mode`);
  }
} finally {
  await mongoose.disconnect();
}
