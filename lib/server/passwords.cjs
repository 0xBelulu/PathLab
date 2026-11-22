const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");

const digestBytes = 32;
const parameters = { N: 16_384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 };
const scheme = `scrypt:${parameters.N}:${parameters.r}:${parameters.p}:`;
const common = new Set([
  "passwordpassword", "password123456789", "123456789012345", "1234567890123456",
  "qwertyuiopasdfgh", "qwertyuiopasdfghjkl", "iloveyouiloveyou", "pathlabpathlabpathlab",
]);

function normalizeUsername(value) {
  if (typeof value !== "string") return;
  const username = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{2,31}$/.test(username) ? username : undefined;
}

function normalizePassword(value) {
  if (typeof value !== "string" || value.length > 256) return;
  const normalized = value.normalize("NFC");
  const length = [...normalized].length;
  return length >= 15 && length <= 128 ? normalized : undefined;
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
