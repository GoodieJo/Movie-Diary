import { requireSession, privateApiJson } from "@/lib/auth-guard";


import { NextRequest } from "next/server";
import { getDb } from "@/lib/db-adapter";
import {z} from "zod";
import {boundedJson,dateValue,MutationError} from "@/lib/mutations";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const db = await getDb();
  const denied = await requireSession(_req, db); if (denied) return denied;

  const { id } = await context.params;
  
  if (!db) return privateApiJson({ error: "Database not available" }, { status: 503 });

  const photo = await db.queryFirst("SELECT * FROM album_photos WHERE id = ?", [id]);
  if (!photo) return privateApiJson({ error: "Not found" }, { status: 404 });
  return privateApiJson({ data: photo });
}

const PatchSchema=z.object({caption:z.string().max(4000).nullable().optional(),taken_date:z.string().refine(v=>v===""||dateValue(v)).nullable().optional(),favorite:z.number().int().min(0).max(1).optional()}).strict();
export async function PATCH(request:NextRequest,context:{params:Promise<{id:string}>}){
  const db=await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

 const {id}=await context.params;if(!id||id.length>128)return privateApiJson({error:"Invalid ID"},{status:400});
 if(!db)return privateApiJson({error:"Database not available"},{status:503});
 try{
  const parsed=PatchSchema.safeParse(await boundedJson(request,16384));if(!parsed.success)return privateApiJson({error:"Invalid photo details"},{status:422});
  const entries=Object.entries(parsed.data).filter(([,v])=>v!==undefined);
  if(!entries.length)throw new MutationError("No fields to update.");
  const updated=await db.queryFirst("UPDATE album_photos SET "+entries.map(([k])=>k+"=?").join(",")+" WHERE id=? RETURNING *",[...entries.map(([,v])=>v),id]);
  if(!updated)throw new MutationError("Photo not found.",404);
  return privateApiJson({data:updated});
 }catch(error){if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});return privateApiJson({error:"Photo could not be updated."},{status:500});}
}
export async function DELETE(_req:NextRequest,context:{params:Promise<{id:string}>}){
  const db=await getDb();
  const denied = await requireSession(_req, db); if (denied) return denied;

 const {id}=await context.params;if(!id||id.length>128)return privateApiJson({error:"Invalid ID"},{status:400});
 if(!db)return privateApiJson({error:"Database not available"},{status:503});
 try{
  // Legacy r2_key was accepted from clients. Preserve all objects until a separate verified-reference cleanup;
  // deleting an arbitrary or still-referenced R2 object would irreversibly lose another memory.
  const result=await db.batch([{sql:"DELETE FROM album_comments WHERE photo_id=?",params:[id]},{sql:"DELETE FROM album_photos WHERE id=? RETURNING id",params:[id]}]);
  if(!result[1].rows.length)return privateApiJson({error:"Photo not found."},{status:404});
  return privateApiJson({success:true});
 }catch{return privateApiJson({error:"Photo could not be removed."},{status:500});}
}
