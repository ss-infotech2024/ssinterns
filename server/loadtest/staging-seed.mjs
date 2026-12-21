// Production-sized STAGING data for load tests (synthetic accounts only).
// Usage: node loadtest/staging-seed.mjs <STAGING mongoUri>   (never production)
// Volumes mirror the real DB counts: ~250 accounts, ~1300 tasks, ~3550 attendance.
import { pathToFileURL, fileURLToPath } from "url";
import path from "path";
const S = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imp = (p) => import(pathToFileURL(`${S}/${p}`).href);
const mongoose = (await imp("node_modules/mongoose/index.js")).default;
const Employee = (await imp("models/employeeModel.js")).default;
const Task = (await imp("models/taskModel.js")).default;
const Attendance = (await imp("models/attendenceModel.js")).default;
const Leave = (await imp("models/leave.js")).default;
const Admin = (await imp("models/adminModel.js")).default;
const Employer = (await imp("models/employerModel.js")).default;

await mongoose.connect(process.argv[2]);
const enc = (p) => Buffer.from(p).toString("base64");
const day = (n) => new Date(Date.now() - n * 864e5);

await Admin.create({ email: "admin@test.io", password: "secret123" });
await Employer.create({ name: "Load Employer", email: "employer@test.io", password: "Employer#2027" });

const N = 250;
const interns = [];
for (let i = 0; i < N; i++) {
  interns.push({
    name: `Load Intern ${i}`, email: `load${i}@test.io`, phone: `9${String(700000000 + i).padStart(9, "0")}`,
    department: (i % 6) + 1, position: "Intern", salary: 0, joiningDate: day(60), internshipEndDate: day(-30),
    employeeType: i < 8 ? "Employee" : "Intern", loginId: `load${i}`, password: enc("pass123"),
    workMode: ["WFO", "WFH", "Hybrid"][i % 3], status: "Active",
  });
}
const created = await Employee.insertMany(interns);

const tasks = [];
created.forEach((e, i) => {
  for (let t = 0; t < 5 + (i % 2); t++) {
    tasks.push({
      employeeId: e._id, title: `Task ${t} for ${i}`, description: "Load-test task", type: "Daily",
      status: t % 3 === 0 ? "Completed" : "In Progress", priority: "medium", dueDate: day(t - 2),
      assignedBy: t % 2 ? "admin" : "self", reviewStatus: t % 3 === 0 ? "Approved" : "Not Submitted",
    });
  }
});
await Task.insertMany(tasks);

const att = [];
created.forEach((e) => {
  for (let d = 1; d <= 14; d++) {
    const date = new Date(day(d).setHours(0, 0, 0, 0));
    att.push({ employeeId: e._id, employeeName: e.name, date, clockIn: new Date(date.getTime() + 9.5 * 36e5), clockOut: new Date(date.getTime() + 17.5 * 36e5), hoursWorked: 8, status: "Present", location: { name: "Office", coordinates: [79.0882, 21.1458] } });
  }
});
await Attendance.insertMany(att);

const leaves = created.slice(0, 108).map((e) => ({
  employee: e._id, employeeName: e.name, employeeId: e.loginId, department: e.department, position: e.position,
  leaveType: "Casual Leave", startDate: day(-3), endDate: day(-2), reason: "Load test", status: "pending",
}));
await Leave.insertMany(leaves);

console.log(JSON.stringify({ interns: created.length, tasks: tasks.length, attendance: att.length, leaves: leaves.length }));
await mongoose.disconnect();
