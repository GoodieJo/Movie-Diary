import { requireSession, privateApiJson } from "@/lib/auth-guard";
import { NextRequest } from "next/server";



export async function GET(request: NextRequest) {
  const denied = await requireSession(request); if (denied) return denied;

  const query = new URL(request.url).searchParams.get("q") ?? "";
  if (!query.trim()) return privateApiJson({ results: [] });

  const apiKey = process.env.NEXT_PUBLIC_TMDB_API_KEY ?? "";
  if (!apiKey) return privateApiJson({ results: [] });

  const url = `https://api.themoviedb.org/3/search/movie?api_key=${apiKey}&query=${encodeURIComponent(query)}&language=en-US&page=1&include_adult=false`;

  try {
    const res = await fetch(url);
    if (!res.ok) return privateApiJson({ results: [] });
    const data = await res.json() as { results?: unknown[] };
    return privateApiJson({ results: (data.results ?? []).slice(0, 8) });
  } catch {
    return privateApiJson({ results: [] });
  }
}