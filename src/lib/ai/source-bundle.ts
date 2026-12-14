import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { escapeXml } from "@/lib/xml";
import { LIMITS } from "./models";

export type SourceText = { title: string; content: string };

/**
 * Fits several sources into a character budget. Each source gets an equal
 * share; short sources donate their unused share to longer ones.
 */
export function fitToBudget(sources: SourceText[], budget: number): { sources: SourceText[]; truncated: boolean } {
  let remaining = budget;
  let pending = [...sources].sort((a, b) => a.content.length - b.content.length);
  const allotted = new Map<SourceText, number>();
  while (pending.length > 0) {
    const share = Math.floor(remaining / pending.length);
    const fits = pending.filter((s) => s.content.length <= share);
    if (fits.length === 0) {
      for (const s of pending) allotted.set(s, share);
      break;
    }
    for (const s of fits) {
      allotted.set(s, s.content.length);
      remaining -= s.content.length;
    }
    pending = pending.filter((s) => !fits.includes(s));
  }
  let truncated = false;
  const out = sources.map((s) => {
    const max = allotted.get(s) ?? 0;
    if (s.content.length > max) truncated = true;
    return { title: s.title, content: s.content.slice(0, max) };
  });
  return { sources: out, truncated };
}

/** Loads the full text of the selected ready sources as one delimited prompt block. */
export async function loadSourceBundle(
  supabase: SupabaseClient<Database>,
  notebookId: string,
  sourceIds: string[],
): Promise<{ xml: string; count: number; truncated: boolean }> {
  const { data } = await supabase
    .from("sources")
    .select("title, content")
    .eq("notebook_id", notebookId)
    .eq("status", "ready")
    .in("id", sourceIds)
    .order("created_at", { ascending: true });

  const texts = (data ?? []).map((s) => ({ title: s.title, content: s.content ?? "" })).filter((s) => s.content);
  const { sources, truncated } = fitToBudget(texts, LIMITS.notebookInputChars);
  const xml = sources
    .map((s, i) => `<source n="${i + 1}" title="${escapeXml(s.title)}">\n${escapeXml(s.content)}\n</source>`)
    .join("\n");
  return { xml: `<sources>\n${xml}\n</sources>`, count: sources.length, truncated };
}
