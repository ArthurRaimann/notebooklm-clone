import { describe, expect, it } from "vitest";
import { chunkText, normalizeText } from "./chunking";

describe("normalizeText", () => {
  it("collapses whitespace but keeps paragraph breaks", () => {
    expect(normalizeText("a  \t b\r\n\r\n\r\n\nc\u0000")).toBe("a b\n\nc");
  });
});

describe("chunkText", () => {
  it("returns nothing for empty input", () => {
    expect(chunkText("   \n ")).toEqual([]);
  });

  it("returns a single chunk for short text", () => {
    expect(chunkText("Hello world.")).toEqual(["Hello world."]);
  });

  it("splits long text into bounded, overlapping chunks covering everything", () => {
    const sentences = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} talks about topic ${i % 7}.`);
    const text = sentences.join(" ");
    const chunks = chunkText(text, { targetChars: 1000, overlapChars: 100 });

    expect(chunks.length).toBeGreaterThan(10);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1000);
    // Every sentence appears in at least one chunk.
    for (const s of sentences) expect(chunks.some((c) => c.includes(s))).toBe(true);
    // Consecutive chunks overlap.
    expect(chunks[1].slice(0, 30)).not.toBe(chunks[0].slice(0, 30));
  });

  it("prefers paragraph boundaries", () => {
    const para = "x".repeat(700);
    const chunks = chunkText(`${para}\n\n${para}\n\n${para}`, { targetChars: 1000, overlapChars: 50 });
    expect(chunks[0]).toBe(para);
  });

  it("terminates on text without any whitespace", () => {
    const chunks = chunkText("a".repeat(5000), { targetChars: 1000, overlapChars: 100 });
    expect(chunks.join("").length).toBeGreaterThanOrEqual(5000);
  });

  it("rejects an overlap that is not smaller than the target", () => {
    expect(() => chunkText("abc", { targetChars: 100, overlapChars: 100 })).toThrow();
  });
});
