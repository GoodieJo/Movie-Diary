import { requireSession, privateApiJson } from "@/lib/auth-guard";
import { NextRequest } from "next/server";
import {getDb} from "@/lib/db-adapter";
import {MutationError,positiveId} from "@/lib/mutations";
import {attachEntryPhoto,boundedForm,uploadImage} from "@/lib/uploads";

export async function POST(request:NextRequest){
  const db=await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

 if(!db)return privateApiJson({error:"Database not available"},{status:503});
 try{
  const form=await boundedForm(request),rawEntry=form.get("entry_id"),entryId=rawEntry===null?null:positiveId(rawEntry),label=form.get("label"),existing=form.get("existing_url");
  if(rawEntry!==null&&!entryId)throw new MutationError("Invalid entry ID.");
  if(label!==null&&(typeof label!=="string"||label.length>240))throw new MutationError("Invalid photo label.");
  if(existing!==null){
    if(typeof existing!=="string"||existing.length>2048||!entryId||form.has("file"))throw new MutationError("Choose an uploaded photo and its entry.");
    const id=await attachEntryPhoto(db,entryId,existing,label as string|null);return privateApiJson({url:existing,id});
  }
  if(entryId&&!await db.queryFirst("SELECT id FROM diary_entries WHERE id=?",[entryId]))throw new MutationError("Entry not found.",404);
  const receipt=await uploadImage(db,form,"entry");
  const id=entryId?await attachEntryPhoto(db,entryId,receipt.image_url,label as string|null):undefined;
  return privateApiJson({url:receipt.image_url,id});
 }catch(error){if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});console.error("[upload] photo was not attached");return privateApiJson({error:"Photo could not be saved. Please retry."},{status:503});}
}
