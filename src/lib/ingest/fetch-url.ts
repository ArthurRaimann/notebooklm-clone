import "server-only";
import { lookup } from "node:dns/promises";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { checkUrlShape, isPrivateAddress } from "./ssrf";

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

export class UserFacingError extends Error {}

/** Resolves the host and rejects it if any address is private (SSRF guard). */
async function assertPublicHost(url: URL) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new UserFacingError("The website could not be found.");
  }
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UserFacingError("This address is not reachable.");
  }
}

/**
 * Fetches a public web page with redirect re-validation, a timeout and a size cap.
 * Note: a DNS answer could still change between check and connect (rebinding);
 * acceptable here because responses are only parsed as text, never returned raw.
 */
async function safeFetch(raw: string): Promise<{ body: string; contentType: string; finalUrl: string }> {
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = checkUrlShape(current);
    if (!check.ok) throw new UserFacingError(check.reason);
    await assertPublicHost(check.url);

    const res = await fetch(check.url, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "NotebookClone/1.0 (+source import)", accept: "text/html,text/plain;q=0.9,*/*;q=0.1" },
    }).catch((err: unknown) => {
      throw new UserFacingError(
        err instanceof Error && err.name === "TimeoutError" ? "The website took too long to respond." : "The website could not be reached.",
      );
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new UserFacingError("The website returned an invalid redirect.");
      current = new URL(location, check.url).toString();
      continue;
    }
    if (!res.ok) throw new UserFacingError(`The website responded with an error (${res.status}).`);

    const contentType = res.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(contentType)) {
      throw new UserFacingError("Only web pages (HTML or plain text) can be imported from a link.");
    }
    return { body: await readCapped(res), contentType, finalUrl: check.url.toString() };
  }
  throw new UserFacingError("Too many redirects.");
}

async function readCapped(res: Response): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) throw new UserFacingError("The page is too large to import.");
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new UserFacingError("The page is too large to import.");
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}

/** Downloads a page and extracts the readable article text. */
export async function fetchWebPage(url: string): Promise<{ title: string; text: string; finalUrl: string }> {
  const { body, contentType, finalUrl } = await safeFetch(url);
  if (contentType.includes("text/plain")) {
    return { title: new URL(finalUrl).hostname, text: body, finalUrl };
  }
  const { document } = parseHTML(body);
  const article = new Readability(document as unknown as Document).parse();
  const text = article?.textContent?.trim() || document.body?.textContent?.trim() || "";
  const title = article?.title?.trim() || document.title?.trim() || new URL(finalUrl).hostname;
  return { title, text, finalUrl };
}
