import { parseHTML } from "linkedom";

const BLOCK_TAGS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DIV", "DL", "DT", "FIGCAPTION", "FIGURE", "FOOTER",
  "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION",
  "TABLE", "TD", "TH", "TR", "UL",
]);

/**
 * Converts article HTML to readable plain text: source-code line breaks become spaces,
 * <br> becomes a line break and block elements become paragraphs. (textContent alone keeps
 * the HTML's hard-wrapped lines and glues adjacent blocks together.)
 */
export function htmlToText(html: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  const body = document.body;
  if (!body) return "";

  const walker = document.createTreeWalker(body, 4 /* NodeFilter.SHOW_TEXT */);
  const textNodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) textNodes.push(n as Text);
  for (const node of textNodes) {
    if (!node.parentElement?.closest("pre")) node.data = node.data.replace(/\s+/g, " ");
  }
  for (const br of [...body.querySelectorAll("br")]) br.replaceWith(document.createTextNode("\n"));
  for (const el of [...body.querySelectorAll("*")]) {
    if (!BLOCK_TAGS.has(el.tagName)) continue;
    el.before(document.createTextNode("\n\n"));
    el.after(document.createTextNode("\n\n"));
  }
  return (body.textContent ?? "")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
