// src/middleware/authAny.js
// Accepts either an admin token or an intern/employee token.
// Sets req.user (admin) OR req.employee (intern) so a controller can apply
// ownership rules for interns while letting admins act on any record.
import jwt from "jsonwebtoken";
import Admin from "../models/adminModel.js";
import Employee from "../models/employeeModel.js";
import { tokenPredatesPasswordChange } from "./auth.js";

export const protectAny = async (req, res, next) => {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer") ? header.split(" ")[1] : null;

  if (!token) {
    return res.status(401).json({ success: false, message: "Not authorized, no token provided" });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET || "employee_secret_key_2024");
  } catch {
    return res.status(401).json({ success: false, message: "Not authorized, invalid token" });
  }

  try {
    if (decoded.role === "admin") {
      const admin = await Admin.findById(decoded.id).select("-password");
      if (admin) {
        if (tokenPredatesPasswordChange(admin, decoded)) {
          return res.status(401).json({ success: false, message: "Your session has expired. Please log in again." });
        }
        req.user = admin;
        req.isAdmin = true;
        return next();
      }
    } else {
      const employee = await Employee.findById(decoded.id).select("-password");
      if (employee) {
        if (employee.status !== "Active" || employee.deletedAt) {
          return res.status(401).json({
            success: false,
            message: "Account is inactive. Please contact administrator."
          });
        }
        req.employee = employee;
        req.employeeId = employee._id;
        req.isAdmin = false;
        return next();
      }
    }
    return res.status(401).json({ success: false, message: "Not authorized, account not found" });
  } catch (err) {
    console.error("protectAny error:", err);
    return res.status(500).json({ success: false, message: "Server error in authentication" });
  }
};
