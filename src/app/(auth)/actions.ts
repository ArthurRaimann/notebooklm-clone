"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/types";

const credentialsSchema = z.object({
  email: z.email("Please enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(72),
});

function parseCredentials(formData: FormData) {
  return credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
}

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseCredentials(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "Invalid email or password." };

  redirect("/");
}

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseCredentials(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const siteUrl = publicEnv.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? "";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${siteUrl}/auth/confirm` },
  });
  if (error) return { error: signUpErrorMessage(error.code) };

  // Email confirmation disabled → session exists immediately.
  if (data.session) redirect("/");
  return { message: "Check your inbox to confirm your email, then sign in." };
}

/** Maps Supabase auth error codes to safe UI copy (no raw provider messages). */
function signUpErrorMessage(code: string | undefined): string {
  switch (code) {
    case "weak_password":
      return "Please choose a stronger password.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many attempts. Please wait a minute and try again.";
    case "signup_disabled":
      return "Sign-ups are currently disabled.";
    case "email_address_invalid":
    case "validation_failed":
      return "Please use a valid email address.";
    case "user_already_exists":
    case "email_exists":
      // Stay generic to avoid account enumeration.
      return "Could not create the account. If you already have one, please sign in.";
    default:
      return "Could not create the account. Please try again.";
  }
}

export async function signOut() {
  const supabase = await createClient();
  // Sign out this device only; other sessions stay valid.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
