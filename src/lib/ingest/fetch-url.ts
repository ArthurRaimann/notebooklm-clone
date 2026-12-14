import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { Agent, fetch as undiciFetch, type Response as UndiciResponse } from "undici";
import { htmlToText } from "./html-text";
import { checkUrlShape, isPrivateAddress } from "./ssrf";

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

export class UserFacingError extends Error {}

/**
 * DNS lookup used for the actual TCP connection. Checking here (not before
 * fetch) closes the DNS-rebinding gap: the address we validate is the address
 * we connect to.
 */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    const list = addresses as unknown as LookupAddress[] | undefined;
    if (err || !list?.length) return callback(err ?? new Error("ENOTFOUND"), "", 4);
    if (list.some((a) => isPrivateAddress(a.address))) {
      return callback(Object.assign(new Error("Blocked private address"), { code: "EBLOCKED" }), "", 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

const ssrfSafeAgent = new Agent({ connect: { lookup: guardedLookup }, headersTimeout: TIMEOUT_MS, bodyTimeout: TIMEOUT_MS });

function describeFetchError(err: unknown): string {
  const cause = err instanceof Error ? (err.cause as { code?: string } | undefined) : undefined;
  if (err instanceof Error && err.name === "TimeoutError") return "The website took too long to respond.";
  if (cause?.code === "EBLOCKED") return "This address is not reachable.";
  if (cause?.code === "ENOTFOUND") return "The website could not be found.";
  return "The website could not be reached.";
}

/**
 * Fetches a public web page with redirect re-validation, a timeout and a size cap.
 * Every hop is checked statically (scheme, port, IP literals) and every
 * connection is checked at DNS-resolution time by `guardedLookup`.
 */
async function safeFetch(raw: string): Promise<{ body: string; contentType: string; finalUrl: string }> {
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = checkUrlShape(current);
    if (!check.ok) throw new UserFacingError(check.reason);

    const res = await undiciFetch(check.url, {
      redirect: "manual",
      dispatcher: ssrfSafeAgent,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "user-agent": "NotebookClone/1.0 (+source import)", accept: "text/html,text/plain;q=0.9,*/*;q=0.1" },
    }).catch((err: unknown) => {
      throw new UserFacingError(describeFetchError(err));
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel();
      if (!location) throw new UserFacingError("The website returned an invalid redirect.");
      current = new URL(location, check.url).toString();
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new UserFacingError(`The website responded with an error (${res.status}).`);
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(contentType)) {
      await res.body?.cancel();
      throw new UserFacingError("Only web pages (HTML or plain text) can be imported from a link.");
    }
    return { body: await readCapped(res), contentType, finalUrl: check.url.toString() };
  }
  throw new UserFacingError("Too many redirects.");
}

async function readCapped(res: UndiciResponse): Promise<string> {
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
  const text = (article?.content ? htmlToText(article.content) : "") || article?.textContent?.trim() || document.body?.textContent?.trim() || "";
  const title = article?.title?.trim() || document.title?.trim() || new URL(finalUrl).hostname;
  return { title, text, finalUrl };
}
