// server/seed.js
// Creates or updates ONE admin account in the production database.
//
// Safety rules:
//  - Never reads server/.env. The target database must be passed explicitly in
//    PROD_MONGO_URI, so it can't silently hit the local development database.
//  - Refuses localhost URIs and the URI in server/.env.
//  - Writes only after --confirm-db=<database name> matches the database it
//    connected to. Run with --dry-run first to see that name.
//  - Never deletes anything. Upserts by email, so running it again is safe.
//  - Credentials come from environment variables, never from this file, and
//    the URI and password are never printed.
//
// Usage (PowerShell): see the instructions printed by `node seed.js --help`.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import Admin from "./models/adminModel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

const HELP = `
Seed / update the production admin account.

  Environment variables (required):
    PROD_MONGO_URI        Render's MONGO_URI (Render dashboard -> Environment)
    SEED_ADMIN_EMAIL      e.g. admin@gmail.com
    SEED_ADMIN_PASSWORD   the password to set (min 6 characters)

  Flags:
    --dry-run             connect read-only and show what would happen
    --confirm-db=<name>   required to write; must equal the connected database name
    --verify-url=<url>    after seeding, test login against this API
                          (default https://ssinternsbacknedv2.onrender.com)
    --no-verify           skip the login check
`;

if (flag("help")) {
  console.log(HELP);
  process.exit(0);
}

const fail = (msg) => {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
};

// Redact credentials from anything we print
const redact = (text, secrets) =>
  secrets.filter(Boolean).reduce((t, s) => t.split(s).join("***"), String(text));

const uri = (process.env.PROD_MONGO_URI || "").trim();
const email = (process.env.SEED_ADMIN_EMAIL || "").trim().toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD || "";
const dryRun = flag("dry-run");
const confirmDb = option("confirm-db");
const verifyUrl = (option("verify-url") || "https://ssinternsbacknedv2.onrender.com").replace(/\/$/, "");
const secrets = [uri, password];

/* ---------- validate inputs before touching any database ---------- */
if (!uri) fail("PROD_MONGO_URI is not set. Copy MONGO_URI from the Render dashboard (Environment).");
if (!/^mongodb(\+srv)?:\/\//.test(uri)) fail("PROD_MONGO_URI does not look like a MongoDB connection string.");
if (/(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(uri)) fail("PROD_MONGO_URI points at a local database. Refusing.");

// Never allow the local development connection string from server/.env
try {
  const localEnv = fs.readFileSync(path.join(__dirname, ".env"), "utf8");
  const localUris = localEnv
    .split(/\r?\n/)
    .map((l) => l.replace(/^#\s*/, "").trim())
    .filter((l) => l.startsWith("MONGO_URI="))
    .map((l) => l.slice("MONGO_URI=".length).trim());
  if (localUris.includes(uri)) {
    fail("PROD_MONGO_URI is the same as MONGO_URI in server/.env (your local development database). Refusing.");
  }
} catch {
  // no server/.env — nothing to compare against
}

if (!/^\S+@\S+\.\S+$/.test(email)) fail("SEED_ADMIN_EMAIL is missing or not a valid email.");
if (password.length < 6) fail("SEED_ADMIN_PASSWORD must be at least 6 characters (the Admin model's minimum).");
if (!dryRun && !confirmDb) fail("Pass --dry-run first, then --confirm-db=<database name> to write.");

if (password.trim().toLowerCase() === email) {
  console.warn("⚠ The password is the same as the email. Anyone who knows the email can log in — change it soon.");
}

/* ---------- connect ---------- */
try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
} catch (err) {
  fail(`Could not connect: ${redact(err.message, secrets)}`);
}

const dbName = mongoose.connection.name;
const host = mongoose.connection.host;
console.log(`Connected to database "${dbName}" on ${host}`);

try {
  if (!dryRun && confirmDb !== dbName) {
    fail(`--confirm-db="${confirmDb}" does not match the connected database "${dbName}". Nothing was changed.`);
  }

  const adminCount = await Admin.countDocuments();
  const existing = await Admin.findOne({ email }).select("+password");
  console.log(`Admins in this database: ${adminCount}`);

  let action;
  if (!existing) action = "create";
  else if (await existing.comparePassword(password)) action = "none";
  else action = "update-password";

  const plan = {
    create: `Will CREATE a new admin ${email}.`,
    "update-password": `Admin ${email} exists — will UPDATE its password (no new account).`,
    none: `Admin ${email} already has this password — nothing to change.`,
  }[action];
  console.log(plan);

  if (dryRun) {
    console.log(`\nDry run only. To apply, re-run with --confirm-db=${dbName}`);
  } else if (action === "create") {
    // Model pre-save hook hashes the password with bcrypt
    const created = await Admin.create({ email, password });
    console.log(`✔ Created admin ${created._id}`);
  } else if (action === "update-password") {
    existing.password = password; // hashed by the pre-save hook
    if (Admin.schema.path("passwordChangedAt")) existing.passwordChangedAt = new Date();
    await existing.save();
    console.log(`✔ Updated password for admin ${existing._id}`);
  }

  // Confirm what is stored is a bcrypt hash, never plain text
  if (!dryRun && action !== "none") {
    const stored = await Admin.findOne({ email }).select("+password").lean();
    if (!/^\$2[aby]\$\d{2}\$/.test(stored?.password || "")) fail("Stored password is not a bcrypt hash!");
    console.log("✔ Password stored as a bcrypt hash");
  }
} finally {
  await mongoose.disconnect();
}

/* ---------- verify through the production login API ---------- */
if (!dryRun && !flag("no-verify")) {
  try {
    const res = await fetch(`${verifyUrl}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.token && data.role === "admin") {
      console.log(`✔ Login works on ${verifyUrl} (token received, role=admin)`);
    } else {
      console.warn(
        `⚠ Login check on ${verifyUrl} failed (HTTP ${res.status}: ${data.message || "no message"}).\n` +
        "  If you seeded a different database than the one Render uses, check PROD_MONGO_URI."
      );
      process.exitCode = 2;
    }
  } catch (err) {
    console.warn(`⚠ Could not reach ${verifyUrl}: ${err.message}`);
    process.exitCode = 2;
  }
}
