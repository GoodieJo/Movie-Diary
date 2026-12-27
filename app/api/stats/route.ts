import { NextRequest, NextResponse } from "next/server";
import { requireSession, privateJson } from "@/lib/auth-guard";
import { getDb } from "@/lib/db-adapter";

export const dynamic = "force-dynamic";

const AVG = "(COALESCE(your_rating,0)+COALESCE(partner_rating,0))*1.0/NULLIF((your_rating IS NOT NULL)+(partner_rating IS NOT NULL),0)";
let cache: { expires: number; value: Record<string, unknown> } | undefined;
const MILESTONES = [1, 10, 25, 50, 100, 150, 200, 250];


// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function GET(_: NextRequest) {
  const db = await getDb();
  if (!db) return privateJson({ error: "Database not available" },503);

  const denied = await requireSession(_, db); if (denied) return denied;
  if (cache && cache.expires > Date.now()) return privateJson(cache.value);
  try { const value=await calculateStats(db); cache={value,expires:Date.now()+20_000}; return privateJson(value); } catch { return privateJson({ error: "Statistics unavailable" }, 503); }
}

async function calculateStats(db: NonNullable<Awaited<ReturnType<typeof getDb>>>): Promise<Record<string, unknown>> {
  const now = new Date();
  const thisYear  = now.getFullYear().toString();
  const thisMonth = `${thisYear}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  const [
    totals, duration, years,
    genreRows, monthRows, ratingsRows, longestMovie, highestRated, dateRows,
  ] = await Promise.all([
    db.queryFirst<{ cnt: number; yr: number; mo: number; avg: number; paired: number; matches: number }>(
      `SELECT COUNT(*) cnt, SUM(watched_date >= ? AND watched_date < ?) yr,
      SUM(watched_date >= ? AND watched_date < ?) mo, AVG(${AVG}) avg,
      SUM(your_rating IS NOT NULL AND partner_rating IS NOT NULL) paired,
      SUM(CASE WHEN ABS(your_rating-partner_rating) <= 1 THEN 1 ELSE 0 END) matches FROM diary_entries`,
      [thisYear+"-01-01", String(Number(thisYear)+1)+"-01-01", thisMonth+"-01", new Date(now.getFullYear(), now.getMonth()+1, 1).toLocaleDateString("sv-SE")]
    ),
    db.queryFirst<{ minutes: number }>(`SELECT COALESCE(SUM(minutes),0) minutes FROM (
      SELECT CASE WHEN time(de.start_time) IS NOT NULL AND time(de.end_time) IS NOT NULL THEN ((CAST(strftime('%H',de.end_time) AS INTEGER)*60+CAST(strftime('%M',de.end_time) AS INTEGER)-CAST(strftime('%H',de.start_time) AS INTEGER)*60-CAST(strftime('%M',de.start_time) AS INTEGER)+1440)%1440) ELSE COALESCE(m.runtime,0) END minutes
        FROM diary_entries de JOIN movies m ON m.id=de.movie_id WHERE m.media_type='movie'
      UNION ALL SELECT ((CAST(strftime('%H',ep.end_time) AS INTEGER)*60+CAST(strftime('%M',ep.end_time) AS INTEGER)-CAST(strftime('%H',ep.start_time) AS INTEGER)*60-CAST(strftime('%M',ep.start_time) AS INTEGER)+1440)%1440) minutes FROM episodes ep WHERE time(ep.start_time) IS NOT NULL AND time(ep.end_time) IS NOT NULL
    )`),
    db.query<{ year:string; cnt:number }>("SELECT substr(watched_date,1,4) year,COUNT(*) cnt FROM diary_entries GROUP BY year ORDER BY year DESC"),
    db.query<{ genre: string; cnt: number }>("SELECT m.genre, COUNT(*) as cnt FROM diary_entries de JOIN movies m ON m.id = de.movie_id WHERE m.genre IS NOT NULL GROUP BY m.genre ORDER BY cnt DESC"),
    db.query<{ month: string; cnt: number }>("SELECT strftime('%Y-%m', watched_date) as month, COUNT(*) as cnt FROM diary_entries GROUP BY month ORDER BY month DESC LIMIT 12"),
    db.query<{ stars: number; cnt: number }>(`SELECT CAST(ROUND(${AVG}) AS INTEGER) as stars, COUNT(*) as cnt FROM diary_entries WHERE your_rating IS NOT NULL OR partner_rating IS NOT NULL GROUP BY stars`),
    db.queryFirst<{ title: string; runtime: number }>("SELECT m.title, m.runtime FROM diary_entries de JOIN movies m ON m.id = de.movie_id WHERE m.runtime IS NOT NULL ORDER BY m.runtime DESC LIMIT 1"),
    db.queryFirst<{ title: string; rating: number }>(`SELECT m.title, ROUND(${AVG},1) as rating FROM diary_entries de JOIN movies m ON m.id = de.movie_id WHERE de.your_rating IS NOT NULL OR de.partner_rating IS NOT NULL ORDER BY rating DESC, de.id DESC LIMIT 1`),
    db.query<{ watched_date: string }>("SELECT watched_date FROM diary_entries ORDER BY watched_date ASC, id ASC LIMIT 250"),
  ]);

  // Date the Nth movie was watched = date milestone N was unlocked
  const milestoneDates: Record<number, string> = {};
  for (const n of MILESTONES) {
    const row = dateRows[n - 1];
    if (row) milestoneDates[n] = String(row.watched_date).slice(0, 10);
  }

  const byGenre = genreRows.map(r => ({ genre: r.genre, count: Number(r.cnt) }));

  return {
    total_movies:       Number(totals?.cnt ?? 0),
    known_hours_together: Math.round(Number(duration?.minutes ?? 0)/6)/10,
    matching_tastes: { compared: Number(totals?.paired ?? 0), within_one_point: Number(totals?.matches ?? 0) },
    by_year: years.map(r => ({year:r.year,count:Number(r.cnt)})),
    movies_this_year:   Number(totals?.yr ?? 0),
    movies_this_month:  Number(totals?.mo ?? 0),
    avg_rating:         Math.round(Number(totals?.avg ?? 0) * 10) / 10,
    most_watched_genre: byGenre[0]?.genre ?? null,
    longest_movie:      longestMovie ?? null,
    highest_rated:      highestRated ?? null,
    by_genre:           byGenre,
    by_month:           monthRows.map(r => ({ month: r.month, count: Number(r.cnt) })).reverse(),
    milestone_dates:    milestoneDates,
    ratings_distribution: ratingsRows.map(r => ({ stars: Math.round(Number(r.stars)), count: Number(r.cnt) })),
  };
}
