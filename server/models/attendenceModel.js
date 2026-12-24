// models/Attendance.js
import mongoose from "mongoose";

const attendanceSchema = new mongoose.Schema({
  employeeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Employee",
    required: true,
  },
  employeeName: String,
  date: { type: Date, required: true },
  clockIn: Date,
  clockOut: Date,
  hoursWorked: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ["Present", "Absent", "Half Day", "Late"],
    default: "Present",
  },
  location: {
  name: { type: String, default: "Office" },
  // [lng, lat]. Empty for Work From Home clock-ins without a location;
  // every record created before WFH support has coordinates.
  coordinates: { type: [Number], default: undefined },
  distanceFromOffice: { type: Number, default: 0 },
  // true when checked against the office geofence on the server
  verified: { type: Boolean }
},
  // Set by the controllers already; declared so it is actually persisted
  isManual: { type: Boolean, default: false },
  // Work mode at clock-in time, and whether it came from the automatic
  // first-login clock-in (both absent on older records)
  workMode: { type: String, enum: ["WFO", "WFH", "Hybrid"] },
  autoClockIn: { type: Boolean },

}, {
  timestamps: true,
  toJSON: { getters: true },
  toObject: { getters: true }
});

attendanceSchema.index({ employeeId: 1, date: -1 });
attendanceSchema.index({ date: -1 });

// Correct: Add as a METHOD (instance method)
attendanceSchema.methods.calculateHours = function() {
  if (!this.clockIn || !this.clockOut) return 0;

  const diffMs = this.clockOut - this.clockIn;
  const diffHours = diffMs / (1000 * 60 * 60); // milliseconds to hours
  return Math.round(diffHours * 100) / 100; // round to 2 decimal places
};

const Attendance = mongoose.model("Attendance", attendanceSchema);
export default Attendance;