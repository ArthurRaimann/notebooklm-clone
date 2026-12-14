import type { Citation } from "@/lib/citations";

/** Newline-delimited JSON events streamed from /api/chat to the browser. */
export type ChatStreamEvent =
  | { type: "citations"; citations: Citation[] }
  | { type: "text"; text: string }
  | { type: "done"; messageId: string | null; citations: Citation[] }
  | { type: "error"; error: string };

export function encodeEvent(event: ChatStreamEvent): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(event)}\n`);
}

/** Parses a byte stream of NDJSON events, tolerating chunk boundaries mid-line. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line) as ChatStreamEvent;
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) yield JSON.parse(buffer) as ChatStreamEvent;
}
