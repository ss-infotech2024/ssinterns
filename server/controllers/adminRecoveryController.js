// src/controllers/adminRecoveryController.js
// One-time admin credential recovery, for when nobody knows an admin login.
//
// Off by default. It only works while ADMIN_RECOVERY_SECRET (32+ characters) is
// set in the server environment, the caller sends that secret in the
// X-Recovery-Secret header, and recovery has not been used before. After one
// successful reset a flag in the database disables it permanently.
// Responses and logs never include secrets, passwords or password hashes.
import crypto from "crypto";
import mongoose from "mongoose";
import Admin from "../models/adminModel.js";
import SystemFlag from "../models/systemFlagModel.js";

const FLAG_ID = "admin_recovery";
const MIN_SECRET_LENGTH = 32;
const MIN_PASSWORD_LENGTH = 10;
const MAX_FAILED_ATTEMPTS = 5;     // per server process; restart to reset
const STALE_LOCK_MS = 10 * 60 * 1000;

let failedAttempts = 0;

const recoveryEmail = () =>
  String(process.env.ADMIN_RECOVERY_EMAIL || "admin@gmail.com").trim().toLowerCase();

const isConfigured = () => String(process.env.ADMIN_RECOVERY_SECRET || "").length >= MIN_SECRET_LENGTH;

// Hash both sides so the comparison is constant-time regardless of length
const secretMatches = (provided) => {
  const a = crypto.createHash("sha256").update(String(provided || "")).digest();
  const b = crypto.createHash("sha256").update(String(process.env.ADMIN_RECOVERY_SECRET)).digest();
  return crypto.timingSafeEqual(a, b);
};

const maskEmail = (email = "") => {
  const [user, domain = ""] = String(email).split("@");
  const [host, ...tld] = domain.split(".");
  const m = (s) => (s ? `${s[0]}${"*".repeat(Math.max(1, Math.min(s.length - 1, 6)))}` : "");
  return `${m(user)}@${m(host)}${tld.length ? "." + tld.join(".") : ""}`;
};

// Shared checks. Returns true when the request may proceed; otherwise it has
// already responded. A disabled endpoint answers 404, as if it did not exist.
const guard = async (req, res) => {
  if (!isConfigured()) {
    res.status(404).json({ success: false, message: "Not found" });
    return false;
  }
  const flag = await SystemFlag.findById(FLAG_ID).lean();
  if (flag?.status === "used") {
    res.status(404).json({ success: false, message: "Not found" });
    return false;
  }
  if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
    res.status(429).json({
      success: false,
      message: "Recovery is locked after too many failed attempts. Restart the service to try again."
    });
    return false;
  }
  if (!secretMatches(req.get("x-recovery-secret"))) {
    failedAttempts += 1;
    console.warn(`[admin-recovery] Rejected attempt (${failedAttempts}/${MAX_FAILED_ATTEMPTS})`);
    res.status(401).json({ success: false, message: "Invalid recovery secret" });
    return false;
  }
  return true;
};

/**
 * @route  GET /api/admin/recovery/status
 * @access X-Recovery-Secret header
 * Read-only: how many admins exist, with masked emails, so you can pick a target.
 */
export const recoveryStatus = async (req, res) => {
  if (!(await guard(req, res))) return;
  const admins = await Admin.find({}).select("_id email createdAt").sort({ createdAt: 1 }).lean();
  const target = recoveryEmail();
  res.json({
    success: true,
    adminCount: admins.length,
    admins: admins.map((a) => ({ id: String(a._id), email: maskEmail(a.email), createdAt: a.createdAt })),
    targetEmail: target,
    targetEmailAlreadyExists: admins.some((a) => a.email === target),
    note:
      admins.length > 1
        ? "More than one admin exists: pass adminId in the reset request to choose which one to reset."
        : undefined
  });
};

/**
 * @route  POST /api/admin/recovery/reset
 * @access X-Recovery-Secret header
 * Body:  { password, adminId? }
 * Resets one existing admin to the recovery email + the given password, or
 * creates the first admin if none exist. Never creates a second admin.
 */
export const recoveryReset = async (req, res) => {
  if (!(await guard(req, res))) return;

  const email = recoveryEmail();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const { adminId } = req.body || {};

  if (password.length < MIN_PASSWORD_LENGTH || password.length > 128) {
    return res.status(400).json({
      success: false,
      message: `Password must be ${MIN_PASSWORD_LENGTH}–128 characters`
    });
  }
  if (password.trim().toLowerCase() === email) {
    return res.status(400).json({ success: false, message: "Password must not be the same as the email" });
  }
  if (adminId !== undefined && !mongoose.Types.ObjectId.isValid(adminId)) {
    return res.status(400).json({ success: false, message: "Invalid adminId" });
  }

  // Claim a lock so two concurrent requests can't both run the reset
  try {
    await SystemFlag.create({ _id: FLAG_ID, status: "in_progress" });
  } catch (err) {
    if (err.code !== 11000) throw err;
    const existing = await SystemFlag.findById(FLAG_ID).lean();
    if (existing?.status === "used") return res.status(404).json({ success: false, message: "Not found" });
    // A previous attempt crashed mid-way: take over its lock once it is stale
    const stale = await SystemFlag.findOneAndUpdate(
      { _id: FLAG_ID, status: "in_progress", updatedAt: { $lt: new Date(Date.now() - STALE_LOCK_MS) } },
      { $set: { status: "in_progress" } },
      { new: true }
    );
    if (!stale) {
      return res.status(409).json({ success: false, message: "A recovery is already in progress. Try again in a few minutes." });
    }
  }

  const releaseLock = () => SystemFlag.deleteOne({ _id: FLAG_ID, status: "in_progress" });

  try {
    const admins = await Admin.find({}).select("_id email").lean();
    let targetId = null;

    if (adminId) {
      if (!admins.some((a) => String(a._id) === String(adminId))) {
        await releaseLock();
        return res.status(404).json({ success: false, message: "No admin with that adminId" });
      }
      targetId = String(adminId);
    } else if (admins.some((a) => a.email === email)) {
      targetId = String(admins.find((a) => a.email === email)._id);
    } else if (admins.length === 1) {
      targetId = String(admins[0]._id);
    } else if (admins.length > 1) {
      await releaseLock();
      return res.status(409).json({
        success: false,
        message: `${admins.length} admins exist. Call /recovery/status and pass the adminId to reset.`,
        adminCount: admins.length
      });
    }

    // The recovery email must not belong to a different admin
    if (targetId && admins.some((a) => a.email === email && String(a._id) !== targetId)) {
      await releaseLock();
      return res.status(409).json({ success: false, message: "The recovery email belongs to a different admin" });
    }

    let admin;
    let action;
    if (targetId) {
      admin = await Admin.findById(targetId);
      admin.email = email;
      admin.password = password; // hashed by the model's pre-save hook
      admin.passwordChangedAt = new Date(); // signs out existing sessions
      await admin.save();
      action = "updated";
    } else {
      admin = await Admin.create({ email, password, passwordChangedAt: new Date() });
      action = "created";
    }

    await SystemFlag.updateOne(
      { _id: FLAG_ID },
      { $set: { status: "used", usedAt: new Date(), adminId: admin._id } }
    );

    console.info(`[admin-recovery] Admin ${admin._id} ${action}. Recovery is now permanently disabled.`);
    return res.json({
      success: true,
      action,
      adminId: String(admin._id),
      email,
      message: "Admin credentials reset. Recovery is now disabled — remove ADMIN_RECOVERY_SECRET from the environment."
    });
  } catch (err) {
    await releaseLock().catch(() => {});
    // Log only the message: the request body holds the new password
    console.error("[admin-recovery] Reset failed:", err.message);
    return res.status(500).json({ success: false, message: "Recovery failed. Check the server logs, then try again." });
  }
};
