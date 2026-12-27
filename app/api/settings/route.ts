import { requireSession, privateApiJson } from "@/lib/auth-guard";


import { NextRequest } from "next/server";
import { readBoundedJson } from "@/lib/auth-guard";
import { getDb } from "@/lib/db-adapter";

export async function GET(request: NextRequest) {
  const db = await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

  
  if (!db) return privateApiJson({ error: "DB unavailable" }, { status: 503 });

  const rows = await db.query<{ key: string; value: string }>(
    "SELECT key, value FROM settings"
  );

  const settings: Record<string, string> = {};
  for (const row of rows) settings[row.key] = row.value;

  return privateApiJson({ data: settings });
}

export async function PATCH(request: NextRequest) {
  const db = await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

  
  if (!db) return privateApiJson({ error: "DB unavailable" }, { status: 503 });

  let raw: unknown; try { raw = await readBoundedJson(request, 4096); } catch { return privateApiJson({ error: "Invalid settings" }, { status: 400 }); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return privateApiJson({ error: "Invalid settings" }, { status: 400 });
  const body = raw as Record<string, unknown>;
  const allowed = ["person1_name", "person1_emoji", "person2_name", "person2_emoji"];

  const changes = Object.entries(body).filter(([key]) => allowed.includes(key));
  if (changes.some(([,value]) => typeof value !== "string" || value.length > 100)) return privateApiJson({ error: "Invalid settings value" }, { status: 422 });
  if (changes.length) await db.batch(changes.map(([key,value]) => ({sql:"INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params:[key,value]})));

  const rows = await db.query<{ key: string; value: string }>("SELECT key, value FROM settings");
  const settings: Record<string, string> = {};
  for (const row of rows) settings[row.key] = row.value;

  return privateApiJson({ data: settings });
}