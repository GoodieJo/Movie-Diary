import { requireSession, privateApiJson } from "@/lib/auth-guard";


import { NextRequest } from "next/server";
import { getDb } from "@/lib/db-adapter";
import {positiveId} from "@/lib/mutations";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const db = await getDb();
  const denied = await requireSession(_req, db); if (denied) return denied;

  const { id } = await context.params;
  
  if (!db) return privateApiJson({ error: "Database not available" }, { status: 503 });

  const photoId = positiveId(id);
  if (!photoId) return privateApiJson({ error: "Invalid id" }, { status: 400 });

  const removed=await db.queryFirst("DELETE FROM photos WHERE id = ? RETURNING id", [photoId]);
  if(!removed)return privateApiJson({error:"Not found"},{status:404});
  return privateApiJson({ success: true });
}