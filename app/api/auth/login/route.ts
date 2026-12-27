

import { NextRequest } from "next/server";
import { verifyPassword, createSession, reserveLoginAttempt, cleanupAuth, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/auth";
import { assertMutationOrigin, privateJson, readBoundedJson } from "@/lib/auth-guard";
import { trustedClientIp } from "@/lib/auth-client-ip";
import { getDb } from "@/lib/db-adapter";

export async function POST(request: NextRequest) {
  const rejected = assertMutationOrigin(request);
  if (rejected) return rejected;
  let body: unknown;
  try { body = await readBoundedJson(request, 4096); }
  catch { return privateJson({ error: "Invalid request" }, 400); }
  if (!body || typeof body !== "object" || !("password" in body) ||
      typeof body.password !== "string" || !body.password || body.password.length > 1024) {
    return privateJson({ error: "Password required" }, 400);
  }
  try {
    const db = await getDb();
    if (!db) return privateJson({ error: "Service unavailable" }, 503);
    if (!await reserveLoginAttempt(db, await trustedClientIp(request))) {
      const response = privateJson({ error: "Too many login attempts. Please try again later." }, 429);
      response.headers.set("Retry-After", "900");
      return response;
    }
    if (!await verifyPassword(body.password)) return privateJson({ error: "Incorrect password" }, 401);
    const token = await createSession(db);
    if (!token) return privateJson({ error: "Service unavailable" }, 503);
    // Best-effort removal of expired metadata; do not fail a valid login.
    await cleanupAuth(db).catch(() => {});
    const response = privateJson({ success: true });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true, secure: true, sameSite: "strict", maxAge: SESSION_MAX_AGE, path: "/",
    });
    return response;
  } catch { return privateJson({ error: "Service unavailable" }, 503); }
}
