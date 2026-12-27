import { requireSession, privateApiJson } from "@/lib/auth-guard";
import { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db-adapter";
import {boundedJson,MutationError,requestId,requestHash,safeHttpUrl} from "@/lib/mutations";
import { sendPush } from "@/lib/push";



const WishlistSchema = z.object({
  request_id:z.string().optional(),
  added_by:   z.enum(["1", "2"]).default("1"),
  title:      z.string().trim().min(1).max(240),
  poster_url: z.string().max(2048).refine(safeHttpUrl).optional(),
  runtime:    z.preprocess((v) => (v === null || v === "" ? undefined : v), z.number().int().positive().max(100000).optional()),
  remark:     z.string().max(4000).optional(),
});

export async function GET(request: NextRequest) {
  const db = await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

  
  if (!db) return privateApiJson({ items: [] });

  const items = await db.query(
    "SELECT * FROM wishlist ORDER BY created_at DESC"
  );
  return privateApiJson({ items:items.map(({create_request_id,create_request_hash,...row})=>row) });
}

export async function POST(request:NextRequest){
  const db=await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

 if(!db)return privateApiJson({error:"Database not available"},{status:503});
 try{
  const parsed=WishlistSchema.safeParse(await boundedJson(request,32768));if(!parsed.success)return privateApiJson({error:parsed.error.issues},{status:422});
  const d=parsed.data,token=requestId(d.request_id),hash=await requestHash({...d,request_id:undefined});
  const inserted=await db.queryFirst("INSERT INTO wishlist(title,poster_url,runtime,remark,added_by,create_request_id,create_request_hash) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING *",[d.title,d.poster_url||null,d.runtime??null,d.remark||null,d.added_by,token,hash]);
  const item=inserted??await db.queryFirst("SELECT * FROM wishlist WHERE create_request_id=?",[token]);
  if(!item||item.create_request_hash!==hash)throw new MutationError("This request identifier was used for different details.",409);
  delete item.create_request_hash;delete item.create_request_id;
  if(inserted)await sendPush(d.added_by,{title:"New wishlist idea",body:d.title+" was added to your watch wishlist.",url:"/wishlist"}).catch(()=>{});
  return privateApiJson({data:item},{status:inserted?201:200});
 }catch(error){if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});return privateApiJson({error:"Wishlist item could not be saved. Retry the same request."},{status:500});}
}
