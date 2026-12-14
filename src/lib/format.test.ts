import { describe, expect, it } from "vitest";
import { formatDate } from "./format";

describe("formatDate", () => {
  it("formats ISO timestamps", () => {
    expect(formatDate("2026-12-14T12:00:00Z")).toBe("Dec 14, 2026");
  });

  it("returns an empty string for invalid input", () => {
    expect(formatDate("not a date")).toBe("");
  });
});
