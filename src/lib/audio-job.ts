import "server-only";
import { estimateDurationSeconds, synthesizePodcast, writePodcastScript } from "@/lib/ai/podcast";
import { loadSourceBundle } from "@/lib/ai/source-bundle";
import type { Json } from "@/lib/supabase/database.types";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Background job: script (Claude) → speech (OpenAI TTS) → MP3 in Storage.
 * Uses the secret-key client; every query is scoped to the row's owner.
 * Always ends in status `ready` or `error`.
 */
export async function runAudioOverviewJob(audioId: string, sourceIds: string[]): Promise<void> {
  const db = createAdminClient();
  const { data: row } = await db
    .from("audio_overviews")
    .select("id, notebook_id, user_id, storage_path")
    .eq("id", audioId)
    .single();
  if (!row) return;

  try {
    // Scope sources to this user explicitly (admin client bypasses RLS).
    const { data: owned } = await db
      .from("sources")
      .select("id")
      .eq("notebook_id", row.notebook_id)
      .eq("user_id", row.user_id)
      .in("id", sourceIds);
    const bundle = await loadSourceBundle(db, row.notebook_id, (owned ?? []).map((s) => s.id));
    if (bundle.count === 0) throw new Error("no sources");

    const script = await writePodcastScript(bundle.xml);
    const audio = await synthesizePodcast(script);

    const path = `${row.user_id}/${row.notebook_id}/${crypto.randomUUID()}.mp3`;
    const { error: uploadError } = await db.storage
      .from("audio")
      .upload(path, audio, { contentType: "audio/mpeg", upsert: false });
    if (uploadError) throw new Error(`upload failed: ${uploadError.message}`);

    await db
      .from("audio_overviews")
      .update({
        status: "ready",
        error: null,
        storage_path: path,
        script: script as unknown as Json,
        duration_seconds: estimateDurationSeconds(script),
      })
      .eq("id", row.id)
      .eq("user_id", row.user_id);

    // Remove the previous episode only after the new one is in place.
    if (row.storage_path && row.storage_path !== path) await db.storage.from("audio").remove([row.storage_path]);
  } catch (err) {
    console.error("[audio] generation failed", row.id, err);
    await db
      .from("audio_overviews")
      .update({ status: "error", error: "Audio generation failed. Please try again." })
      .eq("id", row.id)
      .eq("user_id", row.user_id);
  }
}
