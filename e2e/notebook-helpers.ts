import { expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import path from "node:path";
import {
  createNotebook,
  deleteFromCard,
  e2eUser,
  renameFromHeader,
  signInOrSignUp,
  uniqueTitle,
  type Credentials,
} from "./helpers";

export const FIXTURES = path.join(__dirname, "fixtures");
export const fixture = (name: string) => path.join(FIXTURES, name);

export const LIGHTHOUSE_TEXT = `The Varnholm Lighthouse was built on the island of Skarvøy in 1873 by the engineer Ingrid Moberg. Its tower is exactly 47 metres tall and its first lamp burned whale oil. The construction took 26 months and cost 18,400 crowns.

In 1921 the lamp was converted to electricity, and in 1958 a rotating Fresnel lens with a range of 23 nautical miles was installed. The keeper Halvard Lunde served there for 31 years, from 1929 until 1960.

The lighthouse was automated on 14 March 1987. In 2004 it became a protected cultural monument, and since 2012 it has operated as a small museum that welcomes about 6,500 visitors each summer.`;

/** Records console errors, page errors and failed/5xx network requests. */
export function trackProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text().slice(0, 300)}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.slice(0, 300)}`));
  page.on("requestfailed", (r) => {
    const f = r.failure()?.errorText ?? "";
    // Aborted requests (navigation, RSC prefetch cancellation, media range) are not app errors.
    if (!/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i.test(f)) problems.push(`requestfailed: ${r.method()} ${r.url().split("?")[0]} ${f}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 500) problems.push(`http ${r.status()}: ${r.request().method()} ${r.url().split("?")[0]}`);
  });
  return problems;
}

let testerUser: Credentials | undefined;

/**
 * Credentials for the M2–M5 specs. Provisions a dedicated, confirmed tester user through the
 * Supabase admin API (isolated from the shared E2E user that the M1 specs sign in/out with
 * concurrently, and not subject to the sign-up rate limit) with a fresh random password per run.
 * Falls back to the shared E2E user when no secret key is available. Nothing is logged.
 */
export async function testerCredentials(): Promise<Credentials> {
  if (testerUser) return testerUser;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return e2eUser();
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = `e2e-tester-m2m5-w${process.env.TEST_PARALLEL_INDEX ?? "0"}@notebook-clone.test`; // one user per parallel worker: a password reset revokes that user's sessions
  const password = `${randomBytes(18).toString("base64url")}aA1!`;
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const existing = data.users.find((u) => u.email === email);
  const { error } = existing
    ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`Could not provision tester user: ${error.message}`);
  testerUser = { email, password };
  return testerUser;
}

/** Signs in and creates a fresh notebook with a unique title; returns { id, title }. */
export async function freshNotebook(page: Page, prefix: string) {
  await signInOrSignUp(page, await testerCredentials());
  const id = await createNotebook(page);
  const title = uniqueTitle(prefix);
  await renameFromHeader(page, "Untitled notebook", title);
  return { id, title };
}

export async function cleanupNotebook(page: Page, title: string) {
  try {
    await deleteFromCard(page, title);
  } catch {
    /* best-effort */
  }
}

export async function openAddSource(page: Page, tab?: "Upload" | "Website" | "Paste text") {
  await page.getByRole("button", { name: "Add source" }).click();
  const dialog = page.getByRole("dialog", { name: "Add sources" });
  await expect(dialog).toBeVisible();
  if (tab) await dialog.getByRole("tab", { name: tab }).click();
  return dialog;
}

export async function addPastedText(page: Page, title: string, text: string) {
  const dialog = await openAddSource(page, "Paste text");
  await dialog.getByLabel("Title (optional)").fill(title);
  await dialog.getByLabel("Text", { exact: true }).fill(text);
  await dialog.getByRole("button", { name: "Add text" }).click();
  await expect(dialog).toBeHidden();
}

export async function uploadFiles(page: Page, files: string[]) {
  const dialog = await openAddSource(page, "Upload");
  await dialog.getByLabel("Choose files to upload").setInputFiles(files);
  return dialog;
}

export const sourceRow = (page: Page, title: string) =>
  page.getByRole("list", { name: "Sources" }).getByRole("listitem").filter({ hasText: title });

/** Waits until the source's "Use <title> in chat" checkbox appears (ready state). */
export async function waitForReady(page: Page, title: string, timeout = 120_000) {
  await expect(page.getByRole("checkbox", { name: `Use ${title} in chat` })).toBeVisible({ timeout });
  await expect(sourceRow(page, title).getByLabel("Processing")).toHaveCount(0);
}

export async function askQuestion(page: Page, question: string) {
  const input = page.getByLabel("Your question");
  await input.fill(question);
  await page.getByRole("button", { name: "Send" }).click();
}
