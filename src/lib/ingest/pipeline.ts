import "server-only";
import { chunkText, normalizeText } from "@/lib/ai/chunking";
import { embedTexts, toPgVector } from "@/lib/ai/embeddings";
import { refreshNotebookGuide } from "@/lib/ai/notebook-guide";
import { summarizeSource } from "@/lib/ai/source-summary";
import { createAdminClient } from "@/lib/supabase/admin";
import { decodeTextFile, extractPdfText } from "./extract";
import { APIError as AnthropicAPIError } from "@anthropic-ai/sdk";
import { APIError as OpenAIAPIError } from "openai";
import { fetchWebPage, UserFacingError } from "./fetch-url";

/** Upper bound for stored text per source (~250k tokens). */
const MAX_SOURCE_CHARS = 1_000_000;
const MIN_SOURCE_CHARS = 20;

/**
 * Background ingestion: extract → chunk → embed → store → summarize.
 * Runs with the secret-key client, so every query is scoped to the source's
 * own user_id / notebook_id. Always ends in status `ready` or `error`.
 */
export async function ingestSource(sourceId: string): Promise<void> {
  const db = createAdminClient();
  const { data: source, error } = await db
    .from("sources")
    .select("id, notebook_id, user_id, type, title, url, storage_path, content")
    .eq("id", sourceId)
    .single();
  if (error || !source) return;

  try {
    let title = source.title;
    let raw: string;

    switch (source.type) {
      case "pdf":
      case "text":
      case "markdown": {
        if (source.storage_path) {
          // Defense in depth: never let the secret-key client read outside the owner's folder.
          if (!source.storage_path.startsWith(`${source.user_id}/${source.notebook_id}/`)) {
            throw new UserFacingError("The uploaded file could not be read.");
          }
          const { data: file, error: dlError } = await db.storage.from("sources").download(source.storage_path);
          if (dlError || !file) throw new UserFacingError("The uploaded file could not be read.");
          const buffer = await file.arrayBuffer();
          raw = source.type === "pdf" ? await extractPdfText(buffer) : decodeTextFile(buffer);
        } else {
          raw = source.content ?? ""; // pasted text
        }
        break;
      }
      case "url": {
        if (!source.url) throw new UserFacingError("Missing URL.");
        const page = await fetchWebPage(source.url);
        raw = page.text;
        if (source.title === source.url) title = page.title.slice(0, 300);
        break;
      }
    }

    const text = normalizeText(raw);
    if (text.length < MIN_SOURCE_CHARS) {
      throw new UserFacingError(
        source.type === "pdf"
          ? "No text found in this PDF. Scanned documents without a text layer are not supported."
          : "No readable text found in this source.",
      );
    }
    if (text.length > MAX_SOURCE_CHARS) {
      throw new UserFacingError("This source is too long (over 1 million characters). Please split it up.");
    }

    const chunks = chunkText(text);
    const embeddings = await embedTexts(chunks);

    // Idempotent on retry: remove chunks from an earlier partial run first.
    await db.from("chunks").delete().eq("source_id", source.id).eq("user_id", source.user_id);
    const rows = chunks.map((content, i) => ({
      source_id: source.id,
      notebook_id: source.notebook_id,
      user_id: source.user_id,
      chunk_index: i,
      content,
      embedding: toPgVector(embeddings[i]),
    }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error: insertError } = await db.from("chunks").insert(rows.slice(i, i + 200));
      if (insertError) throw new Error(`chunk insert failed: ${insertError.message}`);
    }

    const { summary, topics } = await summarizeSource(title, text);

    const { error: readyError } = await db
      .from("sources")
      .update({ status: "ready", error: null, title, content: text, char_count: text.length, summary, topics })
      .eq("id", source.id)
      .eq("user_id", source.user_id);
    if (readyError) throw new Error(`ready update failed: ${readyError.message}`);

    // Non-critical: the source is usable even if the guide refresh fails.
    await refreshNotebookGuide(db, source.notebook_id, source.user_id).catch((err: unknown) =>
      console.error("[ingest] guide refresh failed", source.notebook_id, err),
    );
  } catch (err) {
    const message =
      err instanceof UserFacingError
        ? err.message
        : err instanceof OpenAIAPIError || err instanceof AnthropicAPIError
          ? "The AI service is temporarily unavailable. Please try again later."
          : "Processing failed. Please try again.";
    if (!(err instanceof UserFacingError)) console.error("[ingest] source failed", source.id, err);
    // Partial chunks of a failed run must never be retrievable.
    await db.from("chunks").delete().eq("source_id", source.id).eq("user_id", source.user_id);
    const { error: updateError } = await db
      .from("sources")
      .update({ status: "error", error: message })
      .eq("id", source.id)
      .eq("user_id", source.user_id);
    if (updateError) console.error("[ingest] could not mark source as failed", source.id, updateError.message);
  }
}
