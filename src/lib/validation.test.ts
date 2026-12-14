import { describe, expect, it } from "vitest";
import { notebookTitleSchema, uuidSchema } from "./validation";

describe("notebookTitleSchema", () => {
  it("trims surrounding whitespace", () => {
    expect(notebookTitleSchema.parse("  My notes  ")).toBe("My notes");
  });

  it("rejects empty and whitespace-only titles", () => {
    expect(notebookTitleSchema.safeParse("").success).toBe(false);
    expect(notebookTitleSchema.safeParse("   ").success).toBe(false);
  });

  it("enforces the 200 character limit", () => {
    expect(notebookTitleSchema.safeParse("a".repeat(200)).success).toBe(true);
    expect(notebookTitleSchema.safeParse("a".repeat(201)).success).toBe(false);
  });

  it("accepts unicode titles", () => {
    expect(notebookTitleSchema.parse("Résumé 📓 研究")).toBe("Résumé 📓 研究");
  });
});

describe("uuidSchema", () => {
  it("accepts a v4 uuid", () => {
    expect(uuidSchema.safeParse("3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b").success).toBe(true);
  });

  it("rejects ids that could be used for injection or path tricks", () => {
    for (const bad of ["", "1", "../etc", "3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b' or 1=1"]) {
      expect(uuidSchema.safeParse(bad).success).toBe(false);
    }
  });
});
