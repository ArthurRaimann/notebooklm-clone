import { expect, test, type Browser, type BrowserContextOptions, type ConsoleMessage, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import {
  adminDeleteUserByEmail,
  createNotebook,
  deleteFromCard,
  e2eUser,
  randomUser,
  renameFromHeader,
  signIn,
  signInOrSignUp,
  signOut,
  signUp,
  uniqueTitle,
  type Credentials,
} from "./helpers";

/** Collects console errors so each test can assert a clean console. */
function trackConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg: ConsoleMessage) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

/** Throwaway users signed up through /signup; deleted via the Admin API after each test. */
const throwaways: string[] = [];
test.afterEach(async () => {
  while (throwaways.length) await adminDeleteUserByEmail(throwaways.pop()!);
});

async function signUpThrowaway(browser: Browser, options?: BrowserContextOptions) {
  const creds: Credentials = randomUser();
  throwaways.push(creds.email);
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = trackConsoleErrors(page);
  await signUp(page, creds);
  return { creds, context, page, errors };
}

/** Asserts the page has no horizontal overflow (nothing wider than the viewport). */
async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0);
}

test.describe("M1 — protected routes", () => {
  test("unauthenticated visitors are redirected to /login", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();

    await page.goto("/notebook/00000000-0000-4000-8000-000000000000");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("login form rejects wrong credentials", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("nobody@notebook-clone.test");
    await page.getByLabel("Password").fill("definitely-wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("form [role=alert]")).toHaveText("Invalid email or password.");
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe("M1 — auth (throwaway users)", () => {
  test("sign up via UI, sign out, sign in again", async ({ browser }) => {
    const { creds, context, page, errors } = await signUpThrowaway(browser);
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

    // Signed-in users visiting /login just see the form (no redirect loop).
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await page.goto("/");

    await signOut(page);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);

    expect(await signIn(page, creds)).toBe(true);
    await expect(page.getByRole("heading", { name: "Create your first notebook" })).toBeVisible();

    expect(errors, `console errors:\n${errors.join("\n")}`).toEqual([]);
    await context.close();
  });

  test("T4 regression: signing out in one browser does not loop or break the other", async ({ browser }) => {
    const a = await signUpThrowaway(browser);
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    expect(await signIn(page2, a.creds)).toBe(true);

    await signOut(page2);

    // Count navigations in the first browser: a redirect loop produces dozens.
    let navigations = 0;
    a.page.on("framenavigated", (f) => {
      if (f === a.page.mainFrame()) navigations++;
    });
    await a.page.goto("/");
    await a.page.waitForTimeout(3000);
    expect(navigations, "navigations after reload").toBeLessThanOrEqual(3);
    // Local sign-out: the other session stays valid and shows the list.
    await expect(a.page.getByRole("heading", { name: "Your notebooks" })).toBeVisible();

    // And the signed-out browser is really signed out.
    await page2.goto("/");
    await expect(page2).toHaveURL(/\/login$/);

    await a.context.close();
    await ctx2.close();
  });

  test("T4 regression: a revoked session lands on /login without a redirect loop", async ({ browser }) => {
    // Throwaway user only — never the shared E2E user.
    const b = await signUpThrowaway(browser);
    const countNavigations = (page: Page) => {
      const counter = { n: 0 };
      page.on("framenavigated", (f) => {
        if (f === page.mainFrame()) counter.n++;
      });
      return counter;
    };

    // Case 1: all of B's sessions revoked server-side (global sign-out from another client).
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: signInError } = await supabase.auth.signInWithPassword(b.creds);
    expect(signInError).toBeNull();
    const { error: signOutError } = await supabase.auth.signOut({ scope: "global" });
    expect(signOutError).toBeNull();

    let nav = countNavigations(b.page);
    await b.page.goto("/");
    await expect(b.page).toHaveURL(/\/login$/);
    await expect(b.page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await b.page.waitForTimeout(2000);
    expect(nav.n, "navigations after revocation").toBeLessThanOrEqual(4);

    // Case 2: B signs in again, then the account is deleted via the Admin API.
    expect(await signIn(b.page, b.creds)).toBe(true);
    await adminDeleteUserByEmail(b.creds.email);
    nav = countNavigations(b.page);
    await b.page.goto("/");
    await expect(b.page).toHaveURL(/\/login$/);
    await expect(b.page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await b.page.waitForTimeout(2000);
    expect(nav.n, "navigations after user deletion").toBeLessThanOrEqual(4);

    await b.context.close();
  });
});

test.describe.serial("M1 — notebooks (shared E2E user, never signed out)", () => {
  test("create, rename via header and card menu, delete with confirm", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await signInOrSignUp(page, e2eUser());

    // Create → lands on /notebook/<id> with the default title.
    const id = await createNotebook(page);
    await expect(page.getByRole("button", { name: "Rename notebook Untitled notebook" })).toBeVisible();

    // Rename via the header title dialog; survives reload.
    const headerTitle = uniqueTitle("Header rename");
    await renameFromHeader(page, "Untitled notebook", headerTitle);
    await page.reload();
    await expect(page.getByRole("button", { name: `Rename notebook ${headerTitle}` })).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(headerTitle));

    // List shows the card with the new title, linking to the notebook.
    await page.goto("/");
    const card = page.getByRole("link", { name: `Open notebook ${headerTitle}` });
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("href", `/notebook/${id}`);

    // Rename via the card menu.
    const cardTitle = uniqueTitle("Card rename");
    await page.getByRole("button", { name: `Actions for ${headerTitle}` }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Name")).toHaveValue(headerTitle);

    // Empty name is rejected client-side (Save disabled).
    await dialog.getByLabel("Name").fill("   ");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();

    await dialog.getByLabel("Name").fill(cardTitle);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("link", { name: `Open notebook ${cardTitle}` })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: `Open notebook ${cardTitle}` })).toBeVisible();

    // Delete: cancel first keeps it, confirm removes it.
    await page.getByRole("button", { name: `Actions for ${cardTitle}` }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText(cardTitle);
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByRole("link", { name: `Open notebook ${cardTitle}` })).toBeVisible();

    await deleteFromCard(page, cardTitle);
    await expect(page.getByText("Notebook deleted")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: `Open notebook ${cardTitle}` })).toHaveCount(0);

    // Deleted notebook URL is a not-found page.
    await page.goto(`/notebook/${id}`);
    await expect(page.getByText(/could not be found/i)).toBeVisible();

    expect(errors, `console errors:\n${errors.join("\n")}`).toEqual([]);
  });
});

test.describe("M1 — empty state and RLS isolation", () => {
  test("a new user sees the empty state and cannot see or open another user's notebook", async ({ browser }) => {
    // User A (shared E2E user) creates a notebook.
    const ctxA = await browser.newContext();
    const pageA = await ctxA.newPage();
    await signInOrSignUp(pageA, e2eUser());
    const idA = await createNotebook(pageA);
    const titleA = uniqueTitle("Private A");
    await renameFromHeader(pageA, "Untitled notebook", titleA);

    try {
      // User B: fresh account signed up through the UI.
      const b = await signUpThrowaway(browser);

      // Empty state for a brand-new user; A's notebook not listed.
      await expect(b.page.getByRole("heading", { name: "Create your first notebook" })).toBeVisible();
      await expect(b.page.getByRole("link", { name: `Open notebook ${titleA}` })).toHaveCount(0);
      await expect(b.page.getByText(titleA)).toHaveCount(0);

      // Direct URL to A's notebook → not found, title not leaked.
      const res = await b.page.goto(`/notebook/${idA}`);
      await expect(b.page.getByText(/could not be found/i)).toBeVisible();
      await expect(b.page.getByText(titleA)).toHaveCount(0);
      expect(await b.page.title()).not.toContain(titleA);
      test.info().annotations.push({ type: "rls-404-status", description: String(res?.status()) });

      // B creating their own notebook from the empty state works and only B's shows up.
      await b.page.goto("/");
      await b.page.getByRole("button", { name: "New notebook" }).first().click();
      await expect(b.page).toHaveURL(/\/notebook\/[0-9a-f-]{36}$/);
      await b.page.goto("/");
      await expect(b.page.getByRole("link", { name: /^Open notebook / })).toHaveCount(1);

      expect(b.errors, `console errors:\n${b.errors.join("\n")}`).toEqual([]);
      await b.context.close();
    } finally {
      // A still sees their notebook (B did not affect it), then cleans up.
      await deleteFromCard(pageA, titleA);
      await ctxA.close();
    }
  });
});

test.describe("M1 — mobile viewport (390px)", () => {
  test("list, empty state, notebook page and dialogs fit a narrow screen", async ({ browser }) => {
    const { page, context, errors } = await signUpThrowaway(browser, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });

    // Empty state + header.
    await expect(page.getByRole("heading", { name: "Create your first notebook" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // Create → notebook page fits, header title and sign-out reachable.
    await page.getByRole("button", { name: "New notebook" }).first().click();
    await expect(page).toHaveURL(/\/notebook\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("button", { name: "Rename notebook Untitled notebook" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // Rename dialog fits the screen.
    const title = uniqueTitle("Mobile");
    await renameFromHeader(page, "Untitled notebook", title);

    // List card + menu + confirm dialog work by touch.
    await page.goto("/");
    await expect(page.getByRole("link", { name: `Open notebook ${title}` })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole("button", { name: `Actions for ${title}` }).tap();
    await page.getByRole("menuitem", { name: "Delete" }).tap();
    const confirm = page.getByRole("alertdialog");
    const box = await confirm.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 390, "confirm dialog within viewport").toBe(true);
    await confirm.getByRole("button", { name: "Delete" }).tap();
    await expect(page.getByRole("heading", { name: "Create your first notebook" })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("mobile-390.png"), fullPage: true });

    expect(errors, `console errors:\n${errors.join("\n")}`).toEqual([]);
    await context.close();
  });
});
