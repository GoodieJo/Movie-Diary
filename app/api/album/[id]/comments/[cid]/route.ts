import { requireSession, privateApiJson } from "@/lib/auth-guard";

import { NextRequest } from "next/server";
import {getDb} from "@/lib/db-adapter";
import {boundedJson,MutationError} from "@/lib/mutations";
import {z} from "zod";
export async function PATCH(request:NextRequest,context:{params:Promise<{id:string;cid:string}>}){
  const db=await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

 const {id,cid}=await context.params;if(!id||!cid||id.length>128||cid.length>128)return privateApiJson({error:"Invalid ID"},{status:400});
 if(!db)return privateApiJson({error:"DB unavailable"},{status:503});
 try{
  const parsed=z.object({content:z.string().trim().min(1).max(4000)}).safeParse(await boundedJson(request,16384));
  if(!parsed.success)throw new MutationError("Enter a valid comment.",422);
  const updated=await db.queryFirst("UPDATE album_comments SET content=?,edited_at=datetime('now') WHERE id=? AND photo_id=? RETURNING *",[parsed.data.content,cid,id]);
  if(!updated)throw new MutationError("Comment not found.",404);
  return privateApiJson({data:updated});
 }catch(error){if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});return privateApiJson({error:"Comment could not be updated."},{status:500});}
}
export async function DELETE(_req:NextRequest,context:{params:Promise<{id:string;cid:string}>}){
  const db=await getDb();
  const denied = await requireSession(_req, db); if (denied) return denied;

 const {id,cid}=await context.params;if(!id||!cid||id.length>128||cid.length>128)return privateApiJson({error:"Invalid ID"},{status:400});
 if(!db)return privateApiJson({error:"DB unavailable"},{status:503});
 try{
  // Preserve child replies when a parent comment is removed, but never affect another photo.
  const result=await db.batch([{sql:"UPDATE album_comments SET parent_id=NULL WHERE photo_id=? AND parent_id=? AND EXISTS(SELECT 1 FROM album_comments WHERE photo_id=? AND id=?)",params:[id,cid,id,cid]},{sql:"DELETE FROM album_comments WHERE id=? AND photo_id=? RETURNING id",params:[cid,id]}]);
  if(!result[1].rows.length)return privateApiJson({error:"Comment not found."},{status:404});
  return privateApiJson({success:true});
 }catch{return privateApiJson({error:"Comment could not be removed."},{status:500});}
}
