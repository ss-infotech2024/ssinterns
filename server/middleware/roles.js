// src/middleware/roles.js
// Role-based access for staff (admins + employers).
// The role is never trusted from the request: the token says which collection
// to look in, and the account must exist (and be active) in that collection.
import jwt from "jsonwebtoken";
import Admin from "../models/adminModel.js";
import Employer from "../models/employerModel.js";
import { tokenPredatesPasswordChange } from "./auth.js";

const unauthorized = (res, message = "Not authorized") => res.status(401).json({ success: false, message });

export const authenticateStaff = async (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return unauthorized(res, "Not authorized, no token");

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return unauthorized(res, "Token invalid or expired");
  }

  try {
    if (decoded.role === "admin") {
      const admin = await Admin.findById(decoded.id).select("-password");
      if (!admin) return unauthorized(res);
      if (tokenPredatesPasswordChange(admin, decoded)) return unauthorized(res, "Your session has expired. Please log in again.");
      req.user = admin; // existing admin controllers read req.user
      req.actor = { id: admin._id, role: "admin", name: admin.name || "Admin", email: admin.email };
      return next();
    }
    if (decoded.role === "employer") {
      const employer = await Employer.findById(decoded.id);
      if (!employer) return unauthorized(res);
      if (employer.status !== "Active") return unauthorized(res, "Your employer account is inactive. Contact the administrator.");
      if (tokenPredatesPasswordChange(employer, decoded)) return unauthorized(res, "Your session has expired. Please log in again.");
      req.employer = employer;
      req.actor = { id: employer._id, role: "employer", name: employer.name, email: employer.email };
      return next();
    }
    return unauthorized(res);
  } catch (err) {
    console.error("authenticateStaff error:", err.message);
    return res.status(500).json({ success: false, message: "Server error in authentication" });
  }
};

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.actor) return unauthorized(res);
  if (!roles.includes(req.actor.role)) {
    return res.status(403).json({ success: false, message: "You don't have permission to do this" });
  }
  next();
};

// Convenience stacks
export const staffOnly = [authenticateStaff, requireRole("admin", "employer")];
export const adminOnlyStaff = [authenticateStaff, requireRole("admin")];
export const employerOnly = [authenticateStaff, requireRole("employer")];
