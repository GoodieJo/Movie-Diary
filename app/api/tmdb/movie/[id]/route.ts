import { requireSession, privateApiJson } from "@/lib/auth-guard";
import { NextRequest } from "next/server";



export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await requireSession(_req); if (denied) return denied;

  const { id } = await context.params;
  const tmdbId = parseInt(id);
  if (isNaN(tmdbId)) return privateApiJson({ error: "Invalid id" }, { status: 400 });

  const apiKey = process.env.NEXT_PUBLIC_TMDB_API_KEY ?? "";
  if (!apiKey) return privateApiJson({ error: "No API key" }, { status: 503 });

  const url = `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${apiKey}&language=en-US`;

  try {
    const res = await fetch(url);
    if (!res.ok) return privateApiJson({ error: "Not found" }, { status: 404 });
    const data = await res.json();
    return privateApiJson({ data });
  } catch {
    return privateApiJson({ error: "Failed" }, { status: 500 });
  }
}