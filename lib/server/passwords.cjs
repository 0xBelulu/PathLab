const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { passwordMinLength, passwordMaxLength } = require("../password-policy.cjs");

const digestBytes = 32;
const parameters = { N: 16_384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 };
const scheme = `scrypt:${parameters.N}:${parameters.r}:${parameters.p}:`;
const common = new Set([
  "password", "password1", "password123", "passw0rd", "12345678", "123456789", "1234567890",
  "87654321", "qwertyui", "qwerty123", "qwertyuiop", "asdfghjkl", "1q2w3e4r", "abcd1234",
  "admin123", "iloveyou", "letmein123", "11112222", "12341234", "pathlab123",
  "passwordpassword", "password123456789", "123456789012345", "1234567890123456",
  "qwertyuiopasdfgh", "qwertyuiopasdfghjkl", "iloveyouiloveyou", "pathlabpathlabpathlab",
]);

function normalizeUsername(value) {
  if (typeof value !== "string") return;
  const username = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{2,31}$/.test(username) ? username : undefined;
}

function normalizePassword(value) {
  if (typeof value !== "string" || value.length > passwordMaxLength * 2) return;
  const normalized = value.normalize("NFC");
  const length = [...normalized].length;
  return length >= passwordMinLength && length <= passwordMaxLength ? normalized : undefined;
}

function isCommonPassword(password, username) {
  const folded = password.toLowerCase();
  return common.has(folded) || /^(.)\1+$/su.test(password) || folded === username;
}

/** @returns {Promise<Buffer>} */
function derive(password, salt) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, digestBytes, parameters, (error, digest) => {
      if (error) reject(error);
      else resolve(digest);
    });
  });
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const digest = await derive(password, salt);
  return `${scheme}${salt.toString("hex")}:${digest.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const parts = typeof stored === "string" && stored.startsWith(scheme)
    && /^([0-9a-f]{32}):([0-9a-f]{64})$/.exec(stored.slice(scheme.length));
  const digest = await derive(password, Buffer.from(parts ? parts[1] : "0".repeat(32), "hex"));
  const expected = Buffer.from(parts ? parts[2] : "0".repeat(64), "hex");
  return timingSafeEqual(digest, expected) && Boolean(parts);
}

exports.normalizeUsername = normalizeUsername;
exports.normalizePassword = normalizePassword;
exports.isCommonPassword = isCommonPassword;
exports.hashPassword = hashPassword;
exports.verifyPassword = verifyPassword;
