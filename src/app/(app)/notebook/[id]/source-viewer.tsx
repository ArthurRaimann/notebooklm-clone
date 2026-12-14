"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { SourceIcon } from "@/components/source-icon";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { createClient } from "@/lib/supabase/client";
import { useNotebook, type SourceItem } from "./notebook-context";

type Props = {
  source: SourceItem | null;
  onClose: () => void;
  /** Passage to highlight and scroll to (from a citation). */
  highlight?: string;
};

/** Renders the viewer for whatever source the notebook context wants to show. */
export function SourceViewerHost() {
  const { viewer, sources, closeSource } = useNotebook();
  const source = viewer ? (sources.find((s) => s.id === viewer.sourceId) ?? null) : null;
  return <SourceViewer source={source} highlight={viewer?.highlight} onClose={closeSource} />;
}

/** Side sheet with the AI summary, key topics and the full extracted text. */
function SourceViewer({ source, onClose, highlight }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [content, setContent] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    void supabase
      .from("sources")
      .select("content")
      .eq("id", source.id)
      .single()
      .then(({ data }) => {
        if (!cancelled) setContent({ id: source.id, text: data?.content ?? "" });
      });
    return () => {
      cancelled = true;
    };
  }, [source, supabase]);

  const text = content && source && content.id === source.id ? content.text : null;

  // Scroll the highlighted passage into view once the text is rendered.
  useEffect(() => {
    if (text && highlight) document.getElementById("source-highlight")?.scrollIntoView({ block: "center" });
  }, [text, highlight]);

  return (
    <Sheet open={source !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 sm:max-w-xl">
        {source && (
          <>
            <SheetHeader className="border-b">
              <SheetTitle className="flex items-center gap-2 pr-8">
                <SourceIcon type={source.type} />
                <span className="truncate">{source.title}</span>
              </SheetTitle>
              <SheetDescription className="sr-only">Source details and full text</SheetDescription>
              {source.url && (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="flex items-center gap-1 truncate text-xs text-muted-foreground hover:underline"
                >
                  {source.url} <ExternalLink className="size-3 shrink-0" />
                </a>
              )}
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {source.summary && (
                <section className="mb-6 rounded-xl bg-muted/60 p-4">
                  <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Source guide</h3>
                  <p className="text-sm leading-relaxed">{source.summary}</p>
                  {source.topics.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {source.topics.map((t) => (
                        <Badge key={t} variant="secondary">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {text === null ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading source text" />
                </div>
              ) : (
                <HighlightedText text={text} highlight={highlight} />
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function HighlightedText({ text, highlight }: { text: string; highlight?: string }) {
  const index = highlight ? text.indexOf(highlight) : -1;
  const className = "text-sm leading-relaxed whitespace-pre-wrap text-foreground/90";
  if (!highlight || index === -1) return <div className={className}>{text}</div>;
  return (
    <div className={className}>
      {text.slice(0, index)}
      <mark id="source-highlight" className="rounded bg-amber-200/70 px-0.5 dark:bg-amber-500/30">
        {highlight}
      </mark>
      {text.slice(index + highlight.length)}
    </div>
  );
}
