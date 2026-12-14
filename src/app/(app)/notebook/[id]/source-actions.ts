"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { refreshNotebookGuide } from "@/lib/ai/notebook-guide";
import { checkUrlShape } from "@/lib/ingest/ssrf";
import { createAdminClient } from "@/lib/supabase/admin";
import { ingestSource } from "@/lib/ingest/pipeline";
import { MAX_PASTED_CHARS, MAX_SOURCES_PER_NOTEBOOK, isStuck, uploadInfo } from "@/lib/sources";
import { getUser } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { fail, ok, type ActionResult } from "@/lib/types";
import { uuidSchema } from "@/lib/validation";

type SourceInsert = Database["public"]["Tables"]["sources"]["Insert"];

/** Verifies the session + notebook ownership and the per-notebook source limit. */
async function authorize(notebookId: string) {
  if (!uuidSchema.safeParse(notebookId).success) return { ok: false, error: "Invalid notebook." } as const;
  const { supabase, user } = await getUser();
  if (!user) return { ok: false, error: "You are not signed in." } as const;

  const { data: notebook } = await supabase.from("notebooks").select("id").eq("id", notebookId).maybeSingle();
  if (!notebook) return { ok: false, error: "Notebook not found." } as const;

  const { count } = await supabase
    .from("sources")
    .select("id", { count: "exact", head: true })
    .eq("notebook_id", notebookId);
  if ((count ?? 0) >= MAX_SOURCES_PER_NOTEBOOK) {
    return { ok: false, error: `A notebook can hold up to ${MAX_SOURCES_PER_NOTEBOOK} sources.` } as const;
  }
  return { ok: true, supabase, user } as const;
}

async function createAndIngest(notebookId: string, row: Omit<SourceInsert, "notebook_id" | "user_id">) {
  const auth = await authorize(notebookId);
  if (!auth.ok) return fail(auth.error);

  const { data, error } = await auth.supabase
    .from("sources")
    .insert({ ...row, notebook_id: notebookId, user_id: auth.user.id })
    .select("id")
    .single();
  if (error || !data) return fail("Could not add the source.");

  after(() => ingestSource(data.id));
  revalidatePath(`/notebook/${notebookId}`);
  return ok({ id: data.id });
}

const textSchema = z.object({
  notebookId: z.string(),
  title: z.string().trim().max(300).optional(),
  text: z
    .string()
    .trim()
    .min(20, "Please paste at least a few sentences.")
    .max(MAX_PASTED_CHARS, `Text is too long (max ${MAX_PASTED_CHARS.toLocaleString("en-US")} characters).`),
});

export async function addTextSource(input: z.input<typeof textSchema>): Promise<ActionResult<{ id: string }>> {
  const parsed = textSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input.");
  const { notebookId, title, text } = parsed.data;
  const fallbackTitle = text.split("\n")[0].slice(0, 80).trim() || "Pasted text";
  return createAndIngest(notebookId, { type: "text", title: title || fallbackTitle, content: text });
}

const urlSchema = z.object({ notebookId: z.string(), url: z.string().trim().min(1, "Please enter a link.").max(2048) });

export async function addUrlSource(input: z.input<typeof urlSchema>): Promise<ActionResult<{ id: string }>> {
  const parsed = urlSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input.");
  const raw = parsed.data.url.trim();
  // Accept bare domains, but never rewrite another scheme (file:, ftp:, javascript:, …) into https.
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw) && !/^[^/]+:\d+(\/|$)/.test(raw)) {
    return fail("Only http and https links are supported.");
  }
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const check = checkUrlShape(withScheme);
  if (!check.ok) return fail(check.reason);
  const url = check.url.toString();
  return createAndIngest(parsed.data.notebookId, { type: "url", title: url.slice(0, 300), url });
}

const fileSchema = z.object({
  notebookId: z.string(),
  storagePath: z.string().max(500),
  fileName: z.string().trim().min(1).max(300),
});

/** Called after the browser uploaded the file to Storage under the user's folder. */
export async function addFileSource(input: z.input<typeof fileSchema>): Promise<ActionResult<{ id: string }>> {
  const parsed = fileSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid upload.");
  const { notebookId, storagePath, fileName } = parsed.data;

  const info = uploadInfo(fileName);
  if (!info) return fail("Unsupported file type. Use PDF, TXT or Markdown.");

  if (!uuidSchema.safeParse(notebookId).success) return fail("Invalid upload.");
  const { user } = await getUser();
  if (!user) return fail("You are not signed in.");
  // The path must point into this user's folder for this notebook — never someone else's object.
  const prefix = `${user.id}/${notebookId}/`;
  if (!storagePath.startsWith(prefix) || !/^[0-9a-f-]{36}\.[a-z]+$/.test(storagePath.slice(prefix.length))) {
    return fail("Invalid upload.");
  }

  const title = fileName.replace(/\.[^.]+$/, "") || fileName;
  return createAndIngest(notebookId, { type: info.type, title, storage_path: storagePath });
}

export async function deleteSource(sourceId: string): Promise<ActionResult<null>> {
  if (!uuidSchema.safeParse(sourceId).success) return fail("Invalid source.");
  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");

  const { data, error } = await supabase
    .from("sources")
    .delete()
    .eq("id", sourceId)
    .eq("user_id", user.id)
    .select("notebook_id, storage_path")
    .maybeSingle();
  if (error) return fail("Could not delete the source.");
  if (!data) return fail("Source not found.");

  if (data.storage_path) await supabase.storage.from("sources").remove([data.storage_path]);
  const notebookId = data.notebook_id;
  after(() =>
    refreshNotebookGuide(createAdminClient(), notebookId, user.id).catch((err: unknown) =>
      console.error("[sources] guide refresh failed", notebookId, err),
    ),
  );
  // No revalidatePath here: the client removes the row itself, and re-rendering the page
  // in the same request as after() would make request APIs run inside the after() scope.
  return ok(null);
}

/** Re-runs ingestion for a failed or stuck source. */
export async function retrySource(sourceId: string): Promise<ActionResult<null>> {
  if (!uuidSchema.safeParse(sourceId).success) return fail("Invalid source.");
  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");

  const { data: source } = await supabase
    .from("sources")
    .select("id, status, created_at, updated_at")
    .eq("id", sourceId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!source) return fail("Source not found.");
  if (source.status === "ready") return fail("This source is already processed.");
  if (source.status === "processing" && !isStuck(source.status, source.updated_at)) {
    return fail("This source is still being processed.");
  }

  // Conditional on the status we just read: a double-click cannot start two runs.
  const { data: claimed, error } = await supabase
    .from("sources")
    .update({ status: "processing", error: null })
    .eq("id", sourceId)
    .eq("user_id", user.id)
    .eq("status", source.status)
    .eq("updated_at", source.updated_at)
    .select("id");
  if (error) return fail("Could not retry the source.");
  if (!claimed?.length) return fail("This source is already being retried.");

  after(() => ingestSource(sourceId));
  return ok(null);
}
