import { expect, test, type Page } from "@playwright/test";
import { addPastedText, askQuestion, cleanupNotebook, freshNotebook, LIGHTHOUSE_TEXT, trackProblems, waitForReady } from "./notebook-helpers";

const SOURCE = "Varnholm Lighthouse";

const assistantMessages = (page: Page) =>
  page.locator("div.group").filter({ has: page.getByRole("button", { name: /^(Save to note|Saved)$/ }) });

async function waitForAnswer(page: Page, n: number) {
  await expect(assistantMessages(page)).toHaveCount(n, { timeout: 90_000 });
  return assistantMessages(page).nth(n - 1);
}

test.describe.serial("M3 — chat with citations", () => {
  test.setTimeout(360_000);

  test("guide, streamed cited answer, citation viewer, out-of-scope answer, history, save, deselect, clear", async ({ page }) => {
    const problems = trackProblems(page);
    const nb = await freshNotebook(page, "M3 chat");
    const input = page.getByLabel("Your question");

    // No sources → input disabled.
    await expect(input).toBeDisabled();

    await addPastedText(page, SOURCE, LIGHTHOUSE_TEXT);
    await waitForReady(page, SOURCE);
    await expect(input).toBeEnabled();

    // Notebook overview + suggested questions appear after ingestion (generated async → reload/poll).
    await expect(async () => {
      await page.reload();
      await expect(page.getByText("Suggested questions")).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 120_000, intervals: [5_000] });
    await expect(page.getByText("The overview is generated once your sources are processed.")).toHaveCount(0);

    // --- Answer streams and carries citations ---
    await askQuestion(page, "In which year was the Varnholm Lighthouse automated, and how tall is its tower?");
    // Streaming: partial answer text is rendered before the message is finalised (Save button appears at the end).
    await expect
      .poll(async () => (await page.locator("div.group .prose-chat").count()) > (await assistantMessages(page).count()), {
        timeout: 60_000,
        intervals: [100],
      })
      .toBe(true);
    const first = await waitForAnswer(page, 1);
    await expect(first).toContainText("1987");
    await expect(first).toContainText(/47/);
    const chips = first.getByRole("button", { name: /^Citation \d+/ });
    expect(await chips.count()).toBeGreaterThan(0);
    await expect(chips.first()).toHaveAccessibleName(new RegExp(`^Citation 1: ${SOURCE}`));

    // --- Citation opens the source viewer with the highlighted passage ---
    await chips.first().click();
    const viewer = page.getByRole("dialog").filter({ hasText: SOURCE });
    await expect(viewer).toBeVisible();
    const mark = page.locator("mark#source-highlight");
    await expect(mark).toBeVisible();
    expect((await mark.textContent())?.length ?? 0).toBeGreaterThan(10);
    await expect(mark).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();

    // --- Question not covered by the sources ---
    await askQuestion(page, "What is the recommended dosage of ibuprofen for adults?");
    const second = await waitForAnswer(page, 2);
    const secondText = (await second.textContent()) ?? "";
    test.info().annotations.push({ type: "out-of-scope answer", description: secondText.slice(0, 400) });
    expect(secondText).toMatch(/(sources?|documents?|provided).{0,80}(not|n't|no )|(not|n't|no ).{0,80}(sources?|documents?)/i);
    // Strict grounding: no general-knowledge fallback (no dosage numbers).
    expect(secondText).toMatch(/sources? (don't|do not|doesn't|does not) cover/i);
    expect(secondText).not.toMatch(/\d+\s?(–|-|to)?\s?\d*\s?mg\b/i);
    await expect(second.getByRole("button", { name: /^Citation \d+/ })).toHaveCount(0);

    // --- Save to note ---
    await first.getByRole("button", { name: "Save to note" }).click();
    await expect(first.getByRole("button", { name: "Saved" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Notes" }).getByRole("listitem")).toHaveCount(1);

    // --- History persists across reloads ---
    await page.reload();
    await expect(page.getByText("In which year was the Varnholm Lighthouse automated")).toBeVisible();
    await expect(assistantMessages(page)).toHaveCount(2);
    await expect(assistantMessages(page).first().getByRole("button", { name: /^Citation \d+/ }).first()).toBeVisible();
    await expect(page.getByRole("list", { name: "Notes" }).getByRole("listitem")).toHaveCount(1);

    // --- Deselecting all sources disables the input ---
    await page.getByRole("checkbox", { name: `Use ${SOURCE} in chat` }).click();
    await expect(input).toBeDisabled();
    await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
    await page.getByRole("checkbox", { name: "Select all sources" }).click();
    await expect(input).toBeEnabled();

    // --- Clear chat ---
    await page.getByRole("button", { name: "Clear chat" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Clear" }).click();
    await expect(assistantMessages(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText("Suggested questions")).toBeVisible();
    await expect(assistantMessages(page)).toHaveCount(0);

    test.info().annotations.push({ type: "problems", description: problems.join("\n") || "none" });
    await cleanupNotebook(page, nb.title);
  });
});
