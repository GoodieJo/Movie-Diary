"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import type { DiaryEntry, EntryFilters } from "@/types";

interface PaginatedResult {
  items: DiaryEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export function useEntries(filters: EntryFilters, page = 1) {
  const [data, setData] = useState<PaginatedResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const active = useRef<AbortController | null>(null);
  const fetchEntries = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filters.search) params.set("search", filters.search);
      if (filters.genre)  params.set("genre",  filters.genre);
      if (filters.year)   params.set("year",   filters.year);
      params.set("sort",  filters.sort);
      params.set("page",  page.toString());
      params.set("limit", "20");

      const res = await fetch(`/api/entries?${params}`, { signal: controller.signal });
      if (!res.ok) throw new Error("Failed to fetch");
      const json = await res.json() as PaginatedResult;
      if (!controller.signal.aborted) setData(json);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [filters.search, filters.genre, filters.year, filters.sort, page]);

  useEffect(() => { fetchEntries(); return () => active.current?.abort(); }, [fetchEntries]);

  return { data, loading, error, refetch: fetchEntries };
}

export function useEntry(id: number | null) {
  const [entry, setEntry] = useState<DiaryEntry | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    const controller = new AbortController();
    fetch(`/api/entries/${id}`, { signal: controller.signal })
      .then(r => { if (!r.ok) throw new Error("Could not load entry"); return r.json() as Promise<{ data: DiaryEntry }>; })
      .then(j => { if (!controller.signal.aborted) setEntry(j.data); })
      .catch(() => { if (!controller.signal.aborted) setEntry(null); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id]);

  return { entry, loading };
}
