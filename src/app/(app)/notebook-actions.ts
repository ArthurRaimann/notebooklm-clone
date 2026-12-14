"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";
import { notebookTitleSchema, uuidSchema } from "@/lib/validation";
import { fail, ok, type ActionResult } from "@/lib/types";

const EMOJIS = ["📓", "📘", "📗", "📙", "🧠", "🔬", "📊", "🧭", "💡", "🗂️"];

export async function createNotebook(): Promise<ActionResult<never>> {
  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");

  const emoji = EMOJIS[Math.floor(Math.random() * EMOJIS.length)];
  const { data, error } = await supabase
    .from("notebooks")
    .insert({ user_id: user.id, emoji })
    .select("id")
    .single();
  if (error || !data) return fail("Could not create the notebook. Please try again.");

  revalidatePath("/");
  redirect(`/notebook/${data.id}`);
}

const renameSchema = z.object({ id: uuidSchema, title: notebookTitleSchema });

export async function renameNotebook(input: { id: string; title: string }): Promise<ActionResult<{ title: string }>> {
  const parsed = renameSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input.");

  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");

  const { data, error } = await supabase
    .from("notebooks")
    .update({ title: parsed.data.title })
    .eq("id", parsed.data.id)
    .eq("user_id", user.id)
    .select("title")
    .maybeSingle();
  if (error) return fail("Could not rename the notebook.");
  if (!data) return fail("Notebook not found.");

  revalidatePath("/");
  revalidatePath(`/notebook/${parsed.data.id}`);
  return ok({ title: data.title });
}

export async function deleteNotebook(id: string): Promise<ActionResult<null>> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return fail("Invalid notebook id.");

  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");

  // Collect uploaded files first; rows cascade, storage objects do not.
  const [{ data: sources }, { data: audio }] = await Promise.all([
    supabase.from("sources").select("storage_path").eq("notebook_id", parsed.data).not("storage_path", "is", null),
    supabase.from("audio_overviews").select("storage_path").eq("notebook_id", parsed.data).not("storage_path", "is", null),
  ]);

  const { data: deleted, error } = await supabase
    .from("notebooks")
    .delete()
    .eq("id", parsed.data)
    .eq("user_id", user.id)
    .select("id");
  if (error) return fail("Could not delete the notebook.");
  if (!deleted?.length) return fail("Notebook not found.");

  const sourcePaths = (sources ?? []).flatMap((s) => (s.storage_path ? [s.storage_path] : []));
  const audioPaths = (audio ?? []).flatMap((a) => (a.storage_path ? [a.storage_path] : []));
  // Best effort: an orphaned file is not worth failing the user's action for.
  await Promise.allSettled([
    sourcePaths.length ? supabase.storage.from("sources").remove(sourcePaths) : null,
    audioPaths.length ? supabase.storage.from("audio").remove(audioPaths) : null,
  ]);

  revalidatePath("/");
  return ok(null);
}
