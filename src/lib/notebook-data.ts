import type { Json, Tables } from "@/lib/supabase/database.types";

// Shared between Server and Client Components (must not live in a "use client" module).

export const SOURCE_LIST_COLUMNS =
  "id, type, title, url, status, error, summary, topics, char_count, created_at, updated_at" as const;

export type SourceItem = Pick<
  Tables<"sources">,
  "id" | "type" | "title" | "url" | "status" | "error" | "summary" | "topics" | "char_count" | "created_at" | "updated_at"
>;

export type NotebookGuide = { overview: string | null; questions: string[] };

/** suggested_questions is jsonb; accept only an array of strings. */
export function toQuestions(value: Json): string[] {
  return Array.isArray(value) ? value.filter((q): q is string => typeof q === "string") : [];
}
