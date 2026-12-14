import { describe, expect, it } from "vitest";
import { citedNumbers, linkCitations, usedCitations, type Citation, stripCitationMarkers } from "./citations";

const cite = (n: number): Citation => ({ n, chunkId: n, sourceId: "s", sourceTitle: "S", excerpt: `e${n}` });

describe("citedNumbers", () => {
  it("finds single and grouped citations in order", () => {
    expect(citedNumbers("A [2]. B [1, 3]. C [2;4].")).toEqual([2, 1, 3, 4]);
  });

  it("returns nothing when there are no citations", () => {
    expect(citedNumbers("No refs here [a] [].")).toEqual([]);
  });
});

describe("linkCitations", () => {
  const valid = new Set([1, 2, 3]);

  it("turns citations into anchor links", () => {
    expect(linkCitations("Fact [1].", valid)).toBe("Fact [1](#cite-1).");
  });

  it("splits grouped citations into separate links", () => {
    expect(linkCitations("Fact [1, 3].", valid)).toBe("Fact [1](#cite-1) [3](#cite-3).");
  });

  it("leaves unknown numbers untouched", () => {
    expect(linkCitations("Fact [9].", valid)).toBe("Fact [9].");
  });

  it("does not rewrite inside code", () => {
    expect(linkCitations("`arr[1]` and\n```\nx[2]\n```\nreal [2]", valid)).toBe(
      "`arr[1]` and\n```\nx[2]\n```\nreal [2](#cite-2)",
    );
  });

  it("does not touch existing markdown links", () => {
    expect(linkCitations("[1](https://example.com)", valid)).toBe("[1](https://example.com)");
  });
});

describe("usedCitations", () => {
  it("keeps only referenced passages", () => {
    expect(usedCitations("See [2] and [3].", [cite(1), cite(2), cite(3)]).map((c) => c.n)).toEqual([2, 3]);
  });
});

describe("stripCitationMarkers", () => {
  it("removes single and grouped markers", () => {
    expect(stripCitationMarkers("Grew by 12% [2]. Also true [1, 3].")).toBe("Grew by 12%. Also true.");
  });
  it("keeps markdown links and other brackets", () => {
    expect(stripCitationMarkers("See [docs](https://x.org) and [note] or [1](https://y.org).")).toBe(
      "See [docs](https://x.org) and [note] or [1](https://y.org).",
    );
  });
});
