import "server-only";
import { openai } from "./clients";
import { EMBEDDING_DIMENSIONS, MODELS } from "./models";

const BATCH_SIZE = 96;

/** Embeds texts in batches; output order matches input order. */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const res = await openai().embeddings.create({ model: MODELS.embedding, input: batch });
    const sorted = [...res.data].sort((a, b) => a.index - b.index);
    for (const d of sorted) {
      if (d.embedding.length !== EMBEDDING_DIMENSIONS) throw new Error("Unexpected embedding size");
      out.push(d.embedding);
    }
  }
  return out;
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embedTexts([text]);
  return vector;
}

/** pgvector text representation, accepted by PostgREST for vector columns/args. */
export function toPgVector(vector: number[]): string {
  return `[${vector.join(",")}]`;
}
