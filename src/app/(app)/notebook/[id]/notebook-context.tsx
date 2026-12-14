"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Json, Tables } from "@/lib/supabase/database.types";
import type { Note } from "./note-actions";

export const SOURCE_LIST_COLUMNS =
  "id, type, title, url, status, error, summary, topics, char_count, created_at, updated_at" as const;

export type SourceItem = Pick<
  Tables<"sources">,
  "id" | "type" | "title" | "url" | "status" | "error" | "summary" | "topics" | "char_count" | "created_at" | "updated_at"
>;

export type NotebookGuide = { overview: string | null; questions: string[] };

export type ViewerState = { sourceId: string; highlight?: string } | null;

type NotebookContextValue = {
  notebookId: string;
  userId: string;
  sources: SourceItem[];
  readySources: SourceItem[];
  selectedIds: Set<string>;
  /** Ids of selected sources that are ready to be used (chat, studio). */
  activeSourceIds: string[];
  toggleSource: (id: string, selected: boolean) => void;
  setAllSelected: (selected: boolean) => void;
  refreshSources: () => Promise<void>;
  removeSourceLocally: (id: string) => void;
  guide: NotebookGuide;
  viewer: ViewerState;
  openSource: (sourceId: string, highlight?: string) => void;
  closeSource: () => void;
  notes: Note[];
  upsertNote: (note: Note) => void;
  removeNote: (id: string) => void;
};

const NotebookContext = createContext<NotebookContextValue | null>(null);

export function useNotebook(): NotebookContextValue {
  const ctx = use(NotebookContext);
  if (!ctx) throw new Error("useNotebook must be used inside <NotebookProvider>");
  return ctx;
}

const POLL_MS = 4000;

/** suggested_questions is jsonb; accept only an array of strings. */
export function toQuestions(value: Json): string[] {
  return Array.isArray(value) ? value.filter((q): q is string => typeof q === "string") : [];
}

export function NotebookProvider({
  notebookId,
  userId,
  initialSources,
  initialGuide,
  initialNotes,
  children,
}: {
  notebookId: string;
  userId: string;
  initialSources: SourceItem[];
  initialGuide: NotebookGuide;
  initialNotes: Note[];
  children: ReactNode;
}) {
  const [notes, setNotes] = useState(initialNotes);
  const [sources, setSources] = useState(initialSources);
  const [guide, setGuide] = useState(initialGuide);
  const [viewer, setViewer] = useState<ViewerState>(null);
  // New sources are selected by default; the user can deselect.
  const [deselected, setDeselected] = useState<Set<string>>(() => new Set());
  const supabase = useMemo(() => createClient(), []);
  const inFlight = useRef(false);

  const refreshSources = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const [{ data }, { data: notebook }] = await Promise.all([
        supabase
          .from("sources")
          .select(SOURCE_LIST_COLUMNS)
          .eq("notebook_id", notebookId)
          .order("created_at", { ascending: true }),
        supabase.from("notebooks").select("overview, suggested_questions").eq("id", notebookId).maybeSingle(),
      ]);
      if (data) setSources(data);
      if (notebook) setGuide({ overview: notebook.overview, questions: toQuestions(notebook.suggested_questions) });
    } finally {
      inFlight.current = false;
    }
  }, [supabase, notebookId]);

  // Realtime for instant updates…
  useEffect(() => {
    const channel = supabase
      .channel(`sources:${notebookId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sources", filter: `notebook_id=eq.${notebookId}` },
        () => void refreshSources(),
      )
      // The guide (overview + questions) is written after a source turns ready.
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "notebooks", filter: `id=eq.${notebookId}` },
        () => void refreshSources(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, notebookId, refreshSources]);

  // …plus polling while anything is processing, in case realtime is unavailable.
  const processing = sources.some((s) => s.status === "processing");
  const wasProcessing = useRef(processing);
  useEffect(() => {
    if (processing) {
      wasProcessing.current = true;
      const timer = setInterval(() => void refreshSources(), POLL_MS);
      return () => clearInterval(timer);
    }
    if (!wasProcessing.current) return;
    // Processing just finished: the guide refresh lands a few seconds later.
    wasProcessing.current = false;
    const timers = [6000, 15000].map((ms) => setTimeout(() => void refreshSources(), ms));
    return () => timers.forEach(clearTimeout);
  }, [processing, refreshSources]);

  const value = useMemo<NotebookContextValue>(() => {
    const readySources = sources.filter((s) => s.status === "ready");
    const selectedIds = new Set(sources.filter((s) => !deselected.has(s.id)).map((s) => s.id));
    return {
      notebookId,
      userId,
      sources,
      readySources,
      selectedIds,
      activeSourceIds: readySources.filter((s) => selectedIds.has(s.id)).map((s) => s.id),
      toggleSource: (id, selected) =>
        setDeselected((prev) => {
          const next = new Set(prev);
          if (selected) next.delete(id);
          else next.add(id);
          return next;
        }),
      setAllSelected: (selected) => setDeselected(selected ? new Set() : new Set(sources.map((s) => s.id))),
      refreshSources,
      removeSourceLocally: (id) => setSources((prev) => prev.filter((s) => s.id !== id)),
      guide,
      viewer,
      openSource: (sourceId, highlight) => setViewer({ sourceId, highlight }),
      closeSource: () => setViewer(null),
      notes,
      upsertNote: (note) =>
        setNotes((prev) => (prev.some((n) => n.id === note.id) ? prev.map((n) => (n.id === note.id ? note : n)) : [note, ...prev])),
      removeNote: (id) => setNotes((prev) => prev.filter((n) => n.id !== id)),
    };
  }, [notebookId, userId, sources, deselected, refreshSources, guide, viewer, notes]);

  return <NotebookContext value={value}>{children}</NotebookContext>;
}
