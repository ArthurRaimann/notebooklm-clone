"use server";

import { after } from "next/server";
import { z } from "zod";
import { runAudioOverviewJob } from "@/lib/audio-job";
import { isStuck } from "@/lib/sources";
import { getUser } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/types";
import { uuidSchema } from "@/lib/validation";

const schema = z.object({
  notebookId: uuidSchema,
  sourceIds: z.array(uuidSchema).min(1, "Select at least one ready source.").max(50),
});

/** Starts (or restarts) the notebook's audio overview in the background. */
export async function generateAudioOverview(input: z.input<typeof schema>): Promise<ActionResult<null>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid request.");
  const { notebookId, sourceIds } = parsed.data;

  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");
  const { data: notebook } = await supabase.from("notebooks").select("id").eq("id", notebookId).maybeSingle();
  if (!notebook) return fail("Notebook not found.");

  const { data: existing } = await supabase
    .from("audio_overviews")
    .select("id, status, updated_at")
    .eq("notebook_id", notebookId)
    .maybeSingle();
  if (existing?.status === "processing" && !isStuck(existing.status, existing.updated_at)) {
    return fail("An audio overview is already being generated.");
  }

  const { data: row, error } = await supabase
    .from("audio_overviews")
    .upsert(
      { notebook_id: notebookId, user_id: user.id, status: "processing", error: null },
      { onConflict: "notebook_id" },
    )
    .select("id")
    .single();
  if (error || !row) return fail("Could not start the audio overview.");

  after(() => runAudioOverviewJob(row.id, sourceIds));
  return ok(null);
}

/** Short-lived signed URL for the private MP3. */
export async function getAudioUrl(notebookId: string): Promise<ActionResult<{ url: string }>> {
  if (!uuidSchema.safeParse(notebookId).success) return fail("Invalid notebook.");
  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");

  const { data: row } = await supabase
    .from("audio_overviews")
    .select("storage_path, status")
    .eq("notebook_id", notebookId)
    .maybeSingle();
  if (!row?.storage_path || row.status !== "ready") return fail("No audio available.");

  const { data, error } = await supabase.storage.from("audio").createSignedUrl(row.storage_path, 60 * 60);
  if (error || !data) return fail("Could not load the audio.");
  return ok({ url: data.signedUrl });
}
