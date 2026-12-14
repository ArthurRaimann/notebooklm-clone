import { expect, test } from "@playwright/test";
import { addPastedText, cleanupNotebook, freshNotebook, LIGHTHOUSE_TEXT, trackProblems, waitForReady } from "./notebook-helpers";

const SOURCE = "Varnholm Lighthouse";

// Paid + slow (Claude script + 2-voice TTS). Generated exactly once per run.
test.describe.serial("M5 — audio overview", () => {
  test.setTimeout(480_000);

  test("generate once → progress, player with playable signed URL, transcript, survives reload", async ({ page }) => {
    const problems = trackProblems(page);
    const nb = await freshNotebook(page, "M5 audio");
    const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Audio Overview" }) });

    await expect(card.getByRole("button", { name: "Generate", exact: true })).toBeDisabled();
    await addPastedText(page, SOURCE, LIGHTHOUSE_TEXT);
    await waitForReady(page, SOURCE);

    await card.getByRole("button", { name: "Generate", exact: true }).click();
    await expect(card.getByText(/Two AI hosts are preparing/)).toBeVisible({ timeout: 15_000 });

    // Progress survives a reload mid-generation.
    await page.reload();
    await expect(card.getByText(/Two AI hosts are preparing/).or(card.locator("audio"))).toBeVisible();

    const audio = card.getByLabel("Audio overview player");
    await expect(audio).toBeVisible({ timeout: 300_000 });
    const src = await audio.getAttribute("src");
    expect(src).toBeTruthy();
    const res = await page.request.get(src!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/audio\/(mpeg|mp3)/);
    const bytes = (await res.body()).length;
    test.info().annotations.push({ type: "audio bytes", description: String(bytes) });
    expect(bytes).toBeGreaterThan(10_000);

    // Browser can load metadata (duration) from the signed URL.
    await expect
      .poll(() => audio.evaluate((el: HTMLAudioElement) => (Number.isFinite(el.duration) ? el.duration : 0)), { timeout: 30_000 })
      .toBeGreaterThan(5);

    // Transcript toggles.
    const toggle = card.getByRole("button", { name: "Transcript" });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const turns = card.locator("ol li");
    expect(await turns.count()).toBeGreaterThan(2);
    await expect(turns.first()).toContainText(/^(Alex|Sam):/);
    await toggle.click();
    await expect(turns).toHaveCount(0);

    // Persists after reload.
    await page.reload();
    await expect(card.getByLabel("Audio overview player")).toBeVisible();
    await expect(card.getByRole("button", { name: "Regenerate" })).toBeEnabled();

    test.info().annotations.push({ type: "problems", description: problems.join("\n") || "none" });
    await cleanupNotebook(page, nb.title);
  });
});
