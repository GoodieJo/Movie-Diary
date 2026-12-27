import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, isValidSession } from "@/lib/auth";

const PUBLIC_PATHS = ["/", "/api/auth/login", "/api/auth/logout", "/manifest.json", "/sw.js"];
function privateResponse(res: NextResponse) {
  res.headers.set("Cache-Control", "private, no-store, max-age=0");
  return res;
}
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const valid = await isValidSession(token).catch(() => false);
  // Allow the cover even if a signed-but-revoked token remains in a client.
  // API guards are authoritative; no private data is exposed by a shell.
  if (PUBLIC_PATHS.includes(pathname)) {
    return pathname === "/" ? privateResponse(NextResponse.next()) : NextResponse.next();
  }
  if (!valid) {
    if (pathname.startsWith("/api/")) return privateResponse(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    return privateResponse(NextResponse.redirect(new URL("/", request.url)));
  }
  return privateResponse(NextResponse.next());
}
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon-192.png|icon-512.png|placeholder-poster.svg).*)"],
};
