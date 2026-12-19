// src/middleware/auth.js
import jwt from "jsonwebtoken";
import Admin from "../models/adminModel.js";
import User from "../models/user.model.js";

// Tokens issued before a password reset are no longer valid.
// iat has 1-second resolution, hence the small tolerance.
export const tokenPredatesPasswordChange = (user, decoded) =>
  !!(user?.passwordChangedAt && decoded?.iat &&
    decoded.iat * 1000 < new Date(user.passwordChangedAt).getTime() - 1000);

export const authenticate = async (req, res, next) => {
  let token;

  if (req.headers.authorization?.startsWith("Bearer")) {
    token = req.headers.authorization.split(" ")[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Not authorized, no token"
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Try to find user in Admin model first, then User model
    let user = await Admin.findById(decoded.id).select("-password");
    if (!user) {
      user = await User.findById(decoded.id).select("-password");
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not found"
      });
    }

    if (tokenPredatesPasswordChange(user, decoded)) {
      return res.status(401).json({
        success: false,
        message: "Your session has expired. Please log in again."
      });
    }

    req.user = user;
    next();
  } catch (err) {
    console.error("Auth error:", err);
    return res.status(401).json({
      success: false,
      message: "Token invalid or expired"
    });
  }
};

export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Not authenticated"
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `User role ${req.user.role} is not authorized to access this route`
      });
    }
    next();
  };
};

// For backward compatibility
export const protect = authenticate;
export const adminOnly = authorize('admin');