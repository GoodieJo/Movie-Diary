import { requireSession, privateApiJson } from "@/lib/auth-guard";
import { NextRequest } from "next/server";
import { z } from "zod";
import { getDb, type DbStatement } from "@/lib/db-adapter";
import { boundedJson, dateValue, MutationError, requestHash, requestId, positiveId, safeHttpUrl } from "@/lib/mutations";
import { sendPush } from "@/lib/push";



const optionalTime=z.string().refine(v=>v===""||/^([01]\d|2[0-3]):[0-5]\d$/.test(v),"Choose a valid time").optional();
const EpisodeSchema = z.object({
  watched_date: z.string().refine(dateValue,"Choose a valid date"),
  start_time: optionalTime,
  end_time: optionalTime,
});

const EntrySchema = z.object({
  request_id: z.string().optional(),
  photo_urls: z.array(z.string().max(2048)).max(6).default([]),
  wishlist_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  added_by:      z.enum(["1", "2"]).default("1"),
  tmdb_id:       z.preprocess((v) => (v === null || v === "" ? undefined : v), z.number().int().positive().max(1000000000).optional()),
  title:              z.string().trim().min(1).max(240),
  poster_url:         z.string().max(2048).refine(safeHttpUrl,"Use an HTTPS poster URL").optional(),
  genre:              z.string().max(4000).optional(),
  runtime:       z.preprocess((v) => (v === null || v === "" ? undefined : v), z.number().int().min(1).max(100000).optional()),
  overview:           z.string().max(4000).optional(),
  media_type:         z.enum(["movie", "series"]).default("movie"),
  watched_date:       z.string().refine(dateValue,"Choose a valid date").optional(),
  start_time:         optionalTime,
  end_time:           optionalTime,
  episodes:           z.array(EpisodeSchema).max(2000).optional(),
  your_rating:   z.preprocess((v) => (v === null || v === "" ? undefined : v), z.number().int().min(1).max(10).optional()),
  partner_rating:z.preprocess((v) => (v === null || v === "" ? undefined : v), z.number().int().min(1).max(10).optional()),
  favorite_scene:     z.string().max(4000).optional(),
  favorite_character: z.string().max(4000).optional(),
  best_quote:         z.string().max(4000).optional(),
  laugh_memory:       z.string().max(4000).optional(),
  cry_memory:         z.string().max(4000).optional(),
  special_memory:     z.string().max(4000).optional(),
  mood_before:        z.string().max(4000).optional(),
  mood_after:         z.string().max(4000).optional(),
  location:           z.string().max(4000).optional(),
  snacks:             z.string().max(4000).optional(),
});

export async function GET(request: NextRequest) {
  const db = await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

  
  if (!db) {
    return privateApiJson({ error: "Database unavailable" }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const search = (searchParams.get("search") ?? "").trim().slice(0,160);
  const genre  = (searchParams.get("genre") ?? "").slice(0,100);
  const year   = searchParams.get("year")   ?? "";
  const sort   = searchParams.get("sort")   ?? "newest";
  const page = Math.min(100_000, Math.max(1, Number.parseInt(searchParams.get("page") ?? "1",10) || 1));
  const limit = Math.min(50, Math.max(1, Number.parseInt(searchParams.get("limit") ?? "20",10) || 20));
  const summary = searchParams.get("summary") === "1";
  if (searchParams.get("yearsOnly") === "1") {
    const rows = await db.query<{ year: string; cnt: number }>("SELECT substr(watched_date,1,4) year, COUNT(*) cnt FROM diary_entries GROUP BY year ORDER BY year DESC");
    return privateApiJson({ years: rows.map(r => ({ year: r.year, count: Number(r.cnt) })) });
  }
  const offset = (page - 1) * limit;

  const conditions: string[] = ["1=1"];
  const params: unknown[]    = [];

  if (search) { conditions.push("m.title LIKE ?"); params.push(`%${search}%`); }
  if (genre)  { conditions.push("m.genre = ?");    params.push(genre); }
  if (year) { if (!/^\d{4}$/.test(year)) return privateApiJson({ error: "Invalid year" }, { status: 400 }); conditions.push("de.watched_date >= ? AND de.watched_date < ?"); params.push(year+"-01-01",String(Number(year)+1)+"-01-01"); }

  const where = conditions.join(" AND ");
  const orderMap: Record<string, string> = {
    newest:        "de.watched_date DESC, de.id DESC",
    oldest:        "de.watched_date ASC, de.id ASC",
    highest_rated: "(COALESCE(de.your_rating,0) + COALESCE(de.partner_rating,0)) * 1.0 / NULLIF((de.your_rating IS NOT NULL)+(de.partner_rating IS NOT NULL),0) DESC, de.id DESC",
  };
  const order = Object.prototype.hasOwnProperty.call(orderMap,sort) ? orderMap[sort] : orderMap.newest;
  const projection = summary ? "de.id,de.watched_date,de.your_rating,de.partner_rating,m.title,m.poster_url,m.media_type" : "de.id,de.movie_id,de.watched_date,de.start_time,de.end_time,de.your_rating,de.partner_rating,de.favorite_scene,de.favorite_character,de.best_quote,de.laugh_memory,de.cry_memory,de.special_memory,de.mood_before,de.mood_after,de.location,de.snacks,de.added_by,de.created_at,m.title,m.poster_url,m.genre,m.runtime,m.overview,m.tmdb_id,m.media_type";

  const [entries, countRow] = await Promise.all([
    db.query(
      `SELECT ${projection}
       FROM diary_entries de JOIN movies m ON m.id = de.movie_id
       WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    ),
    db.queryFirst<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM diary_entries de JOIN movies m ON m.id = de.movie_id WHERE ${where}`,
      params
    ),
  ]);

  if (!summary && entries.length > 0) {
    const ids = entries.map(e => e.id as number);
    // D1 caps bound parameters per query (100), so look up related rows in chunks
    const photos: Awaited<ReturnType<typeof db.query>> = [];
    const episodes: Awaited<ReturnType<typeof db.query>> = [];
    for (let i = 0; i < ids.length; i += 90) {
      const chunk = ids.slice(i, i + 90);
      const placeholders = chunk.map(() => "?").join(",");
      const [p, ep] = await Promise.all([
        db.query(`SELECT * FROM photos WHERE entry_id IN (${placeholders})`, chunk),
        db.query(`SELECT * FROM episodes WHERE entry_id IN (${placeholders}) ORDER BY episode_number`, chunk),
      ]);
      photos.push(...p);
      episodes.push(...ep);
    }
    const photoMap: Record<number, unknown[]> = {};
    for (const p of photos) {
      const eid = p.entry_id as number;
      if (!photoMap[eid]) photoMap[eid] = [];
      photoMap[eid].push(p);
    }
    const episodeMap: Record<number, unknown[]> = {};
    for (const ep of episodes) {
      const eid = ep.entry_id as number;
      if (!episodeMap[eid]) episodeMap[eid] = [];
      episodeMap[eid].push(ep);
    }
    for (const e of entries) {
      (e as Record<string, unknown>).photos = photoMap[e.id as number] ?? [];
      (e as Record<string, unknown>).episodes = episodeMap[e.id as number] ?? [];
    }
  }

  // Optional: per-year totals (newest first) for the timeline's year pager
  let years: { year: string; count: number }[] | undefined;
  if (searchParams.get("withYears")) {
    const yearRows = await db.query<{ year: string; cnt: number }>(
      "SELECT substr(watched_date,1,4) as year, COUNT(*) as cnt FROM diary_entries GROUP BY year ORDER BY year DESC"
    );
    years = yearRows.map(r => ({ year: String(r.year), count: Number(r.cnt) }));
  }

  return privateApiJson({
    items: entries,
    total: countRow?.cnt ?? 0,
    page,
    pageSize: limit,
    ...(years ? { years } : {}),
  });
}

export async function POST(request: NextRequest) {
  const db = await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

  
  if (!db) return privateApiJson({ error: "Database not available" }, { status: 503 });
  try {
    const parsed=EntrySchema.safeParse(await boundedJson(request,384*1024));
    if(!parsed.success)return privateApiJson({error:parsed.error.issues},{status:422});
    const d=parsed.data;
    const token=requestId(d.request_id), hash=await requestHash({...d,request_id:undefined});
    const isSeries=d.media_type==="series";
    if(isSeries&&(!d.episodes||d.episodes.length===0))throw new MutationError("At least one episode is required for a series",422);
    if(!isSeries&&!d.watched_date)throw new MutationError("Watched date is required",422);
    const sorted=isSeries?[...d.episodes!].sort((a,b)=>a.watched_date.localeCompare(b.watched_date)):[];
    const latest=sorted[sorted.length-1];
    const summaryDate=isSeries?latest.watched_date:d.watched_date!;
    const summaryStart=(isSeries?latest.start_time:d.start_time)||null;
    const summaryEnd=(isSeries?latest.end_time:d.end_time)||null;
    const urls=[...new Set(d.photo_urls)];
    if(urls.length!==d.photo_urls.length)throw new MutationError("Duplicate photo selection.",422);
    // Only immutable upload receipts created after a successful server upload are accepted.
    if(urls.length){
      const receipts=await db.query("SELECT image_url FROM uploaded_images WHERE purpose='entry' AND image_url IN ("+urls.map(()=>"?").join(",")+")",urls);
      if(receipts.length!==urls.length)throw new MutationError("One or more photos have not been uploaded. Retry them before saving.",422);
    }
    const batch:DbStatement[]=[
      {sql:"INSERT INTO movies (tmdb_id,title,poster_url,genre,runtime,overview,media_type,create_request_id) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM diary_entries WHERE create_request_id=?) AND NOT EXISTS (SELECT 1 FROM movies WHERE tmdb_id=? AND media_type=?) ON CONFLICT DO NOTHING",params:[d.tmdb_id??null,d.title,d.poster_url??null,d.genre??null,d.runtime??null,d.overview??null,d.media_type,token,token,d.tmdb_id??null,d.media_type]},
      {sql:"INSERT INTO diary_entries (movie_id,watched_date,start_time,end_time,your_rating,partner_rating,favorite_scene,favorite_character,best_quote,laugh_memory,cry_memory,special_memory,mood_before,mood_after,location,snacks,added_by,create_request_id,create_request_hash,create_completed) SELECT COALESCE((SELECT id FROM movies WHERE create_request_id=?),(SELECT id FROM movies WHERE tmdb_id=? AND media_type=? ORDER BY id LIMIT 1)),?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0 WHERE NOT EXISTS (SELECT 1 FROM diary_entries WHERE create_request_id=?) RETURNING id",
       params:[token,d.tmdb_id??null,d.media_type,summaryDate,summaryStart,summaryEnd,d.your_rating??null,d.partner_rating??null,d.favorite_scene??null,d.favorite_character??null,d.best_quote??null,d.laugh_memory??null,d.cry_memory??null,d.special_memory??null,d.mood_before??null,d.mood_after??null,d.location??"Home",d.snacks??null,d.added_by,token,hash,token]},
    ];
    // Every following insert is scoped to the same token, exact payload hash and newly saved entry.
    // A bounded validated episode array is one SQLite statement and parameter, not one
    // statement per episode. Large existing series remain editable within D1 batch limits.
    if(sorted.length)batch.push({sql:"INSERT INTO episodes (entry_id,episode_number,watched_date,start_time,end_time) SELECT de.id,CAST(ep.key AS INTEGER)+1,json_extract(ep.value,'$.watched_date'),NULLIF(json_extract(ep.value,'$.start_time'),''),NULLIF(json_extract(ep.value,'$.end_time'),'') FROM diary_entries de CROSS JOIN json_each(?) ep WHERE de.create_request_id=? AND de.create_request_hash=? AND de.create_completed=0 AND NOT EXISTS (SELECT 1 FROM episodes WHERE entry_id=de.id AND episode_number=CAST(ep.key AS INTEGER)+1)",params:[JSON.stringify(sorted),token,hash]});
    urls.forEach(url=>batch.push({sql:"INSERT INTO photos (entry_id,url) SELECT de.id,u.image_url FROM diary_entries de JOIN uploaded_images u ON u.image_url=? AND u.purpose='entry' WHERE de.create_request_id=? AND de.create_request_hash=? AND de.create_completed=0 AND NOT EXISTS (SELECT 1 FROM photos WHERE entry_id=de.id AND url=u.image_url)",params:[url,token,hash]}));
    if(d.wishlist_id)batch.push({sql:"DELETE FROM wishlist WHERE id=? AND EXISTS (SELECT 1 FROM diary_entries WHERE create_request_id=? AND create_request_hash=? AND create_completed=0)",params:[d.wishlist_id,token,hash]});
    batch.push({sql:"UPDATE diary_entries SET create_completed=1 WHERE create_request_id=? AND create_request_hash=? AND create_completed=0",params:[token,hash]});
    const result=await db.batch(batch);
    const created=result[1].rows.length>0;
    const entryRow=await db.queryFirst<{id:number;create_request_hash:string}>("SELECT id,create_request_hash FROM diary_entries WHERE create_request_id=?",[token]);
    if(!entryRow||entryRow.create_request_hash!==hash)throw new MutationError("This request identifier was already used for different details. Start a new save.",409);
    const entry=await db.queryFirst("SELECT de.*,m.title,m.poster_url,m.genre,m.runtime,m.overview,m.tmdb_id,m.media_type FROM diary_entries de JOIN movies m ON m.id=de.movie_id WHERE de.id=?",[entryRow.id]);
    if(!entry)throw new MutationError("The saved entry could not be loaded. Retry the same request.",503);
    delete entry.create_request_id;delete entry.create_request_hash;delete entry.create_completed;
    const [photos,episodes]=await Promise.all([db.query("SELECT * FROM photos WHERE entry_id=?",[entryRow.id]),db.query("SELECT * FROM episodes WHERE entry_id=? ORDER BY episode_number",[entryRow.id])]);
    if(created)await sendPush(d.added_by,{title:"New diary entry",body:d.title+" was just added to your diary.",url:"/entries/"+entryRow.id}).catch(()=>{});
    return privateApiJson({data:{...entry,photos,episodes}},{status:created?201:200});
  }catch(error){
    if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});
    console.error("[POST /api/entries] save failed");return privateApiJson({error:"Could not save the entry. Retry the same request."},{status:500});
  }
}
