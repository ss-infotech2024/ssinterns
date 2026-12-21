// src/utils/internPassword.js
// Intern passwords use the project's existing reversible encoding so the admin
// "view password" / credential-sharing workflow keeps working. (Admins and
// employers use bcrypt.) Kept in one place so every creation path matches login.
import crypto from "crypto";

export const encryptPassword = (password) => Buffer.from(String(password)).toString("base64");

export const decryptPassword = (encryptedPassword) => {
  try {
    return Buffer.from(encryptedPassword, "base64").toString("ascii");
  } catch {
    return "Decryption Error";
  }
};

// Readable random password without look-alike characters (0/O, 1/l/I)
export const generatePassword = (length = 10) => {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(length);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
};
