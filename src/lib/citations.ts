/** A retrieved passage the model may cite as [n]. Stored on assistant messages. */
export type Citation = {
  n: number;
  chunkId: number;
  sourceId: string;
  sourceTitle: string;
  excerpt: string;
};

const CITATION_GROUP = /\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\]/g;

/** All citation numbers used in a text, in order of first appearance. */
export function citedNumbers(text: string): number[] {
  const seen = new Set<number>();
  for (const match of text.matchAll(CITATION_GROUP)) {
    for (const part of match[1].split(/[,;]/)) seen.add(Number(part.trim()));
  }
  return [...seen];
}

/**
 * Rewrites "[1]" / "[1, 3]" into markdown links "[1](#cite-1)" so the renderer
 * can turn them into interactive chips. Unknown numbers are left as plain text.
 * Code spans and fenced blocks are not touched.
 */
export function linkCitations(text: string, valid: ReadonlySet<number>): string {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((segment, i) => {
      if (i % 2 === 1) return segment; // code
      return segment.replace(CITATION_GROUP, (whole, group: string, offset: number, full: string) => {
        // Already a markdown link label like "[1](...)" → leave alone.
        if (full[offset + whole.length] === "(") return whole;
        const nums = group.split(/[,;]/).map((p) => Number(p.trim()));
        if (!nums.every((n) => valid.has(n))) return whole;
        return nums.map((n) => `[${n}](#cite-${n})`).join(" ");
      });
    })
    .join("");
}

/** Keeps only the citations actually referenced in the answer. */
export function usedCitations(text: string, all: Citation[]): Citation[] {
  const used = new Set(citedNumbers(text));
  return all.filter((c) => used.has(c.n));
}

/**
 * Removes [n] / [1, 3] markers from an earlier answer before it is replayed as chat history.
 * Passage numbers are assigned per question, so old markers would point at the wrong passages.
 */
export function stripCitationMarkers(text: string): string {
  return text.replace(/[ \t]?\[\d+(?:\s*,\s*\d+)*\](?!\()/g, "");
}
