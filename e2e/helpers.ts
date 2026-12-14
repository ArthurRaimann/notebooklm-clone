import { expect, type Page } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";

export type Credentials = { email: string; password: string };

/** The shared E2E user from .env.local (loaded by playwright.config.ts). Never hard-coded. */
let fallbackUser: Credentials | undefined;

/**
 * The shared E2E user from .env.local (loaded by playwright.config.ts). Never hard-coded.
 * If the variables are missing, falls back to one random throwaway user per worker
 * (signed up through the UI on first use) and logs a warning.
 */
export function e2eUser(): Credentials {
  const email = process.env.E2E_USER_EMAIL;
  const password = process.env.E2E_USER_PASSWORD;
  if (email && password) return { email, password };
  if (!fallbackUser) {
    console.warn("E2E_USER_EMAIL / E2E_USER_PASSWORD not set in .env.local — using a random throwaway user.");
    fallbackUser = randomUser();
  }
  return fallbackUser;
}

/** A throwaway user with a random email and a random password generated at runtime. */
export function randomUser(): Credentials {
  return {
    email: `e2e-other-${randomUUID().slice(0, 8)}@notebook-clone.test`,
    password: `${randomBytes(18).toString("base64url")}aA1!`,
  };
}

export function uniqueTitle(prefix: string) {
  return `${prefix} ${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

async function fillCredentials(page: Page, { email, password }: Credentials) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
}

/** Signs up through /signup. Fails with a clear message if email confirmation is on. */
export async function signUp(page: Page, creds: Credentials) {
  await page.goto("/signup");
  await fillCredentials(page, creds);
  await page.getByRole("button", { name: "Create account" }).click();
  const status = page.getByRole("status").filter({ hasText: "Check your inbox" });
  const alert = page.locator("form [role=alert]");
  await expect(page.getByRole("heading", { name: "Your notebooks" }).or(status).or(alert)).toBeVisible();
  if (await status.isVisible()) {
    throw new Error('BLOCKER: Supabase "Confirm email" is enabled — sign-up does not create a session.');
  }
  if (await alert.isVisible()) throw new Error(`Sign-up failed: ${await alert.textContent()}`);
  await expect(page).toHaveURL(/\/$/);
}

/** Signs in through /login; returns false if the credentials were rejected. */
export async function signIn(page: Page, creds: Credentials): Promise<boolean> {
  await page.goto("/login");
  await fillCredentials(page, creds);
  await page.getByRole("button", { name: "Sign in" }).click();
  const heading = page.getByRole("heading", { name: "Your notebooks" });
  const alert = page.locator("form [role=alert]");
  await expect(heading.or(alert)).toBeVisible();
  if (await alert.isVisible()) return false;
  await expect(page).toHaveURL(/\/$/);
  return true;
}

/** Signs in the shared E2E user, creating it via /signup on first run. */
export async function signInOrSignUp(page: Page, creds: Credentials) {
  if (await signIn(page, creds)) return;
  await signUp(page, creds);
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

/** Creates a notebook from the list page; returns its id. */
export async function createNotebook(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByRole("button", { name: "New notebook" }).first().click();
  await expect(page).toHaveURL(/\/notebook\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

/** Renames via the header title button on the notebook page. */
export async function renameFromHeader(page: Page, currentTitle: string, newTitle: string) {
  await page.getByRole("button", { name: `Rename notebook ${currentTitle}` }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(newTitle);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: `Rename notebook ${newTitle}` })).toBeVisible();
}

/** Deletes a notebook via its card menu on the list page (best-effort cleanup helper). */
export async function deleteFromCard(page: Page, title: string) {
  await page.goto("/");
  await page.getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(title);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("link", { name: `Open notebook ${title}` })).toHaveCount(0);
}

/**
 * Creates a pre-confirmed user via the Supabase Admin API (bypasses the email
 * confirmation flow). Requires SUPABASE_SECRET_KEY; values are never logged.
 */
export async function adminCreateUser(creds: Credentials): Promise<string> {
  const res = await fetch(`${adminBase()}/users`, {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({ ...creds, email_confirm: true }),
  });
  if (!res.ok) throw new Error(`Admin create user failed: HTTP ${res.status}`);
  const body = (await res.json()) as { id: string };
  return body.id;
}

export async function adminDeleteUser(id: string) {
  const res = await fetch(`${adminBase()}/users/${id}`, { method: "DELETE", headers: adminHeaders() });
  if (!res.ok) throw new Error(`Admin delete user failed: HTTP ${res.status}`);
}

function adminBase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set");
  return `${url.replace(/\/$/, "")}/auth/v1/admin`;
}

function adminHeaders() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not set");
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

/** Looks up a user's id by exact email via the Admin API (for teardown of UI-created users). */
export async function adminFindUserId(email: string): Promise<string | undefined> {
  const res = await fetch(`${adminBase()}/users?filter=${encodeURIComponent(email)}&per_page=50`, {
    headers: adminHeaders(),
  });
  if (!res.ok) throw new Error(`Admin list users failed: HTTP ${res.status}`);
  const body = (await res.json()) as { users: { id: string; email?: string }[] };
  return body.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
}

/** Deletes a user by email if it exists (best effort; never throws on "not found"). */
export async function adminDeleteUserByEmail(email: string) {
  const id = await adminFindUserId(email);
  if (id) await adminDeleteUser(id);
}
