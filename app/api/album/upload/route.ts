import { requireSession, privateApiJson } from "@/lib/auth-guard";
import { NextRequest } from "next/server";
import {getDb} from "@/lib/db-adapter";
import {MutationError} from "@/lib/mutations";
import {boundedForm,uploadImage} from "@/lib/uploads";

export async function POST(request:NextRequest){
  const db=await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

 if(!db)return privateApiJson({error:"Database not available"},{status:503});
 try{
  const receipt=await uploadImage(db,await boundedForm(request),"album");
  return privateApiJson({id:receipt.id,image_url:receipt.image_url,r2_key:receipt.object_key});
 }catch(error){if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});console.error("[album/upload] photo not saved");return privateApiJson({error:"Photo storage is unavailable. Please retry."},{status:503});}
}
