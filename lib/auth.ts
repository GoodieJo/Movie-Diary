import type { DbAdapter } from "./db-adapter";

export const SESSION_COOKIE = "diary_session";
export const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
const encoder = new TextEncoder();

function bufferToHex(buf: ArrayBuffer | Uint8Array): string {
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function hexToBuffer(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  return bytes;
}

export async function getPasswordHash(): Promise<string | null> {
  return process.env.DIARY_PASSWORD_HASH ?? null;
}

export async function verifyPassword(password: string): Promise<boolean> {
  const stored = await getPasswordHash();
  if (!stored || typeof password !== "string" || password.length < 1 || password.length > 1024) return false;
  const [iterStr, saltHex, expectedHex, ...extra] = stored.split(":");
  if (extra.length || !/^\d+$/.test(iterStr) || !/^[0-9a-f]{16,256}$/i.test(saltHex ?? "") ||
      (saltHex.length % 2) !== 0 || !/^[0-9a-f]{64}$/i.test(expectedHex ?? "")) return false;
  const iterations = Number(iterStr);
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > 2_000_000) return false;
  try {
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: hexToBuffer(saltHex), iterations, hash: "SHA-256" }, key, 256);
    const actual = bufferToHex(bits);
    let result = 0;
    for (let i = 0; i < actual.length; i++) result |= actual.charCodeAt(i) ^ expectedHex.toLowerCase().charCodeAt(i);
    return result === 0;
  } catch { return false; }
}

async function keyedDigest(value: string): Promise<string | null> {
  const secret = await getPasswordHash();
  if (!secret) return null;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return bufferToHex(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}
async function digestToken(token: string) {
  return bufferToHex(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
}
function nowSeconds() { return Math.floor(Date.now() / 1000); }

/** Signed random token: middleware may validate format/signature/expiry without D1.
 * All protected data handlers must additionally verify the live session row.
 * Password hash changes invalidate all prior signatures without storing passwords.
 */
export async function isValidSession(token: string | null | undefined): Promise<boolean> {
  if (!token) return false;
  const match = /^v2\.([0-9a-f]{64})\.(\d{1,12})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return false;
  const expiry = Number(match[2]);
  if (!Number.isSafeInteger(expiry) || expiry <= nowSeconds() || expiry > nowSeconds() + SESSION_MAX_AGE) return false;
  const secret = await getPasswordHash();
  if (!secret) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, hexToBuffer(match[3]), encoder.encode("movie-diary:session:v2:" + match[1] + ":" + match[2]));
}

export async function createSession(db: DbAdapter): Promise<string | null> {
  const nonce = bufferToHex(crypto.getRandomValues(new Uint8Array(32)));
  const created = nowSeconds(), expires = created + SESSION_MAX_AGE;
  const sig = await keyedDigest("movie-diary:session:v2:" + nonce + ":" + expires);
  if (!sig) return null;
  const token = "v2." + nonce + "." + expires + "." + sig;
  await db.execute("INSERT INTO auth_sessions(token_digest,expires_at,created_at) VALUES(?,?,?)", [await digestToken(token), expires, created]);
  return token;
}

export async function isActiveSession(db: DbAdapter, token: string | null | undefined): Promise<boolean> {
  if (!token || !await isValidSession(token)) return false;
  const row = await db.queryFirst("SELECT 1 AS valid FROM auth_sessions WHERE token_digest=? AND expires_at>?", [await digestToken(token), nowSeconds()]);
  return Boolean(row);
}
export async function revokeSession(db: DbAdapter, token: string | null | undefined): Promise<void> {
  if (token && await isValidSession(token)) await db.execute("DELETE FROM auth_sessions WHERE token_digest=?", [await digestToken(token)]);
}

export async function reserveLoginAttempt(db: DbAdapter, ip: string | null): Promise<boolean> {
  const now = nowSeconds();
  // Fixed bounded 15-minute windows; atomically reserve slots before password hashing.
  // Always apply a global cap, even if no trusted client IP is available.
  const reserve = async (bucket: string, limit: number) => Boolean(await db.queryFirst(
    "INSERT INTO auth_login_throttle(bucket,window_until,attempts) VALUES(?,?,1) " +
    "ON CONFLICT(bucket) DO UPDATE SET window_until=CASE WHEN window_until<=? THEN excluded.window_until ELSE window_until END, " +
    "attempts=CASE WHEN window_until<=? THEN 1 ELSE attempts+1 END " +
    "WHERE window_until<=? OR attempts<? RETURNING attempts",
    [bucket, now + 900, now, now, now, limit]));
  let bucket: string | null = null;
  if (ip) {
    bucket = await keyedDigest("movie-diary:login-ip:v1:" + ip.trim().toLowerCase());
    if (!bucket) return false;
    const blocked = await db.queryFirst("SELECT 1 AS blocked FROM auth_login_throttle WHERE bucket=? AND window_until>? AND attempts>=8", [bucket, now]);
    if (blocked) return false;
  }
  // No new IP rows after the fixed global budget has been consumed.
  if (!await reserve("global", 60)) return false;
  return bucket ? reserve(bucket, 8) : true;
}

export async function cleanupAuth(db: DbAdapter): Promise<void> {
  const now = nowSeconds();
  await db.execute("DELETE FROM auth_sessions WHERE expires_at<=?", [now]);
  await db.execute("DELETE FROM auth_login_throttle WHERE window_until<=?", [now]);
}

