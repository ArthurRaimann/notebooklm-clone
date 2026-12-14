import { Suspense } from "react";
import type { Metadata } from "next";
import { NotebookPen } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AppHeader } from "@/components/app-header";
import { requireUser } from "@/lib/supabase/server";
import { CreateNotebookButton } from "./create-notebook-button";
import { NotebookCard } from "./notebook-card";

export const metadata: Metadata = { title: "Notebooks" };

export default function HomePage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomeContent />
    </Suspense>
  );
}

function HomeSkeleton() {
  return (
    <div className="flex min-h-dvh flex-col" aria-busy="true">
      <div className="h-14 border-b" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Skeleton className="mb-2 h-9 w-64" />
        <Skeleton className="mb-8 h-5 w-96 max-w-full" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
      </main>
    </div>
  );
}

async function HomeContent() {
  const { supabase, user } = await requireUser();
  const { data: notebooks, error } = await supabase
    .from("notebooks")
    .select("id, title, emoji, updated_at, sources(count)")
    .order("updated_at", { ascending: false });

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader email={user.email ?? ""} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Your notebooks</h1>
            <p className="mt-1 text-muted-foreground">Upload sources, ask questions, and get answers with citations.</p>
          </div>
          <CreateNotebookButton />
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">
            Could not load your notebooks. Please refresh the page.
          </p>
        )}

        {!error && notebooks?.length === 0 && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-20 text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-muted">
              <NotebookPen className="size-6 text-muted-foreground" />
            </div>
            <h2 className="text-lg font-medium">Create your first notebook</h2>
            <p className="mt-1 mb-6 max-w-sm text-sm text-muted-foreground">
              A notebook collects your sources — PDFs, websites, notes — so you can chat with them and generate study material.
            </p>
            <CreateNotebookButton />
          </div>
        )}

        {notebooks && notebooks.length > 0 && (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {notebooks.map((nb) => (
              <li key={nb.id}>
                <NotebookCard
                  id={nb.id}
                  title={nb.title}
                  emoji={nb.emoji}
                  updatedAt={nb.updated_at}
                  sourceCount={nb.sources[0]?.count ?? 0}
                />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
