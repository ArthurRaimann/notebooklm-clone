import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import { UserFacingError } from "./fetch-url";

const MAX_PDF_PAGES = 500;

/** Extracts text from a PDF. Scanned (image-only) PDFs yield no text. */
export async function extractPdfText(data: ArrayBuffer): Promise<string> {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(data));
  } catch {
    throw new UserFacingError("This file is not a valid PDF.");
  }
  if (pdf.numPages > MAX_PDF_PAGES) {
    throw new UserFacingError(`PDFs are limited to ${MAX_PDF_PAGES} pages.`);
  }
  const { text } = await extractText(pdf, { mergePages: false });
  // Keep page breaks as paragraph boundaries for the chunker.
  return (Array.isArray(text) ? text : [text]).join("\n\n");
}

export function decodeTextFile(data: ArrayBuffer): string {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(data);
  if (text.includes("\u0000")) throw new UserFacingError("This file does not look like a text file.");
  return text;
}
