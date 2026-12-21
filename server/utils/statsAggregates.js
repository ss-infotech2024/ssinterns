// src/utils/statsAggregates.js
// Per-intern task and attendance statistics computed inside MongoDB.
// Same rules as utils/internMetrics.js (computeTaskStats/computeAttendanceStats)
// but returns one small row per intern instead of loading every task and
// attendance document into Node. Results are cached briefly (single-flight).
import { startOfDay } from "date-fns";
import Task from "../models/taskModel.js";
import Attendance from "../models/attendenceModel.js";
import { countWorkingDays, performanceScore } from "./internMetrics.js";
import { cached } from "./cache.js";

const STATS_TTL_MS = Number(process.env.STATS_CACHE_MS) || 30_000;

// employeeId -> { total, completed, inReview, overdue, completionRate }
export const taskStatsByEmployee = (now = new Date()) =>
  cached(`stats:tasks:${startOfDay(now).toISOString()}`, STATS_TTL_MS, async () => {
    const today = startOfDay(now);
    const rows = await Task.aggregate([
      {
        $project: {
          employeeId: 1,
          completed: { $or: [{ $eq: ["$status", "Completed"] }, { $eq: ["$reviewStatus", "Approved"] }] },
          submitted: { $eq: ["$reviewStatus", "Submitted"] },
          pastDue: { $and: [{ $ne: [{ $ifNull: ["$dueDate", null] }, null] }, { $lt: ["$dueDate", today] }] },
        },
      },
      {
        $group: {
          _id: "$employeeId",
          total: { $sum: 1 },
          completed: { $sum: { $cond: ["$completed", 1, 0] } },
          inReview: { $sum: { $cond: [{ $and: [{ $not: "$completed" }, "$submitted"] }, 1, 0] } },
          overdue: { $sum: { $cond: [{ $and: [{ $not: "$completed" }, { $not: "$submitted" }, "$pastDue"] }, 1, 0] } },
        },
      },
    ]).allowDiskUse(false);
    return Object.fromEntries(rows.map((r) => [String(r._id), {
      total: r.total, completed: r.completed, inReview: r.inReview, overdue: r.overdue,
      completionRate: r.total ? Math.round((r.completed / r.total) * 100) : 0,
    }]));
  });

// employeeId -> attended-day weight in [from, to] (best record per day)
export const attendanceWeightByEmployee = (from, to) =>
  cached(`stats:att:${from.toISOString()}:${startOfDay(to).toISOString()}`, STATS_TTL_MS, async () => {
    const rows = await Attendance.aggregate([
      { $match: { date: { $gte: from, $lte: to } } },
      {
        $project: {
          employeeId: 1,
          date: 1,
          w: { $switch: { branches: [
            { case: { $in: ["$status", ["Present", "Late"]] }, then: 1 },
            { case: { $eq: ["$status", "Half Day"] }, then: 0.5 },
          ], default: 0 } },
        },
      },
      { $group: { _id: { e: "$employeeId", d: "$date" }, w: { $max: "$w" } } },
      { $group: { _id: "$_id.e", attended: { $sum: "$w" } } },
    ]);
    return Object.fromEntries(rows.map((r) => [String(r._id), r.attended]));
  });

// Attendance % for one intern from a precomputed attended-day weight
export const attendancePercent = (attended, { from, to, joiningDate, endDate }) => {
  let start = startOfDay(from);
  let end = startOfDay(to);
  if (joiningDate && startOfDay(new Date(joiningDate)) > start) start = startOfDay(new Date(joiningDate));
  if (endDate && startOfDay(new Date(endDate)) < end) end = startOfDay(new Date(endDate));
  const workingDays = start <= end ? countWorkingDays(start, end) : 0;
  return workingDays > 0 ? Math.min(100, Math.round(((attended || 0) / workingDays) * 100)) : null;
};

export { performanceScore };
