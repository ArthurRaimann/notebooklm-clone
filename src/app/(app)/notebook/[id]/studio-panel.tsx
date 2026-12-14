"use client";

import { useState, useTransition, type ReactNode } from "react";
import {
  BookOpen,
  CalendarClock,
  FileText,
  HelpCircle,
  Loader2,
  MessageSquareQuote,
  NotebookPen,
  Plus,
  ScrollText,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { NoteKind } from "@/lib/supabase/database.types";
import { formatDate } from "@/lib/format";
import { useNotebook } from "./notebook-context";
import { generateStudioNote, type Note } from "./note-actions";
import { NoteDialog } from "./note-dialog";

type StudioKind = "study_guide" | "faq" | "briefing" | "timeline";

const GENERATORS: { kind: StudioKind; label: string; icon: typeof BookOpen }[] = [
  { kind: "study_guide", label: "Study guide", icon: BookOpen },
  { kind: "faq", label: "FAQ", icon: HelpCircle },
  { kind: "briefing", label: "Briefing doc", icon: ScrollText },
  { kind: "timeline", label: "Timeline", icon: CalendarClock },
];

const KIND_ICON: Record<NoteKind, typeof BookOpen> = {
  note: NotebookPen,
  saved_response: MessageSquareQuote,
  study_guide: BookOpen,
  faq: HelpCircle,
  briefing: ScrollText,
  timeline: CalendarClock,
};

export function StudioPanel({ audio }: { audio?: ReactNode }) {
  const { notebookId, activeSourceIds, notes, upsertNote } = useNotebook();
  const [generating, setGenerating] = useState<StudioKind | null>(null);
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState<Note | "new" | null>(null);

  function generate(kind: StudioKind) {
    setGenerating(kind);
    startTransition(async () => {
      const result = await generateStudioNote({ notebookId, kind, sourceIds: activeSourceIds });
      setGenerating(null);
      if (!result.ok) return void toast.error(result.error);
      upsertNote(result.data);
      setEditing(result.data);
    });
  }

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="font-medium">Studio</h2>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {audio}

        <section className="mb-4">
          <h3 className="mb-2 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Generate</h3>
          <div className="grid grid-cols-2 gap-2">
            {GENERATORS.map(({ kind, label, icon: Icon }) => (
              <Button
                key={kind}
                variant="outline"
                className="h-auto justify-start gap-2 rounded-xl px-3 py-2.5 text-left whitespace-normal"
                disabled={generating !== null || activeSourceIds.length === 0}
                onClick={() => generate(kind)}
              >
                {generating === kind ? <Loader2 className="animate-spin" /> : <Icon />}
                {label}
              </Button>
            ))}
          </div>
          {generating && (
            <p className="mt-2 px-1 text-xs text-muted-foreground" aria-live="polite">
              Generating from {activeSourceIds.length} {activeSourceIds.length === 1 ? "source" : "sources"} — this can take up to a minute…
            </p>
          )}
          {activeSourceIds.length === 0 && (
            <p className="mt-2 px-1 text-xs text-muted-foreground">Select at least one ready source to generate.</p>
          )}
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Notes</h3>
            <Button variant="ghost" size="xs" onClick={() => setEditing("new")}>
              <Plus /> Add note
            </Button>
          </div>
          {notes.length === 0 ? (
            <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              <FileText className="mx-auto mb-2 size-5" />
              Saved answers, generated documents and your own notes appear here.
            </div>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Notes">
              {notes.map((note) => {
                const Icon = KIND_ICON[note.kind];
                return (
                  <li key={note.id}>
                    <button
                      type="button"
                      onClick={() => setEditing(note)}
                      className="flex w-full items-start gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted"
                    >
                      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{note.title}</span>
                        <span className="line-clamp-2 text-xs text-muted-foreground">
                          {note.content.replace(/[#*_>`]/g, "").slice(0, 160) || "Empty note"}
                        </span>
                        <span className="mt-1 block text-[11px] text-muted-foreground">{formatDate(note.updated_at)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <NoteDialog note={editing} onClose={() => setEditing(null)} />
    </>
  );
}
