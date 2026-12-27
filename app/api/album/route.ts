import { requireSession, privateApiJson } from "@/lib/auth-guard";


import { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db-adapter";
import {boundedJson,dateValue,MutationError} from "@/lib/mutations";
import { sendPush } from "@/lib/push";

const CreateSchema = z.object({
  id:z.string().uuid(),image_url:z.string().min(1).max(2048),r2_key:z.string().min(1).max(256),
  caption:z.string().max(4000).nullable().optional(),taken_date:z.string().refine(v=>v===""||dateValue(v)).nullable().optional(),
  favorite:z.number().int().min(0).max(1).optional(),added_by:z.enum(["1","2"]).default("1"),
});

export async function GET(request: NextRequest) {
  const db = await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

  
  if (!db) return privateApiJson({ error: "Database not available" }, { status: 503 });

  const { searchParams } = new URL(request.url);
  const search    = (searchParams.get("search") ?? "").trim().slice(0,160);
  const sort      = searchParams.get("sort")      ?? "newest";
  const favorites = searchParams.get("favorites") === "1";
  const page      = Math.min(100000,Math.max(1,parseInt(searchParams.get("page") ?? "1",10)||1));
  const limit     = Math.min(48,Math.max(1,parseInt(searchParams.get("limit") ?? "24",10)||24));
  const offset    = (page - 1) * limit;

  const conditions: string[] = ["1=1"];
  const params: unknown[]    = [];

  if (search)    { conditions.push("caption LIKE ?"); params.push(`%${search}%`); }
  if (favorites) { conditions.push("favorite = 1"); }

  const where = conditions.join(" AND ");

  const orderMap: Record<string, string> = {
    newest:    "created_at DESC, id DESC",
    oldest:    "created_at ASC, id ASC",
    favorites: "favorite DESC, created_at DESC, id DESC",
    random:    "CASE WHEN id >= ? THEN 0 ELSE 1 END, id ASC",
  };
  const order = Object.prototype.hasOwnProperty.call(orderMap,sort) ? orderMap[sort] : orderMap.newest;
  const seed = (searchParams.get("seed") ?? "8").slice(0,36);
  const orderParams = sort === "random" ? [seed] : [];

  const [photos, countRow] = await Promise.all([
    db.query(
      `SELECT * FROM album_photos WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...params, ...orderParams, limit, offset]
    ),
    db.queryFirst<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM album_photos WHERE ${where}`,
      params
    ),
  ]);

  return privateApiJson({
    items: photos,
    total: Number(countRow?.cnt ?? 0),
    page,
    pageSize: limit,
  });
}

export async function POST(request:NextRequest){
  const db=await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

 if(!db)return privateApiJson({error:"Database not available"},{status:503});
 try{
  const parsed=CreateSchema.safeParse(await boundedJson(request));if(!parsed.success)return privateApiJson({error:parsed.error.issues},{status:422});
  const d=parsed.data;
  const receipt=await db.queryFirst("SELECT id,image_url,object_key FROM uploaded_images WHERE id=? AND purpose='album'",[d.id]);
  if(!receipt||receipt.image_url!==d.image_url||receipt.object_key!==d.r2_key)throw new MutationError("Photo does not match a successful album upload.",422);
  const inserted=await db.queryFirst("INSERT INTO album_photos(id,image_url,r2_key,caption,taken_date,favorite,added_by) SELECT id,image_url,object_key,?,?,?,? FROM uploaded_images WHERE id=? AND purpose='album' ON CONFLICT(id) DO NOTHING RETURNING *",[d.caption||null,d.taken_date||null,d.favorite??0,d.added_by,d.id]);
  const photo=inserted??await db.queryFirst("SELECT * FROM album_photos WHERE id=? AND image_url=? AND r2_key=?",[d.id,d.image_url,d.r2_key]);
  if(!photo)throw new MutationError("Photo could not be saved. Retry the same upload.",409);
  if(!inserted&&(photo.caption!==(d.caption||null)||photo.taken_date!==(d.taken_date||null)||Number(photo.favorite)!==(d.favorite??0)||photo.added_by!==d.added_by))throw new MutationError("This photo was already saved. Edit its details from the album.",409);
  if(inserted)await sendPush(d.added_by,{title:"New memory added",body:d.caption||"A new photo was added to Our Album.",url:"/album"}).catch(()=>{});
  return privateApiJson({data:photo},{status:inserted?201:200});
 }catch(error){if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});console.error("[album] save failed");return privateApiJson({error:"Photo details could not be saved. Retry the same upload."},{status:500});}
}
