/** Single source of truth for model ids and AI limits. */
export const MODELS = {
  /** Chat answers, studio documents, podcast scripts. */
  main: "claude-sonnet-5-5",
  /** Cheap, fast work: per-source summaries, notebook guide. */
  fast: "claude-haiku-5-5",
  embedding: "text-embedding-3-small",
  tts: "gpt-4o-mini-tts",
} as const;

export const EMBEDDING_DIMENSIONS = 1536;

/** Server-side refusal fallback for Sonnet 5.5 (routes by refusal category). */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export const LIMITS = {
  /** Characters of a source sent to the summarizer (retrieval always uses the full text). */
  summaryInputChars: 120_000,
  /** Characters of all sources sent to whole-notebook generators (guide, studio, podcast). */
  notebookInputChars: 300_000,
  /** Chunks retrieved per chat question. */
  retrievalTopK: 8,
} as const;
