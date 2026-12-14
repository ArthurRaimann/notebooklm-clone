import { describe, expect, it } from "vitest";
import { fitToBudget } from "./source-bundle";

const src = (title: string, len: number) => ({ title, content: "x".repeat(len) });

describe("fitToBudget", () => {
  it("keeps everything when it fits", () => {
    const { sources, truncated } = fitToBudget([src("a", 10), src("b", 20)], 100);
    expect(sources.map((s) => s.content.length)).toEqual([10, 20]);
    expect(truncated).toBe(false);
  });

  it("gives unused share of short sources to long ones", () => {
    const { sources, truncated } = fitToBudget([src("short", 10), src("long", 1000)], 100);
    expect(sources.map((s) => s.content.length)).toEqual([10, 90]);
    expect(truncated).toBe(true);
  });

  it("splits evenly when all sources are long, preserving order", () => {
    const { sources } = fitToBudget([src("a", 500), src("b", 500)], 100);
    expect(sources.map((s) => s.title)).toEqual(["a", "b"]);
    expect(sources.map((s) => s.content.length)).toEqual([50, 50]);
  });

  it("never exceeds the budget", () => {
    const input = [src("a", 37), src("b", 999), src("c", 5), src("d", 400)];
    const { sources } = fitToBudget(input, 300);
    expect(sources.reduce((n, s) => n + s.content.length, 0)).toBeLessThanOrEqual(300);
  });
});
