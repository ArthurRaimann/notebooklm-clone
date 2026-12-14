"use server";

import { getUser } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/types";
import { uuidSchema } from "@/lib/validation";

export async function clearChat(notebookId: string): Promise<ActionResult<null>> {
  if (!uuidSchema.safeParse(notebookId).success) return fail("Invalid notebook.");
  const { supabase, user } = await getUser();
  if (!user) return fail("You are not signed in.");

  const { error } = await supabase.from("messages").delete().eq("notebook_id", notebookId).eq("user_id", user.id);
  if (error) return fail("Could not clear the chat.");
  return ok(null);
}
