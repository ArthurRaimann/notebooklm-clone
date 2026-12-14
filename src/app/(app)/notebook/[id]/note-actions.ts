"use server";

import { z } from "zod";
import { loadSourceBundle } from "@/lib/ai/source-bundle";
import { generateStudioDocument, STUDIO_KINDS, STUDIO_TITLES } from "@/lib/ai/studio";
import type { Citation } from "@/lib/citations";
import type { Tables } from "@/lib/supabase/database.types";
import { getUser } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/types";
import { uuidSchema } from "@/lib/validation";

export type Note = Pick<Tables<"notes">, "id" | "kind" | "title" | "content" | "created_at" | "updated_at">;
const NOTE_COLUMNS = "id, kind, title, content, created_at, updated_at" as const;

const MAX_NOTE_CHARS = 100_000;
const titleSchema = z.string().trim().min(1, "Title cannot be empty.").max(300);
const contentSchema = z.string().max(MAX_NOTE_CHARS, "Note is too long.");

async function requireNotebook(notebookId: string) {
  if (!uuidSchema.safeParse(notebookId).success) return { ok: false, error: "Invalid notebook." } as const;
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "You are not signed in." } as const;
  const { data } = await supabase.from("notebooks").select("id").eq("id", notebookId).maybeSingle();
  if (!data) return { ok: false, error: "Notebook not found." } as const;
  return { ok: true, supabase, user } as const;
}

export async function createNote(input: { notebookId: string; title: string; content: string }): Promise<ActionResult<Note>> {
  const parsed = z.object({ notebookId: z.string(), title: titleSchema, content: contentSchema }).safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid note.");
  const auth = await requireNotebook(parsed.data.notebookId);
  if (!auth.ok) return fail(auth.error);

  const { data, error } = await auth.supabase
    .from("notes")
    .insert({ notebook_id: parsed.data.notebookId, user_id: auth.user.id, kind: "note", title: parsed.data.title, content: parsed.data.content })
    .select(NOTE_COLUMNS)
    .single();
  if (error || !data) return fail("Could not save the note.");
  return ok(data);
}

export async function updateNote(input: { id: string; title: string; content: string }): Promise<ActionResult<Note>> {
  const parsed = z.object({ id: uuidSchema, title: titleSchema, content: contentSchema }).safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid note.");
  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");

  const { data, error } = await supabase
    .from("notes")
    .update({ title: parsed.data.title, content: parsed.data.content })
    .eq("id", parsed.data.id)
    .eq("user_id", user.id)
    .select(NOTE_COLUMNS)
    .maybeSingle();
  if (error) return fail("Could not save the note.");
  if (!data) return fail("Note not found.");
  return ok(data);
}

export async function deleteNote(id: string): Promise<ActionResult<null>> {
  if (!uuidSchema.safeParse(id).success) return fail("Invalid note.");
  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");
  const { data, error } = await supabase.from("notes").delete().eq("id", id).eq("user_id", user.id).select("id");
  if (error) return fail("Could not delete the note.");
  if (!data?.length) return fail("Note not found.");
  return ok(null);
}

/** Saves a chat answer as a note; citation markers become a readable source list. */
export async function saveResponseAsNote(input: {
  notebookId: string;
  content: string;
  citations: Citation[];
}): Promise<ActionResult<Note>> {
  const parsed = z
    .object({
      notebookId: z.string(),
      content: z.string().trim().min(1).max(MAX_NOTE_CHARS),
      citations: z.array(z.object({ n: z.number().int(), sourceTitle: z.string().max(300) })).max(50),
    })
    .safeParse(input);
  if (!parsed.success) return fail("Invalid note.");
  const auth = await requireNotebook(parsed.data.notebookId);
  if (!auth.ok) return fail(auth.error);

  const { content, citations } = parsed.data;
  const sourceList = citations.length
    ? `\n\n---\n**Sources**\n${citations.map((c) => `- [${c.n}] ${c.sourceTitle}`).join("\n")}`
    : "";
  const firstLine = content.replace(/[#*_>`[\]]/g, "").split("\n").find((l) => l.trim()) ?? "Saved response";
  const title = firstLine.trim().slice(0, 80) || "Saved response";

  const { data, error } = await auth.supabase
    .from("notes")
    .insert({ notebook_id: parsed.data.notebookId, user_id: auth.user.id, kind: "saved_response", title, content: content + sourceList })
    .select(NOTE_COLUMNS)
    .single();
  if (error || !data) return fail("Could not save the note.");
  return ok(data);
}

const studioSchema = z.object({
  notebookId: z.string(),
  kind: z.enum(STUDIO_KINDS),
  sourceIds: z.array(uuidSchema).min(1, "Select at least one ready source.").max(50),
});

/** Generates a study guide / FAQ / briefing / timeline from the selected sources and saves it as a note. */
export async function generateStudioNote(input: z.input<typeof studioSchema>): Promise<ActionResult<Note>> {
  const parsed = studioSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const auth = await requireNotebook(parsed.data.notebookId);
  if (!auth.ok) return fail(auth.error);

  const bundle = await loadSourceBundle(auth.supabase, parsed.data.notebookId, parsed.data.sourceIds);
  if (bundle.count === 0) return fail("Select at least one ready source.");

  let markdown: string;
  try {
    markdown = await generateStudioDocument(parsed.data.kind, bundle.xml, bundle.truncated);
  } catch (err) {
    console.error("[studio] generation failed", err);
    return fail("Generation failed. Please try again.");
  }

  const { data, error } = await auth.supabase
    .from("notes")
    .insert({
      notebook_id: parsed.data.notebookId,
      user_id: auth.user.id,
      kind: parsed.data.kind,
      title: STUDIO_TITLES[parsed.data.kind],
      content: markdown,
    })
    .select(NOTE_COLUMNS)
    .single();
  if (error || !data) return fail("Could not save the generated document.");
  return ok(data);
}
