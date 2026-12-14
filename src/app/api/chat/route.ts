import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { anthropic } from "@/lib/ai/clients";
import { FALLBACK_BETA, MODELS } from "@/lib/ai/models";
import { CHAT_SYSTEM_PROMPT, formatSourcesContext } from "@/lib/ai/prompts";
import { retrievePassages } from "@/lib/ai/retrieval";
import { encodeEvent } from "@/lib/chat-protocol";
import { usedCitations, type Citation, stripCitationMarkers } from "@/lib/citations";
import type { Json } from "@/lib/supabase/database.types";
import { getUser } from "@/lib/supabase/server";

export const maxDuration = 120;

const bodySchema = z.object({
  notebookId: z.uuid(),
  message: z.string().trim().min(1).max(4000),
  sourceIds: z.array(z.uuid()).max(50),
});

const HISTORY_TURNS = 10;

export async function POST(request: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not signed in." }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const { notebookId, message, sourceIds } = parsed.data;

  // RLS-scoped lookup doubles as the ownership check.
  const { data: notebook } = await supabase.from("notebooks").select("id").eq("id", notebookId).maybeSingle();
  if (!notebook) return Response.json({ error: "Notebook not found." }, { status: 404 });

  const { data: historyRows } = await supabase
    .from("messages")
    .select("role, content")
    .eq("notebook_id", notebookId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_TURNS * 2);
  // Empty turns would make the API reject every later request.
  const history = (historyRows ?? []).reverse().filter((m) => m.content.trim().length > 0);

  const { data: userRow, error: insertError } = await supabase
    .from("messages")
    .insert({ notebook_id: notebookId, user_id: user.id, role: "user", content: message })
    .select("id")
    .single();
  if (insertError || !userRow) return Response.json({ error: "Could not save your message." }, { status: 500 });
  // Without an answer, drop the question too so history keeps alternating turns.
  const discardQuestion = () => supabase.from("messages").delete().eq("id", userRow.id).eq("user_id", user.id);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Parameters<typeof encodeEvent>[0]) => controller.enqueue(encodeEvent(event));
      try {
        const citations: Citation[] = await retrievePassages(supabase, notebookId, sourceIds, message);
        send({ type: "citations", citations });

        const messages: Anthropic.Beta.BetaMessageParam[] = [
          ...history.map((m) => ({
            role: m.role,
            content: m.role === "assistant" ? stripCitationMarkers(m.content) : m.content,
          })),
          {
            role: "user",
            content: `${formatSourcesContext(citations)}\n\n<question>\n${message}\n</question>`,
          },
        ];

        const response = anthropic().beta.messages.stream(
          {
            model: MODELS.main,
            max_tokens: 8000,
            betas: [FALLBACK_BETA],
            fallbacks: "default",
            output_config: { effort: "low" },
            system: [{ type: "text", text: CHAT_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
            messages,
          },
          { signal: request.signal },
        );

        let answer = "";
        for await (const event of response) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            answer += event.delta.text;
            send({ type: "text", text: event.delta.text });
          }
        }
        const final = await response.finalMessage();
        if (final.stop_reason === "refusal") {
          const note = "\n\n_I can't help with that request._";
          answer += note;
          send({ type: "text", text: note });
        }

        if (!answer.trim()) {
          await discardQuestion();
          send({ type: "error", error: "The assistant returned no answer. Please try again." });
          return;
        }

        const used = usedCitations(answer, citations);
        const { data: saved } = await supabase
          .from("messages")
          .insert({
            notebook_id: notebookId,
            user_id: user.id,
            role: "assistant",
            content: answer,
            citations: used as unknown as Json,
          })
          .select("id")
          .single();

        send({ type: "done", messageId: saved?.id ?? null, citations: used });
      } catch (err) {
        await discardQuestion();
        if (!request.signal.aborted) {
          console.error("[chat] failed", err);
          send({ type: "error", error: "Something went wrong while answering. Please try again." });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Stream already cancelled by the client.
        }
      }
    },
  });

  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
