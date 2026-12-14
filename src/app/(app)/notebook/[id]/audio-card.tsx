"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { AudioLines, ChevronDown, Loader2, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { isStuck } from "@/lib/sources";
import { createClient } from "@/lib/supabase/client";
import type { Json, JobStatus } from "@/lib/supabase/database.types";
import { generateAudioOverview, getAudioUrl } from "./audio-actions";
import { useNotebook } from "./notebook-context";

export type AudioRow = {
  status: JobStatus;
  error: string | null;
  script: Json | null;
  duration_seconds: number | null;
  updated_at: string;
} | null;

type Turn = { speaker: "A" | "B"; text: string };

function parseScript(script: Json | null): { title: string; turns: Turn[] } | null {
  if (!script || typeof script !== "object" || Array.isArray(script)) return null;
  const turns = Array.isArray(script.turns) ? (script.turns as Turn[]) : [];
  return { title: typeof script.title === "string" ? script.title : "Audio Overview", turns };
}

const POLL_MS = 5000;

export function AudioCard({ initial }: { initial: AudioRow }) {
  const { notebookId, activeSourceIds } = useNotebook();
  const supabase = useMemo(() => createClient(), []);
  const [row, setRow] = useState(initial);
  const [url, setUrl] = useState<string>();
  const [showTranscript, setShowTranscript] = useState(false);
  const [pending, startTransition] = useTransition();

  const stuck = row ? isStuck(row.status, row.updated_at) : false;
  const processing = row?.status === "processing" && !stuck;
  const failed = row?.status === "error" || stuck;
  const script = parseScript(row?.script ?? null);

  // Poll while generating.
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(async () => {
      const { data } = await supabase
        .from("audio_overviews")
        .select("status, error, script, duration_seconds, updated_at")
        .eq("notebook_id", notebookId)
        .maybeSingle();
      if (data) setRow(data);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [processing, supabase, notebookId]);

  // Fetch a signed URL whenever a (new) episode is ready.
  const readyKey = row?.status === "ready" ? row.updated_at : null;
  useEffect(() => {
    if (!readyKey) return;
    let cancelled = false;
    void getAudioUrl(notebookId).then((result) => {
      if (cancelled) return;
      if (result.ok) setUrl(result.data.url);
      else toast.error(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [readyKey, notebookId]);

  function start() {
    startTransition(async () => {
      const result = await generateAudioOverview({ notebookId, sourceIds: activeSourceIds });
      if (!result.ok) return void toast.error(result.error);
      setUrl(undefined);
      setRow((prev) => ({
        status: "processing",
        error: null,
        script: prev?.script ?? null,
        duration_seconds: prev?.duration_seconds ?? null,
        updated_at: new Date().toISOString(),
      }));
    });
  }

  const noSources = activeSourceIds.length === 0;

  return (
    <section className="mb-4 rounded-2xl border bg-gradient-to-br from-primary/5 to-transparent p-4">
      <div className="mb-2 flex items-center gap-2">
        <AudioLines className="size-4" />
        <h3 className="text-sm font-semibold">Audio Overview</h3>
      </div>

      {processing ? (
        <div className="flex items-start gap-3 text-sm text-muted-foreground" aria-live="polite">
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" />
          <p>Two AI hosts are preparing a deep-dive conversation about your sources. This takes 1–3 minutes — you can keep working.</p>
        </div>
      ) : row?.status === "ready" && !stuck ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">{script?.title ?? "Audio Overview"}</p>
          {url ? (
            <audio controls preload="metadata" src={url} className="w-full" aria-label="Audio overview player">
              Your browser does not support audio playback.
            </audio>
          ) : (
            <div className="flex h-10 items-center justify-center">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {script && script.turns.length > 0 && (
              <Button variant="ghost" size="xs" onClick={() => setShowTranscript((v) => !v)} aria-expanded={showTranscript}>
                <ChevronDown className={showTranscript ? "rotate-180" : ""} /> Transcript
              </Button>
            )}
            <Button variant="ghost" size="xs" onClick={start} disabled={pending || noSources}>
              <RotateCw /> Regenerate
            </Button>
          </div>
          {showTranscript && script && (
            <ol className="max-h-72 space-y-2 overflow-y-auto rounded-lg bg-background/70 p-3 text-xs leading-relaxed">
              {script.turns.map((t, i) => (
                <li key={i}>
                  <span className="font-semibold">{t.speaker === "A" ? "Alex" : "Sam"}:</span> {t.text}
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {failed
              ? (stuck ? "Generation timed out." : row?.error) ?? "Generation failed."
              : "Turn your sources into an engaging podcast-style conversation between two AI hosts."}
          </p>
          <Button onClick={start} disabled={pending || noSources} className="self-start">
            {pending ? <Loader2 className="animate-spin" /> : failed ? <RotateCw /> : <AudioLines />}
            {failed ? "Try again" : "Generate"}
          </Button>
          {noSources && <p className="text-xs text-muted-foreground">Select at least one ready source.</p>}
        </div>
      )}
    </section>
  );
}
