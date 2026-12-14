import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Citation } from "@/lib/citations";
import type { Database } from "@/lib/supabase/database.types";
import { embedQuery, toPgVector } from "./embeddings";
import { LIMITS } from "./models";

/**
 * Finds the passages most similar to the question among the selected sources.
 * Uses the caller's (RLS-scoped) client, so only the user's own chunks can match.
 */
export async function retrievePassages(
  supabase: SupabaseClient<Database>,
  notebookId: string,
  sourceIds: string[],
  question: string,
): Promise<Citation[]> {
  if (sourceIds.length === 0) return [];
  const embedding = await embedQuery(question);

  const { data: matches, error } = await supabase.rpc("match_chunks", {
    query_embedding: toPgVector(embedding),
    p_notebook_id: notebookId,
    p_source_ids: sourceIds,
    match_count: LIMITS.retrievalTopK,
  });
  if (error) throw new Error(`match_chunks failed: ${error.message}`);
  if (!matches?.length) return [];

  const { data: sources } = await supabase
    .from("sources")
    .select("id, title")
    .in("id", [...new Set(matches.map((m) => m.source_id))]);
  const titles = new Map((sources ?? []).map((s) => [s.id, s.title]));

  // Order passages by source then position so adjacent context reads naturally.
  return [...matches]
    .sort((a, b) => a.source_id.localeCompare(b.source_id) || a.chunk_index - b.chunk_index)
    .map((m, i) => ({
      n: i + 1,
      chunkId: m.id,
      sourceId: m.source_id,
      sourceTitle: titles.get(m.source_id) ?? "Source",
      excerpt: m.content,
    }));
}
