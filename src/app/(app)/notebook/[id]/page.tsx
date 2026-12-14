import { cache, Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation";
import type { Citation } from "@/lib/citations";
import { AudioCard } from "./audio-card";
import { ChatPanel, type ChatMessage } from "./chat-panel";
import { SOURCE_LIST_COLUMNS, toQuestions } from "@/lib/notebook-data";
import { NotebookProvider } from "./notebook-context";
import { SourceViewerHost } from "./source-viewer";
import { StudioPanel } from "./studio-panel";
import { NotebookTitle } from "./notebook-title";
import { SourcesPanel } from "./sources-panel";
import { Workspace } from "./workspace";

// Server Actions on this page schedule ingestion with after(); give them time to finish.
export const maxDuration = 300;

const loadNotebook = cache(async (id: string) => {
  if (!uuidSchema.safeParse(id).success) notFound();
  const { supabase, user } = await requireUser();
  const { data: notebook } = await supabase
    .from("notebooks")
    .select("id, title, emoji, overview, suggested_questions")
    .eq("id", id)
    .maybeSingle();
  if (!notebook) notFound();
  return { supabase, user, notebook };
});

export async function generateMetadata({ params }: PageProps<"/notebook/[id]">): Promise<Metadata> {
  const { id } = await params;
  const { notebook } = await loadNotebook(id);
  return { title: notebook.title };
}

export default function NotebookPage({ params }: PageProps<"/notebook/[id]">) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <NotebookContent params={params} />
    </Suspense>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="flex h-dvh flex-col bg-muted/40" aria-busy="true">
      <div className="h-14 border-b bg-background" />
      <div className="grid flex-1 gap-3 p-3 lg:grid-cols-[1fr_2fr_1fr]">
        <Skeleton className="hidden rounded-2xl lg:block" />
        <Skeleton className="rounded-2xl" />
        <Skeleton className="hidden rounded-2xl lg:block" />
      </div>
    </div>
  );
}

async function NotebookContent({ params }: Pick<PageProps<"/notebook/[id]">, "params">) {
  const { id } = await params;
  const { supabase, user, notebook } = await loadNotebook(id);
  const [{ data: sources }, { data: messageRows }, { data: notes }, { data: audio }] = await Promise.all([
    supabase
      .from("sources")
      .select(SOURCE_LIST_COLUMNS)
      .eq("notebook_id", notebook.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("messages")
      .select("id, role, content, citations")
      .eq("notebook_id", notebook.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("notes")
      .select("id, kind, title, content, created_at, updated_at")
      .eq("notebook_id", notebook.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("audio_overviews")
      .select("status, error, script, duration_seconds, updated_at")
      .eq("notebook_id", notebook.id)
      .maybeSingle(),
  ]);
  // Newest 100, displayed oldest → newest.
  const messages: ChatMessage[] = [...(messageRows ?? [])].reverse().map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    citations: (Array.isArray(m.citations) ? m.citations : []) as unknown as Citation[],
  }));

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-muted/40">
      <AppHeader email={user.email ?? ""}>
        <NotebookTitle id={notebook.id} title={notebook.title} emoji={notebook.emoji} />
      </AppHeader>
      <NotebookProvider
        notebookId={notebook.id}
        userId={user.id}
        initialSources={sources ?? []}
        initialGuide={{ overview: notebook.overview, questions: toQuestions(notebook.suggested_questions) }}
        initialNotes={notes ?? []}
      >
        <Workspace
          sources={<SourcesPanel />}
          chat={<ChatPanel initialMessages={messages} />}
          studio={<StudioPanel audio={<AudioCard initial={audio} />} />}
        />
        <SourceViewerHost />
      </NotebookProvider>
    </div>
  );
}
