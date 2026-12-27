import { requireSession, privateApiJson } from "@/lib/auth-guard";


import { NextRequest } from "next/server";
import { getDb } from "@/lib/db-adapter";
import {z} from "zod";
import {boundedJson,MutationError} from "@/lib/mutations";
import { sendPush } from "@/lib/push";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const db = await getDb();
  const denied = await requireSession(_req, db); if (denied) return denied;

  const { id } = await context.params;
  
  if (!db) return privateApiJson({ error: "DB unavailable" }, { status: 503 });

  const comments = await db.query(
    `SELECT * FROM album_comments WHERE photo_id = ? ORDER BY created_at ASC`,
    [id]
  );

  return privateApiJson({ data: comments });
}

const CommentSchema=z.object({author:z.string().trim().min(1).max(80),emoji:z.string().trim().min(1).max(32),content:z.string().trim().min(1).max(4000),parent_id:z.string().max(128).nullable().optional()});
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}){
  const db=await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

 const {id}=await context.params;if(!id||id.length>128)return privateApiJson({error:"Invalid photo ID"},{status:400});
 if(!db)return privateApiJson({error:"DB unavailable"},{status:503});
 try{
  const parsed=CommentSchema.safeParse(await boundedJson(request,32768));if(!parsed.success)return privateApiJson({error:"Invalid comment fields."},{status:422});
  const d=parsed.data,commentId=crypto.randomUUID();
  // Photo and parent existence are checked in the same INSERT; another photo's parent ID cannot be attached.
  const comment=await db.queryFirst("INSERT INTO album_comments(id,photo_id,author,emoji,content,parent_id) SELECT ?,p.id,?,?,?,? FROM album_photos p WHERE p.id=? AND (? IS NULL OR EXISTS(SELECT 1 FROM album_comments WHERE id=? AND photo_id=p.id)) RETURNING *",[commentId,d.author,d.emoji,d.content,d.parent_id??null,id,d.parent_id??null,d.parent_id??null]);
  if(!comment)throw new MutationError("Photo or reply parent not found.",404);
  const person1=await db.queryFirst<{value:string}>("SELECT value FROM settings WHERE key='person1_name'");
  await sendPush(d.author===(person1?.value??"Him")?"1":"2",{title:d.emoji+" "+d.author+" commented",body:d.content,url:"/album"}).catch(()=>{});
  return privateApiJson({data:comment},{status:201});
 }catch(error){if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});return privateApiJson({error:"Comment could not be saved."},{status:500});}
}
