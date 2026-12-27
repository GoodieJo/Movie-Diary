

import { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db-adapter";
import { requireSession, privateJson, readBoundedJson } from "@/lib/auth-guard";
import { isAllowedPushEndpoint, isPushKey } from "@/lib/push-validation";

const SubscribeSchema = z.object({
  person: z.enum(["1", "2"]),
  endpoint: z.string().max(2048).refine(isAllowedPushEndpoint),
  keys: z.object({
    p256dh: z.string().refine(v => isPushKey(v, 65, true)),
    auth: z.string().refine(v => isPushKey(v, 16)),
  }),
});
export async function POST(request: NextRequest) {
  const db = await getDb();
  if (!db) return privateJson({ error: "DB unavailable" }, 503);
  const denied = await requireSession(request, db);
  if (denied) return denied;
  let body: unknown;
  try { body = await readBoundedJson(request, 4096); }
  catch { return privateJson({ error: "Invalid JSON" }, 400); }
  const parsed = SubscribeSchema.safeParse(body);
  if (!parsed.success) return privateJson({ error: "Invalid subscription" }, 422);
  const { person, endpoint, keys } = parsed.data;

  // Atomic global bound on registered devices (10 per person).
  const row = await db.queryFirst(
    "INSERT INTO push_subscriptions (id,person,endpoint,p256dh,auth) " +
    "SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM push_subscriptions WHERE person=? AND endpoint<>?) < 10 " +
    "ON CONFLICT(endpoint) DO UPDATE SET person=excluded.person,p256dh=excluded.p256dh,auth=excluded.auth RETURNING id",
    [crypto.randomUUID(), person, endpoint, keys.p256dh, keys.auth, person, endpoint]
  );
  return row ? privateJson({ success: true }, 201) : privateJson({ error: "Device limit reached" }, 409);
}
export async function DELETE(request: NextRequest) {
  const db = await getDb();
  if (!db) return privateJson({ error: "DB unavailable" }, 503);
  const denied = await requireSession(request, db);
  if (denied) return denied;
  let body: unknown;
  try { body = await readBoundedJson(request, 4096); }
  catch { return privateJson({ error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || !("endpoint" in body) || typeof body.endpoint !== "string" || body.endpoint.length > 2048) {
    return privateJson({ error: "Missing endpoint" }, 400);
  }
  await db.execute("DELETE FROM push_subscriptions WHERE endpoint = ?", [body.endpoint]);
  return privateJson({ success: true });
}
