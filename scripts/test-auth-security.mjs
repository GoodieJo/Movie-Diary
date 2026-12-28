/** Offline, synthetic auth/security regression checks. No real credentials, network, or diary data. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

function moduleUrl(file, imports = {}) {
  const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const rewritten = js.replace(/(["'])([^"']+)\1/g, (full, quote, name) => imports[name] ? quote + imports[name] + quote : full);
  return "data:text/javascript;base64," + Buffer.from(rewritten).toString("base64");
}
const authUrl = moduleUrl("lib/auth.ts");
const auth = await import(authUrl);
const pushUrl = moduleUrl("lib/push-validation.ts");
const push = await import(pushUrl);
// Exactly the existing stored-password format, but independent random synthetic salt.
const salt = randomBytes(16).toString("hex");
process.env.DIARY_PASSWORD_HASH = "100000:" + salt + ":" + pbkdf2Sync("offline-test-only", Buffer.from(salt, "hex"), 100000, 32, "sha256").toString("hex");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(new URL("../database/migrations/0008_auth_sessions.sql", import.meta.url), "utf8"));
const db = {
  queryFirst: async (sql, params = []) => raw.prepare(sql).get(...params) ?? null,
  execute: async (sql, params = []) => { raw.prepare(sql).run(...params); },
};

assert(await auth.verifyPassword("offline-test-only"));
assert(!await auth.verifyPassword("wrong"));
assert(!await auth.verifyPassword("x".repeat(1025)));
assert(!await auth.isValidSession("a".repeat(64))); // old deterministic token
const a = await auth.createSession(db), b = await auth.createSession(db);
assert(a && b && a !== b);
assert(await auth.isValidSession(a));
assert(await auth.isActiveSession(db, a));
assert(await auth.isActiveSession(db, b));
assert(!await auth.isActiveSession(db, a.slice(0, -1) + (a.endsWith("0") ? "1" : "0")));
await auth.revokeSession(db, a);
assert(!await auth.isActiveSession(db, a));
assert(await auth.isActiveSession(db, b)); // one device can logout without affecting another
await db.execute("UPDATE auth_sessions SET expires_at=0");
assert(!await auth.isActiveSession(db, b)); // DB expiry authoritative
await auth.cleanupAuth(db);
assert.equal(Number((await db.queryFirst("SELECT COUNT(*) AS n FROM auth_sessions")).n), 0);
const c = await auth.createSession(db);
const original = process.env.DIARY_PASSWORD_HASH;
process.env.DIARY_PASSWORD_HASH = original + "0";
assert(!await auth.isActiveSession(db, c)); // password hash rotation
process.env.DIARY_PASSWORD_HASH = original;

// Race-safe throttling under concurrent synthetic requests.
const sameIp = await Promise.all(Array.from({ length: 20 }, () => auth.reserveLoginAttempt(db, "2001:db8::1")));
assert.equal(sameIp.filter(Boolean).length, 8);
assert(!await auth.reserveLoginAttempt(db, "2001:db8::1"));
await db.execute("DELETE FROM auth_login_throttle");
const global = await Promise.all(Array.from({ length: 100 }, () => auth.reserveLoginAttempt(db, null)));
assert.equal(global.filter(Boolean).length, 60);
assert(!await auth.reserveLoginAttempt(db, null));
await db.execute("UPDATE auth_login_throttle SET window_until=0");
assert(await auth.reserveLoginAttempt(db, null));

for (const ep of [
  "https://fcm.googleapis.com/fcm/send/demo",
  "https://updates.push.services.mozilla.com/wpush/v2/demo",
  "https://web.push.apple.com/demo",
  "https://wns2.notify.windows.com/demo",
]) assert(push.isAllowedPushEndpoint(ep));
for (const ep of [
  "http://fcm.googleapis.com/fcm/send/demo",
  "https://127.0.0.1/demo",
  "https://fcm.googleapis.com.evil.invalid/fcm/send/demo",
  "https://fcm.googleapis.com@evil.invalid/fcm/send/demo",
  "https://fcm.googleapis.com:444/fcm/send/demo",
  "https://fcm.googleapis.com/other/demo",
  "https://evil.invalid/demo",
  "file:///tmp/test",
]) assert(!push.isAllowedPushEndpoint(ep));
assert(push.isPushKey(Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), 65, true));
assert(push.isPushKey(randomBytes(16).toString("base64url"), 16));
assert(!push.isPushKey("invalid", 16));
assert(!push.isPushKey(randomBytes(17).toString("base64url"), 16));
// Exercise the real route entry functions with the same in-memory adapter.
// Only DB access is injected; NextResponse and Request are actual framework/runtime implementations.
const require = createRequire(import.meta.url);
const nextServer = pathToFileURL(require.resolve("next/server")).href;
globalThis.__movieDiaryIsolatedTestDb = db;
const fakeDbUrl = "data:text/javascript," + encodeURIComponent("export async function getDb(){return globalThis.__movieDiaryIsolatedTestDb;}");
const guardUrl = moduleUrl("lib/auth-guard.ts", { "next/server": nextServer, "./auth": authUrl, "./db-adapter": fakeDbUrl });
const guard = await import(guardUrl);
const resume = await import(moduleUrl("lib/cover-session.ts", { "./auth": authUrl, "./db-adapter": fakeDbUrl }));
assert.equal(await resume.canResumeDiary(undefined), false);
assert.equal(await resume.canResumeDiary("legacy-token"), false);

const ipUrl="data:text/javascript,export async function trustedClientIp(){return null}";
const routeImports = { "@/lib/auth-client-ip":ipUrl, "next/server": nextServer, "@/lib/auth": authUrl, "@/lib/auth-guard": guardUrl, "@/lib/db-adapter": fakeDbUrl };
const login = await import(moduleUrl("app/api/auth/login/route.ts", routeImports));
const logout = await import(moduleUrl("app/api/auth/logout/route.ts", routeImports));
await db.execute("DELETE FROM auth_login_throttle");
const request = (path, body, cookie = "", origin = "https://diary.test") => new Request("https://diary.test" + path, {
  method: "POST", headers: { "content-type": "application/json", origin, cookie }, body: JSON.stringify(body),
});
assert.equal((await login.POST(request("/api/auth/login", { password: "offline-test-only" }, "", "https://other.test"))).status, 403);
assert.equal((await login.POST(request("/api/auth/login", { password: "x".repeat(5000) }))).status, 400);
assert.equal((await login.POST(request("/api/auth/login", { password: "wrong" }))).status, 401);
const response = await login.POST(request("/api/auth/login", { password: "offline-test-only" }));
assert.equal(response.status, 200);
assert.match(response.headers.get("cache-control"), /no-store/i);
const cookieHeader = response.headers.get("set-cookie");
assert.match(cookieHeader, /HttpOnly/i);
assert.match(cookieHeader, /Secure/i);
assert.match(cookieHeader, /SameSite=Strict/i);
assert.match(cookieHeader, /Max-Age=2592000/i);
const expiry = Number(cookieHeader.split(";")[0].split(".")[2]);
assert(expiry >= Math.floor(Date.now()/1000) + 2591990);
const tokenForReopen = cookieHeader.split(";")[0].split("=")[1];
assert.equal(await resume.canResumeDiary(tokenForReopen), true);
assert.equal(await resume.canResumeDiary(tokenForReopen.slice(0,-1)+(tokenForReopen.endsWith("0")?"1":"0")), false);

const cookie = cookieHeader.split(";")[0];
const dataReq = new Request("https://diary.test/api/entries", { headers: { cookie } });
assert.equal(await guard.requireSession(dataReq, db), null);
assert.equal((await guard.requireSession(request("/api/entries", {}, cookie, "https://other.test"), db)).status, 403);
assert.equal((await logout.POST(request("/api/auth/logout", {}, cookie))).status, 200);
assert.equal((await guard.requireSession(dataReq, db)).status, 401);
assert.equal(await resume.canResumeDiary(tokenForReopen), false); // do not reopen a revoked token
const freshToken = await auth.createSession(db);
assert.equal(await resume.canResumeDiary(freshToken), true);
await db.execute("UPDATE auth_sessions SET expires_at=0");
assert.equal(await resume.canResumeDiary(freshToken), false); // server expiry authoritative
const good = globalThis.__movieDiaryIsolatedTestDb;
globalThis.__movieDiaryIsolatedTestDb = null;
assert.equal(await resume.canResumeDiary(tokenForReopen), false); // fail closed when DB unavailable
globalThis.__movieDiaryIsolatedTestDb = good;

raw.exec("CREATE TABLE push_subscriptions(id TEXT PRIMARY KEY, person TEXT NOT NULL, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT)");
const zod = pathToFileURL(require.resolve("zod")).href;
const subscriptions = await import(moduleUrl("app/api/push/subscribe/route.ts", { ...routeImports, zod, "@/lib/push-validation": pushUrl }));
const loggedIn = await login.POST(request("/api/auth/login", { password: "offline-test-only" }));
const liveCookie = loggedIn.headers.get("set-cookie").split(";")[0];
const keys = { p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), auth: randomBytes(16).toString("base64url") };
assert.equal((await subscriptions.POST(request("/api/push/subscribe", { person: "1", endpoint: "https://evil.invalid/demo", keys }, liveCookie))).status, 422);
assert.equal((await subscriptions.POST(request("/api/push/subscribe", { person: "1", endpoint: "https://fcm.googleapis.com/fcm/send/unauth", keys }))).status, 401);
for (let i = 0; i < 10; i++) {
  assert.equal((await subscriptions.POST(request("/api/push/subscribe", { person: "1", endpoint: "https://fcm.googleapis.com/fcm/send/test-" + i, keys }, liveCookie))).status, 201);
}
assert.equal((await subscriptions.POST(request("/api/push/subscribe", { person: "1", endpoint: "https://fcm.googleapis.com/fcm/send/overflow", keys }, liveCookie))).status, 409);
assert.equal((await subscriptions.POST(request("/api/push/subscribe", { person: "1", endpoint: "https://fcm.googleapis.com/fcm/send/test-0", keys }, liveCookie))).status, 201);
assert.equal(Number((await db.queryFirst("SELECT COUNT(*) AS n FROM push_subscriptions")).n), 10);
delete globalThis.__movieDiaryIsolatedTestDb;
raw.close();
console.log("PASS auth/session/revocation/expiry, synthetic login concurrency, push URL and key validation");



