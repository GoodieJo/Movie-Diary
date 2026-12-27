import { NextResponse } from "next/server";
import { SESSION_COOKIE, isActiveSession } from "./auth";
import { getDb, type DbAdapter } from "./db-adapter";

export function privateJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
/** Preserve each route's status/headers while explicitly forbidding private response caching. */
export function privateApiJson(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "private, no-store, max-age=0");
  return NextResponse.json(body, { ...init, headers });
}
export function sessionToken(request: Request): string | null {
  const cookie = (request.headers.get("cookie") ?? "").split(";").find(v => v.trim().startsWith(SESSION_COOKIE + "="));
  const token = cookie?.trim().slice(SESSION_COOKIE.length + 1);
  return token || null;
}

export function assertMutationOrigin(request: Request): NextResponse | null {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return null;
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  // Browser mutations must come from the diary's own origin. CLI clients
  // without Origin are accepted; cookies remain HttpOnly + SameSite=Strict.
  if (site === "cross-site" || site === "same-site" || (origin && origin !== new URL(request.url).origin)) {
    return privateJson({ error: "Forbidden origin" }, 403);
  }
  return null;
}

export async function requireSession(request: Request, db?: DbAdapter | null): Promise<NextResponse | null> {
  const rejected = assertMutationOrigin(request);
  if (rejected) return rejected;
  const token = sessionToken(request);
  try {
    if (!token || !token.startsWith("v2.")) return privateJson({ error: "Unauthorized" }, 401);
    const adapter = db === undefined ? await getDb() : db;
    if (!adapter) return privateJson({ error: "Service unavailable" }, 503);
    return await isActiveSession(adapter, token) ? null : privateJson({ error: "Unauthorized" }, 401);
  } catch {
    return privateJson({ error: "Service unavailable" }, 503);
  }
}

/** Read bounded JSON without buffering an arbitrary-size request. */
export async function readBoundedJson(request: Request, maxBytes: number): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new Error("Invalid content type");
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) throw new Error("Request too large");
  if (!request.body) throw new Error("Missing body");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, raw = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new Error("Request too large"); }
      raw += decoder.decode(value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode());
  } finally { reader.releaseLock(); }
}


