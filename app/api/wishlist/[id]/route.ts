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

  const itemId = positiveId(id);
  if (!itemId) return privateApiJson({ error: "Invalid id" }, { status: 400 });

  const removed=await db.queryFirst("DELETE FROM wishlist WHERE id = ? RETURNING id", [itemId]);
  if(!removed)return privateApiJson({error:"Not found"},{status:404});
  return privateApiJson({ success: true });
}
