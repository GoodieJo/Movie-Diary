import { requireSession, privateApiJson } from "@/lib/auth-guard";


import { NextRequest } from "next/server";
import { getDb } from "@/lib/db-adapter";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function GET(_: NextRequest) {
  const db = await getDb();
  const denied = await requireSession(_, db); if (denied) return denied;

  
  if (!db) return privateApiJson({ error: "Database not available" }, { status: 503 });

  const photo = await db.queryFirst(
    "SELECT * FROM album_photos ORDER BY RANDOM() LIMIT 1"
  );
  if (!photo) return privateApiJson({ error: "No photos yet" }, { status: 404 });
  return privateApiJson({ data: photo });
}
