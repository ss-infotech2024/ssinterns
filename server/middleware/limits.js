// src/middleware/limits.js
// Rate-limit policies. All counts live in the shared store (Redis when
// REDIS_URL is set). Limits are per user/identifier where possible, so many
// students on one classroom Wi-Fi IP are not blocked together.
import jwt from "jsonwebtoken";
import { rateLimit, failureLimit, loginKey } from "../utils/rateLimit.js";

const n = (v, d) => Number(v) || d;

// --- Authentication ---------------------------------------------------------
// Per account (IP + identifier), FAILED attempts only: stops brute force on
// one login without ever limiting someone who types their password correctly
const loginPerAccount = failureLimit({
  windowMs: 15 * 60_000, max: n(process.env.LOGIN_LIMIT_PER_ACCOUNT, 10), keyPrefix: "login-acct", key: loginKey,
  message: "Too many failed login attempts for this account. Try again in 15 minutes.",
});
// Per IP: generous enough for a full classroom logging in at once
const loginPerIp = rateLimit({
  windowMs: 15 * 60_000, max: n(process.env.LOGIN_LIMIT_PER_IP, 300), keyPrefix: "login-ip",
  message: "Too many login attempts from this network. Try again shortly.",
});
export const loginLimit = [loginPerIp, loginPerAccount];

// --- General authenticated API ----------------------------------------------
// Keyed by the token's subject (cheap decode; the real verification happens
// in the auth middleware). Anonymous callers are keyed by IP.
const principal = (req) => {
  const h = req.headers.authorization || "";
  if (h.startsWith("Bearer ")) {
    const d = jwt.decode(h.slice(7));
    if (d?.id) return `u:${d.id}`;
  }
  return `ip:${req.ip}`;
};
export const apiLimit = rateLimit({
  windowMs: 60_000, max: n(process.env.API_LIMIT_PER_MIN, 600), keyPrefix: "api", key: principal,
  message: "You're sending requests too quickly. Please slow down.",
});
// Backstop against a single IP flooding with forged/rotating tokens
export const ipFloodLimit = rateLimit({
  windowMs: 60_000, max: n(process.env.IP_LIMIT_PER_MIN, 3000), keyPrefix: "ip-flood",
  message: "Too many requests from this network.",
});

// --- Public registration ----------------------------------------------------
const submitPerIp = rateLimit({
  windowMs: 15 * 60_000, max: n(process.env.REGISTRATION_RATE_LIMIT, 60), keyPrefix: "reg-ip",
  message: "Too many submissions from this network. Please try again later.",
});
const submitPerApplicant = rateLimit({
  windowMs: 60 * 60_000, max: 5, keyPrefix: "reg-who",
  key: (req) => String(req.body?.email || req.body?.phone || "").trim().toLowerCase().slice(0, 150) || null,
  message: "Too many attempts for this applicant. Please try again later.",
});
export const registrationSubmitLimit = [submitPerIp, submitPerApplicant];
export const publicReadLimit = rateLimit({ windowMs: 60_000, max: 120, keyPrefix: "form-read" });
