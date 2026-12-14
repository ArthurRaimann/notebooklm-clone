import { expect, test, type Page } from "@playwright/test";
import { addPastedText, cleanupNotebook, freshNotebook, LIGHTHOUSE_TEXT, trackProblems, waitForReady } from "./notebook-helpers";

const SOURCE = "Varnholm Lighthouse";
const notesList = (page: Page) => page.getByRole("list", { name: "Notes" }).getByRole("listitem");

test.describe("M4 — studio & notes", () => {
  test.setTimeout(360_000);

  test("manual notes: create, edit, delete (persisted); mobile panel tabs", async ({ page }) => {
    const problems = trackProblems(page);
    const nb = await freshNotebook(page, "M4 notes");
    const notes = notesList(page);

    // Studio generators are disabled without ready sources.
    await expect(page.getByRole("button", { name: "Study guide" })).toBeDisabled();
    await expect(page.getByText("Saved answers, generated documents and your own notes appear here.")).toBeVisible();

    // --- Create ---
    await page.getByRole("button", { name: "Add note" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("Note title").fill("My manual note");
    await dialog.getByLabel("Note content").fill("**Bold** remark about the keeper.");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(notes.filter({ hasText: "My manual note" })).toBeVisible();

    // --- Edit (persists after reload) ---
    await page.reload();
    await notes.filter({ hasText: "My manual note" }).getByRole("button").click();
    dialog = page.getByRole("dialog");
    await expect(dialog.locator("strong")).toHaveText("Bold");
    await dialog.getByRole("button", { name: "Edit" }).click();
    await dialog.getByLabel("Note title").fill("My edited note");
    await dialog.getByLabel("Note content").fill("Edited content 42.");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("heading", { name: "My edited note" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(notes.filter({ hasText: "My edited note" })).toContainText("Edited content 42.");

    // Empty title cannot be saved.
    await notes.filter({ hasText: "My edited note" }).getByRole("button").click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Edit" }).click();
    await dialog.getByLabel("Note title").fill("   ");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Preview" }).click();

    // --- Delete ---
    await dialog.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(notes).toHaveCount(0);
    await page.reload();
    await expect(notes).toHaveCount(0);

    // --- Font: body uses Geist, not a serif fallback ---
    const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    test.info().annotations.push({ type: "body font", description: bodyFont });
    expect(bodyFont).toMatch(/Geist/i);

    // --- Narrow (mobile) viewport: panel tabs switch panels ---
    await page.setViewportSize({ width: 390, height: 844 });
    const nav = page.getByRole("navigation", { name: "Notebook panels" });
    await expect(nav).toBeVisible();
    for (const [tab, marker] of [
      ["Sources", page.getByRole("button", { name: "Add source" })],
      ["Studio", page.getByRole("button", { name: "Add note" })],
      ["Chat", page.getByLabel("Your question")],
    ] as const) {
      await nav.getByRole("button", { name: tab }).click();
      await expect(nav.getByRole("button", { name: tab })).toHaveAttribute("aria-pressed", "true");
      await expect(marker).toBeInViewport();
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, "no horizontal overflow at 390px").toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath("mobile-chat.png") });

    test.info().annotations.push({ type: "problems", description: problems.join("\n") || "none" });
    await page.setViewportSize({ width: 1280, height: 720 });
    await cleanupNotebook(page, nb.title);
  });

  test("generate Study guide and FAQ → saved as notes and opened", async ({ page }) => {
    const problems = trackProblems(page);
    const nb = await freshNotebook(page, "M4 studio");
    const notes = notesList(page);

    await addPastedText(page, SOURCE, LIGHTHOUSE_TEXT);
    await waitForReady(page, SOURCE);

    for (const [label, expected] of [
      ["Study guide", /study guide/i],
      ["FAQ", /FAQ|frequently asked/i],
    ] as const) {
      await page.getByRole("button", { name: label, exact: true }).click();
      await expect(page.getByText(/Generating from 1 source/)).toBeVisible();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible({ timeout: 120_000 });
      await expect(dialog.getByRole("heading").first()).toHaveText(expected);
      await expect(dialog).toContainText(/1987|1873|Moberg|Lunde/);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
    await expect(notes).toHaveCount(2);
    await page.reload();
    await expect(notes).toHaveCount(2);

    test.info().annotations.push({ type: "problems", description: problems.join("\n") || "none" });
    await cleanupNotebook(page, nb.title);
  });
});
