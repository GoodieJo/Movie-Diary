import { requireSession, privateApiJson } from "@/lib/auth-guard";


import { NextRequest } from "next/server";
import { z } from "zod";
import { getDb, type DbStatement } from "@/lib/db-adapter";
import { boundedJson,dateValue,MutationError,positiveId,safeHttpUrl } from "@/lib/mutations";

const numOrUndefined = z.preprocess((v) => {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  return typeof v === "string" ? Number(v) : v;
}, z.number().int().min(1).max(100000).nullable().optional());

const ratingOrUndefined = z.preprocess((v) => {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  return typeof v === "string" ? Number(v) : v;
}, z.number().int().min(1).max(10).nullable().optional());

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const db = await getDb();
  const denied = await requireSession(_req, db); if (denied) return denied;

  const { id } = await context.params;
  
  if (!db) return privateApiJson({ error: "Database not available" }, { status: 503 });

  const entryId = positiveId(id);
  if (!entryId) return privateApiJson({ error: "Invalid id" }, { status: 400 });

  const entry = await db.queryFirst(
    `SELECT de.*, m.title, m.poster_url, m.genre, m.runtime, m.overview, m.tmdb_id, m.media_type
     FROM diary_entries de JOIN movies m ON m.id = de.movie_id WHERE de.id = ?`,
    [entryId]
  );
  if (!entry) return privateApiJson({ error: "Not found" }, { status: 404 });

  const [photos, episodes] = await Promise.all([
    db.query("SELECT * FROM photos WHERE entry_id = ?", [entryId]),
    db.query("SELECT * FROM episodes WHERE entry_id = ? ORDER BY episode_number", [entryId]),
  ]);
  return privateApiJson({ data: { ...entry, photos, episodes } });
}

const UpdateSchema = z.object({
  expected_version: z.number().int().positive().optional(),
  watched_date:       z.string().refine(dateValue).optional(),
  start_time:         z.string().max(4000).optional(),
  end_time:           z.string().max(4000).optional(),
  your_rating:        ratingOrUndefined,
  partner_rating:     ratingOrUndefined,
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
  // Movie table fields
  poster_url:         z.string().max(2048).refine(safeHttpUrl).optional(),
  genre:              z.string().max(4000).optional(),
  runtime:            numOrUndefined,
  // Series episodes — replaces all episodes for the entry and recomputes
  // watched_date/start_time/end_time from the latest one when present.
  episodes: z.array(z.object({
    watched_date: z.string().refine(dateValue),
    start_time:   z.string().max(4000).optional(),
    end_time:     z.string().max(4000).optional(),
  })).max(2000).optional(),
});

const ENTRY_FIELDS = [
  "watched_date","start_time","end_time","your_rating","partner_rating",
  "favorite_scene","favorite_character","best_quote","laugh_memory","cry_memory",
  "special_memory","mood_before","mood_after","location","snacks",
];
const MOVIE_FIELDS = ["poster_url","genre","runtime"];

export async function PUT(request: NextRequest,context:{params:Promise<{id:string}>}) {
  const db=await getDb();
  const denied = await requireSession(request, db); if (denied) return denied;

  const {id}=await context.params,entryId=positiveId(id);
  if(!entryId)return privateApiJson({error:"Invalid id"},{status:400});
  if(!db)return privateApiJson({error:"Database not available"},{status:503});
  try {
    const parsed=UpdateSchema.safeParse(await boundedJson(request,384*1024));if(!parsed.success)return privateApiJson({error:parsed.error.issues},{status:422});
    const d=parsed.data,current=await db.queryFirst<{movie_id:number;media_type:string;edit_version:number}>("SELECT de.movie_id,de.edit_version,m.media_type FROM diary_entries de JOIN movies m ON m.id=de.movie_id WHERE de.id=?",[entryId]);
    if(!current)throw new MutationError("Entry not found.",404);
    const version=d.expected_version??current.edit_version;
    if(version!==current.edit_version)throw new MutationError("This entry changed since it was opened. Reload before saving.",409);
    const episodes=d.episodes;
    if(episodes&&current.media_type==="series"&&!episodes.length)throw new MutationError("At least one episode is required for a series.",422);
    if(episodes&&episodes.length&&current.media_type!=="series")throw new MutationError("Episodes can only be saved for a series.",422);
    const entryEntries:[string,unknown][]=Object.entries(d).filter(([k,v])=>ENTRY_FIELDS.includes(k)&&v!==undefined);
    const movieEntries=Object.entries(d).filter(([k,v])=>MOVIE_FIELDS.includes(k)&&v!==undefined);
    if(!entryEntries.length&&!movieEntries.length&&!episodes)throw new MutationError("No fields to update.");
    const sorted=episodes?.length?[...episodes].sort((a,b)=>a.watched_date.localeCompare(b.watched_date)):null;
    if(sorted){const latest=sorted[sorted.length-1];for(const [key,value] of ([["watched_date",latest.watched_date],["start_time",latest.start_time||null],["end_time",latest.end_time||null]] as [string,unknown][])){const i=entryEntries.findIndex(([k])=>k===key);if(i<0)entryEntries.push([key,value]);else entryEntries[i]=[key,value];}}
    const operation=crypto.randomUUID();
    const fields=[...entryEntries.map(([k])=>k+"=?"),"edit_version=edit_version+1","last_edit_request_id=?"].join(",");
    const batch:DbStatement[]=[{sql:"UPDATE diary_entries SET "+fields+" WHERE id=? AND edit_version=? RETURNING id",params:[...entryEntries.map(([,v])=>v),operation,entryId,version]}];
    if(movieEntries.length){
      // Movie rows may be shared by multiple memories. Clone only if this entry has a shared movie and its metadata actually changed.
      const changed=movieEntries.map(([k])=>"NOT (m."+k+" IS ?)").join(" OR ");
      batch.push({sql:"INSERT INTO movies (tmdb_id,title,poster_url,genre,runtime,overview,media_type,create_request_id) SELECT m.tmdb_id,m.title,m.poster_url,m.genre,m.runtime,m.overview,m.media_type,? FROM movies m JOIN diary_entries de ON de.movie_id=m.id WHERE de.id=? AND de.last_edit_request_id=? AND (SELECT COUNT(*) FROM diary_entries WHERE movie_id=m.id)>1 AND ("+changed+")",params:[operation,entryId,operation,...movieEntries.map(([,v])=>v)]});
      batch.push({sql:"UPDATE diary_entries SET movie_id=(SELECT id FROM movies WHERE create_request_id=?) WHERE id=? AND last_edit_request_id=? AND EXISTS(SELECT 1 FROM movies WHERE create_request_id=?)",params:[operation,entryId,operation,operation]});
      batch.push({sql:"UPDATE movies SET "+movieEntries.map(([k])=>k+"=?").join(",")+" WHERE id=(SELECT movie_id FROM diary_entries WHERE id=? AND last_edit_request_id=?) AND (SELECT COUNT(*) FROM diary_entries WHERE movie_id=movies.id)=1",params:[...movieEntries.map(([,v])=>v),entryId,operation]});
    }
    if(sorted){
      batch.push({sql:"DELETE FROM episodes WHERE entry_id=? AND EXISTS (SELECT 1 FROM diary_entries WHERE id=? AND last_edit_request_id=?)",params:[entryId,entryId,operation]});
      batch.push({sql:"INSERT INTO episodes (entry_id,episode_number,watched_date,start_time,end_time) SELECT de.id,CAST(ep.key AS INTEGER)+1,json_extract(ep.value,'$.watched_date'),NULLIF(json_extract(ep.value,'$.start_time'),''),NULLIF(json_extract(ep.value,'$.end_time'),'') FROM diary_entries de CROSS JOIN json_each(?) ep WHERE de.id=? AND de.last_edit_request_id=?",params:[JSON.stringify(sorted),entryId,operation]});
    }
    const result=await db.batch(batch);
    if(!result[0].rows.length)throw new MutationError("This entry changed since it was opened. Reload before saving.",409);
    const updated=await db.queryFirst("SELECT de.*,m.title,m.poster_url,m.genre,m.runtime,m.overview,m.tmdb_id,m.media_type FROM diary_entries de JOIN movies m ON m.id=de.movie_id WHERE de.id=?",[entryId]);
    if(!updated)throw new MutationError("Entry not found.",404);
    delete updated.create_request_id;delete updated.create_request_hash;delete updated.create_completed;delete updated.last_edit_request_id;
    const updatedEpisodes=await db.query("SELECT * FROM episodes WHERE entry_id=? ORDER BY episode_number",[entryId]);
    return privateApiJson({data:{...updated,episodes:updatedEpisodes}});
  }catch(error){if(error instanceof MutationError)return privateApiJson({error:error.message},{status:error.status});console.error("[PUT /api/entries] save failed");return privateApiJson({error:"Could not save changes. Please retry."},{status:500});}
}
export async function DELETE(_req:NextRequest,context:{params:Promise<{id:string}>}) {
  const db=await getDb();
  const denied = await requireSession(_req, db); if (denied) return denied;

  const {id}=await context.params,entryId=positiveId(id);
  if(!entryId)return privateApiJson({error:"Invalid id"},{status:400});
  if(!db)return privateApiJson({error:"Database not available"},{status:503});
  try {
    const result=await db.batch([{sql:"DELETE FROM photos WHERE entry_id=?",params:[entryId]},{sql:"DELETE FROM episodes WHERE entry_id=?",params:[entryId]},{sql:"DELETE FROM diary_entries WHERE id=? RETURNING id",params:[entryId]}]);
    if(!result[2].rows.length)return privateApiJson({error:"Entry not found"},{status:404});
    return privateApiJson({success:true});
  }catch{return privateApiJson({error:"Entry could not be deleted."},{status:500});}
}
