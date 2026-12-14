"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Copy, Loader2, Pin, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MarkdownWithCitations } from "@/components/markdown-with-citations";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { readEvents } from "@/lib/chat-protocol";
import type { Citation } from "@/lib/citations";
import { cn } from "@/lib/utils";
import { clearChat } from "./chat-actions";
import { useNotebook } from "./notebook-context";
import { saveResponseAsNote } from "./note-actions";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  pending?: boolean;
};

type Props = { initialMessages: ChatMessage[] };

export function ChatPanel({ initialMessages }: Props) {
  const { notebookId, readySources, activeSourceIds, guide, openSource, sources } = useNotebook();
  const [messages, setMessages] = useState(initialMessages);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const processing = sources.some((s) => s.status === "processing");
  const canAsk = activeSourceIds.length > 0 && !busy;

  const onCitationClick = useCallback((c: Citation) => openSource(c.sourceId, c.excerpt), [openSource]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || !canAsk) return;
    setInput("");
    setBusy(true);
    const assistantId = `pending-${crypto.randomUUID()}`;
    setMessages((prev) => [
      ...prev,
      { id: `user-${crypto.randomUUID()}`, role: "user", content: text, citations: [] },
      { id: assistantId, role: "assistant", content: "", citations: [], pending: true },
    ]);
    const update = (fn: (m: ChatMessage) => ChatMessage) =>
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? fn(m) : m)));

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notebookId, message: text, sourceIds: activeSourceIds }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "The assistant is unavailable right now.");
      }
      for await (const event of readEvents(res.body)) {
        if (event.type === "citations") update((m) => ({ ...m, citations: event.citations }));
        else if (event.type === "text") update((m) => ({ ...m, content: m.content + event.text }));
        else if (event.type === "done")
          update((m) => ({ ...m, id: event.messageId ?? m.id, citations: event.citations, pending: false }));
        else if (event.type === "error") throw new Error(event.error);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      const message = err instanceof Error ? err.message : "Something went wrong.";
      update((m) => ({ ...m, content: m.content || `_${message}_`, pending: false }));
      toast.error(message);
    } finally {
      update((m) => (m.pending ? { ...m, pending: false } : m));
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="font-medium">Chat</h2>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)} disabled={busy}>
            <Trash2 /> Clear chat
          </Button>
        )}
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-6" aria-live="polite">
        {messages.length === 0 ? (
          <EmptyState
            hasSources={readySources.length > 0}
            processing={processing}
            overview={guide.overview}
            questions={guide.questions}
            onAsk={(q) => void ask(q)}
            disabled={!canAsk}
          />
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6">
            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground">
                  {m.content}
                </div>
              ) : (
                <div key={m.id} className="group max-w-full text-sm leading-relaxed">
                  {m.pending && !m.content ? (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" /> Reading your sources…
                    </div>
                  ) : (
                    <MarkdownWithCitations content={m.content} citations={m.citations} onCitationClick={onCitationClick} />
                  )}
                  {!m.pending && m.content && (
                    <div className="mt-2 flex gap-1 opacity-70 transition-opacity group-hover:opacity-100">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          void navigator.clipboard.writeText(m.content);
                          toast.success("Copied");
                        }}
                      >
                        <Copy /> Copy
                      </Button>
                      <SaveToNoteButton message={m} />
                    </div>
                  )}
                </div>
              ),
            )}
          </div>
        )}
      </div>

      <form
        className="border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
      >
        <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border bg-background p-2 focus-within:ring-2 focus-within:ring-ring/40">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void ask(input);
              }
            }}
            placeholder={activeSourceIds.length > 0 ? "Ask about your sources…" : "Add or select a source to start chatting"}
            disabled={activeSourceIds.length === 0}
            maxLength={4000}
            rows={1}
            className="max-h-40 min-h-9 resize-none border-0 shadow-none focus-visible:ring-0"
            aria-label="Your question"
          />
          <span className="mb-2 shrink-0 text-xs whitespace-nowrap text-muted-foreground">
            {activeSourceIds.length} {activeSourceIds.length === 1 ? "source" : "sources"}
          </span>
          <Button type="submit" size="icon" className="rounded-full" disabled={!canAsk || !input.trim()} aria-label="Send">
            {busy ? <Loader2 className="animate-spin" /> : <ArrowUp />}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear chat history?"
        description="All messages in this notebook's chat will be deleted. Saved notes are kept."
        confirmLabel="Clear"
        onConfirm={async () => {
          const result = await clearChat(notebookId);
          if (!result.ok) {
            toast.error(result.error);
            return false;
          }
          setMessages([]);
          return true;
        }}
      />
    </>
  );
}

function EmptyState({
  hasSources,
  processing,
  overview,
  questions,
  onAsk,
  disabled,
}: {
  hasSources: boolean;
  processing: boolean;
  overview: string | null;
  questions: string[];
  onAsk: (q: string) => void;
  disabled: boolean;
}) {
  if (!hasSources) {
    return (
      <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center text-center">
        <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-muted">
          {processing ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5 text-muted-foreground" />}
        </div>
        <h3 className="text-lg font-medium">{processing ? "Reading your sources…" : "Add a source to get started"}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {processing
            ? "This usually takes a few seconds. You can start asking as soon as a source is ready."
            : "Upload a PDF, paste text or add a website. Then ask anything — every answer cites your sources."}
        </p>
      </div>
    );
  }
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
          <Sparkles className="size-4" /> Notebook overview
        </h3>
        {overview ? (
          <p className="leading-relaxed">{overview}</p>
        ) : (
          <p className="text-sm text-muted-foreground">The overview is generated once your sources are processed.</p>
        )}
      </section>
      {questions.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-muted-foreground">Suggested questions</h3>
          {questions.map((q) => (
            <button
              key={q}
              type="button"
              disabled={disabled}
              onClick={() => onAsk(q)}
              className={cn(
                "rounded-xl border px-4 py-3 text-left text-sm transition-colors hover:bg-muted disabled:opacity-50",
              )}
            >
              {q}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

function SaveToNoteButton({ message }: { message: ChatMessage }) {
  const { notebookId, upsertNote } = useNotebook();
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={pending || saved}
      onClick={async () => {
        setPending(true);
        const result = await saveResponseAsNote({ notebookId, content: message.content, citations: message.citations });
        setPending(false);
        if (!result.ok) return void toast.error(result.error);
        upsertNote(result.data);
        setSaved(true);
        toast.success("Saved to notes");
      }}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Pin />} {saved ? "Saved" : "Save to note"}
    </Button>
  );
}
