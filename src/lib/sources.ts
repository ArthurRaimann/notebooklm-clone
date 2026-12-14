import type { SourceType } from "@/lib/supabase/database.types";

/** Shared (client + server) rules for source uploads. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_SOURCES_PER_NOTEBOOK = 50;
export const MAX_PASTED_CHARS = 500_000;
/** A source still "processing" after this long is considered stuck (job lost). */
export const STUCK_AFTER_MS = 10 * 60 * 1000;

export const UPLOAD_TYPES = {
  pdf: { type: "pdf", mime: "application/pdf" },
  txt: { type: "text", mime: "text/plain" },
  md: { type: "markdown", mime: "text/markdown" },
  markdown: { type: "markdown", mime: "text/markdown" },
} as const satisfies Record<string, { type: SourceType; mime: string }>;

export type UploadExtension = keyof typeof UPLOAD_TYPES;

export const ACCEPT_ATTRIBUTE = ".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown";

export function uploadInfo(fileName: string) {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  return ext in UPLOAD_TYPES ? UPLOAD_TYPES[ext as UploadExtension] : null;
}

/** Storage object name: <user>/<notebook>/<random>.<ext> — the first folder is enforced by storage RLS. */
export function storagePathFor(userId: string, notebookId: string, fileName: string): string {
  const ext = fileName.toLowerCase().split(".").pop() ?? "bin";
  return `${userId}/${notebookId}/${crypto.randomUUID()}.${ext}`;
}

export function isStuck(status: string, createdAt: string, now = Date.now()): boolean {
  return status === "processing" && now - new Date(createdAt).getTime() > STUCK_AFTER_MS;
}
