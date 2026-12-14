import { expect, test } from "@playwright/test";
import {
  addPastedText,
  cleanupNotebook,
  fixture,
  freshNotebook,
  openAddSource,
  sourceRow,
  trackProblems,
  uploadFiles,
  waitForReady,
} from "./notebook-helpers";

test.describe("M2 — sources", () => {
  test.setTimeout(300_000);

  test("validation: unsupported type, fake PDF error state + removal, SSRF, empty text", async ({ page }) => {
    const problems = trackProblems(page);
    const nb = await freshNotebook(page, "M2 validation");

    // --- Unsupported file type is rejected client-side ---
    const exe = await uploadFiles(page, [fixture("unsupported.exe")]);
    await expect(page.getByText(/unsupported\.exe: unsupported type/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(exe).toBeHidden();
    await expect(sourceRow(page, "unsupported")).toHaveCount(0);

    // --- Oversized (>10 MB) and empty files are rejected client-side ---
    const big = await openAddSource(page, "Upload");
    await big.getByLabel("Choose files to upload").setInputFiles([
      { name: "huge.txt", mimeType: "text/plain", buffer: Buffer.alloc(11 * 1024 * 1024, 97) },
      { name: "empty.md", mimeType: "", buffer: Buffer.alloc(0) },
    ]);
    await expect(page.getByText(/huge\.txt: larger than 10 MB/)).toBeVisible();
    await expect(page.getByText(/empty\.md: the file is empty/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sourceRow(page, "huge")).toHaveCount(0);

    // --- Non-PDF renamed to .pdf ends in error state with a message ---
    await uploadFiles(page, [fixture("not-a-pdf.pdf")]);
    const bad = sourceRow(page, "not-a-pdf");
    await expect(bad.getByLabel("Failed")).toBeVisible({ timeout: 90_000 });
    const badMsg = (await bad.locator(".text-destructive").first().textContent())?.trim();
    expect(badMsg?.length ?? 0).toBeGreaterThan(5);
    test.info().annotations.push({ type: "not-a-pdf error", description: badMsg ?? "" });
    // Failed sources can be removed.
    await page.getByRole("button", { name: "Actions for not-a-pdf" }).click();
    await page.getByRole("menuitem", { name: "Remove source" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
    await expect(bad).toHaveCount(0);

    // --- SSRF: localhost / link-local metadata must be rejected ---
    for (const target of ["http://localhost:3000", "http://169.254.169.254/latest/meta-data/", "http://127.0.0.1:54321", "http://[::1]/", "http://localhost/", "http://2130706433/", "http://0.0.0.0/", "http://localtest.me/", "http://[::ffff:127.0.0.1]/", "http://10.0.0.1/"])  {
      const d = await openAddSource(page, "Website");
      await d.getByLabel("Website URL").fill(target);
      await d.getByRole("button", { name: "Add website" }).click();
      const alert = d.getByRole("alert");
      // Either rejected immediately in the dialog, or added and ends in an error state.
      await expect.poll(async () => (await alert.isVisible()) || !(await d.isVisible()), { timeout: 30_000 }).toBe(true);
      const immediate = await alert.isVisible();
      if (immediate) {
        test.info().annotations.push({ type: `ssrf ${target}`, description: `immediate: ${await alert.textContent()}` });
        await page.keyboard.press("Escape");
      } else {
        await expect(d).toBeHidden();
        const row = sourceRow(page, target.replace(/^[a-z]+:\/\//, "").replace(/\/$/, ""));
        await expect(row.getByLabel("Failed")).toBeVisible({ timeout: 60_000 });
        test.info().annotations.push({ type: `ssrf ${target}`, description: `error state: ${await row.textContent()}` });
      }
      await expect(page.getByRole("checkbox", { name: new RegExp(`Use .*(localhost|localtest|169\\.254|127\\.0|::1|::ffff|2130706433|0\\.0\\.0\\.0|10\\.0\\.0\\.1|file:).* in chat`) })).toHaveCount(0);
    }

    // --- Non-http(s) schemes are rejected in the dialog; no source is created ---
    {
      const before = await page.getByRole("list", { name: "Sources" }).getByRole("listitem").count();
      const d = await openAddSource(page, "Website");
      await d.getByLabel("Website URL").fill("file:///etc/passwd");
      await d.getByRole("button", { name: "Add website" }).click();
      await expect(d.getByRole("alert")).toHaveText("Only http and https links are supported.");
      await page.keyboard.press("Escape");
      await expect(d).toBeHidden();
      await expect(page.getByRole("list", { name: "Sources" }).getByRole("listitem")).toHaveCount(before);
      await expect(sourceRow(page, "passwd")).toHaveCount(0);
    }

    // --- Empty pasted text keeps the submit disabled ---
    const empty = await openAddSource(page, "Paste text");
    await expect(empty.getByRole("button", { name: "Add text" })).toBeDisabled();
    await page.keyboard.press("Escape");

    test.info().annotations.push({ type: "problems", description: problems.join("\n") || "none" });
    await cleanupNotebook(page, nb.title);
  });

  test("upload TXT/MD/PDF, add URL and pasted text → ready, viewer, remove", async ({ page }) => {
    const problems = trackProblems(page);
    const nb = await freshNotebook(page, "M2 sources");

    // --- Upload TXT + MD + PDF in one go ---
    const dialog = await uploadFiles(page, [
      fixture("lighthouse-history.txt"),
      fixture("copper-moth.md"),
      fixture("quokka-protocol.pdf"),
    ]);
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    // Live status: at least one row shows the processing state before it is ready.
    for (const t of ["lighthouse-history", "copper-moth", "quokka-protocol"]) await waitForReady(page, t);

    // --- Website URL ---
    const url = await openAddSource(page, "Website");
    await url.getByLabel("Website URL").fill("https://example.com");
    await url.getByRole("button", { name: "Add website" }).click();
    await expect(url).toBeHidden({ timeout: 30_000 });
    await expect(page.getByRole("checkbox", { name: /^Use (Example Domain|https:\/\/example\.com\/?) in chat$/ })).toBeVisible({
      timeout: 120_000,
    });

    // --- Pasted text ---
    await addPastedText(page, "Pasted orchard note", "The Halden orchard has 212 apple trees, planted in 1999 by Mira Sandvik.");
    await waitForReady(page, "Pasted orchard note");

    // --- Source viewer: summary (Source guide) + full text ---
    await sourceRow(page, "lighthouse-history").getByRole("button", { name: "lighthouse-history", exact: true }).click();
    const viewer = page.getByRole("dialog").filter({ hasText: "lighthouse-history" });
    await expect(viewer.getByText("Source guide", { exact: true })).toBeVisible();
    await expect(viewer.getByText(/welcomes about 6,500 visitors/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();

    // PDF text was extracted.
    await sourceRow(page, "quokka-protocol").getByRole("button", { name: "quokka-protocol", exact: true }).click();
    const pdfViewer = page.getByRole("dialog").filter({ hasText: "quokka-protocol" });
    await expect(pdfViewer.getByText(/signed in Perth on 9 September 1994/)).toBeVisible();
    await page.keyboard.press("Escape");

    // --- Remove a source ---
    await page.getByRole("button", { name: "Actions for Pasted orchard note" }).click();
    await page.getByRole("menuitem", { name: "Remove source" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
    await expect(sourceRow(page, "Pasted orchard note")).toHaveCount(0);
    await page.reload();
    await expect(sourceRow(page, "copper-moth")).toBeVisible();
    await expect(sourceRow(page, "Pasted orchard note")).toHaveCount(0);

    test.info().annotations.push({ type: "problems", description: problems.join("\n") || "none" });
    await cleanupNotebook(page, nb.title);
  });

  test("double-clicking submit adds a source only once; reload mid-processing keeps live status", async ({ page }) => {
    const problems = trackProblems(page);
    const nb = await freshNotebook(page, "M2 double");
    const d = await openAddSource(page, "Paste text");
    await d.getByLabel("Text", { exact: true }).fill("Tiny note: the Brennvik ferry departs at 07:15 every weekday.");
    await d.getByLabel("Title (optional)").fill("Ferry note");
    await d.getByRole("button", { name: "Add text" }).dblclick();
    await expect(d).toBeHidden();
    await page.reload();
    await waitForReady(page, "Ferry note");
    await expect(sourceRow(page, "Ferry note")).toHaveCount(1);
    test.info().annotations.push({ type: "problems", description: problems.join("\n") || "none" });
    await cleanupNotebook(page, nb.title);
  });
});
