
import { NextRequest } from "next/server";
import { SESSION_COOKIE, revokeSession } from "@/lib/auth";
import { assertMutationOrigin, privateJson, sessionToken } from "@/lib/auth-guard";
import { getDb } from "@/lib/db-adapter";

export async function POST(request: NextRequest) {
  const rejected = assertMutationOrigin(request);
  if (rejected) return rejected;
  try {
    const token = sessionToken(request);
    if (token) {
      const db = await getDb();
      if (!db) return privateJson({ error: "Service unavailable; please retry signing out." }, 503);
      await revokeSession(db, token);
    }
    const response = privateJson({ success: true });
    response.cookies.set(SESSION_COOKIE, "", {
      httpOnly: true, secure: true, sameSite: "strict", maxAge: 0, path: "/",
    });
    return response;
  } catch { return privateJson({ error: "Could not sign out; please retry." }, 503); }
}
