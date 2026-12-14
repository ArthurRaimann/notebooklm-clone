import { describe, expect, it } from "vitest";
import { encodeEvent, readEvents, type ChatStreamEvent } from "./chat-protocol";

function streamOf(parts: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const p of parts) controller.enqueue(p);
      controller.close();
    },
  });
}

describe("chat stream protocol", () => {
  it("round-trips events split at arbitrary byte boundaries", async () => {
    const events: ChatStreamEvent[] = [
      { type: "citations", citations: [] },
      { type: "text", text: "Grüße 👋 [1]" },
      { type: "done", messageId: "m1", citations: [] },
    ];
    const bytes = new Uint8Array(events.flatMap((e) => [...encodeEvent(e)]));
    // Split every 5 bytes, including inside multi-byte characters.
    const parts: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i += 5) parts.push(bytes.slice(i, i + 5));

    const received: ChatStreamEvent[] = [];
    for await (const e of readEvents(streamOf(parts))) received.push(e);
    expect(received).toEqual(events);
  });
});
