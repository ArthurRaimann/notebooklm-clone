export type ChunkOptions = {
  /** Target chunk size in characters (~4 chars per token → ~900 tokens). */
  targetChars?: number;
  /** Characters repeated from the end of the previous chunk for context continuity. */
  overlapChars?: number;
};

/** Collapses noisy whitespace from PDFs/HTML while keeping paragraph breaks. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Splits text into overlapping chunks, preferring paragraph, then sentence,
 * then word boundaries so retrieved passages read naturally as citations.
 */
export function chunkText(text: string, { targetChars = 3500, overlapChars = 400 }: ChunkOptions = {}): string[] {
  if (overlapChars >= targetChars) throw new Error("overlapChars must be smaller than targetChars");
  const clean = normalizeText(text);
  if (!clean) return [];
  if (clean.length <= targetChars) return [clean];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + targetChars, clean.length);
    if (end < clean.length) end = findBreak(clean, start, end);
    const chunk = clean.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= clean.length) break;
    // Step back for overlap, but always make progress.
    const next = end - overlapChars;
    start = next > start ? alignToWord(clean, next) : end;
  }
  return chunks;
}

/** Best boundary in the last 40% of the window: paragraph > sentence > word. */
function findBreak(text: string, start: number, end: number): number {
  const minEnd = start + Math.floor((end - start) * 0.6);
  const window = text.slice(minEnd, end);
  const paragraph = window.lastIndexOf("\n\n");
  if (paragraph !== -1) return minEnd + paragraph + 2;
  const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "), window.lastIndexOf("\n"));
  if (sentence !== -1) return minEnd + sentence + 1;
  const space = window.lastIndexOf(" ");
  if (space !== -1) return minEnd + space + 1;
  return end;
}

function alignToWord(text: string, index: number): number {
  const space = text.indexOf(" ", index);
  return space !== -1 && space - index < 50 ? space + 1 : index;
}
