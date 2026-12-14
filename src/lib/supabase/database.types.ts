// Mirrors supabase/migrations. Regenerate with `pnpm db:types` after schema changes.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Row<T> = T;
type Insert<T, Optional extends keyof T> = Omit<T, Optional> & Partial<Pick<T, Optional>>;

export type SourceType = "pdf" | "text" | "markdown" | "url";
export type JobStatus = "processing" | "ready" | "error";
export type NoteKind = "note" | "saved_response" | "study_guide" | "faq" | "briefing" | "timeline";

type NotebookRow = {
  id: string;
  user_id: string;
  title: string;
  emoji: string;
  overview: string | null;
  suggested_questions: Json;
  overview_updated_at: string | null;
  created_at: string;
  updated_at: string;
};
type SourceRow = {
  id: string;
  notebook_id: string;
  user_id: string;
  type: SourceType;
  title: string;
  url: string | null;
  storage_path: string | null;
  content: string | null;
  summary: string | null;
  topics: string[];
  status: JobStatus;
  error: string | null;
  char_count: number | null;
  created_at: string;
  updated_at: string;
};
type ChunkRow = {
  id: number;
  source_id: string;
  notebook_id: string;
  user_id: string;
  chunk_index: number;
  content: string;
  embedding: string;
};
type MessageRow = {
  id: string;
  notebook_id: string;
  user_id: string;
  role: "user" | "assistant";
  content: string;
  citations: Json;
  created_at: string;
};
type NoteRow = {
  id: string;
  notebook_id: string;
  user_id: string;
  kind: NoteKind;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
};
type AudioOverviewRow = {
  id: string;
  notebook_id: string;
  user_id: string;
  status: JobStatus;
  script: Json | null;
  storage_path: string | null;
  duration_seconds: number | null;
  error: string | null;
  created_at: string;
  updated_at: string;
};

type Relationship<Fk extends string, Col extends string, Ref extends string> = {
  foreignKeyName: Fk;
  columns: [Col];
  isOneToOne: false;
  referencedRelation: Ref;
  referencedColumns: ["id"];
};
type NotebookChild<T extends string> = [Relationship<`${T}_notebook_id_fkey`, "notebook_id", "notebooks">];

type Table<R, Optional extends keyof R, Rel extends unknown[] = []> = {
  Row: Row<R>;
  Insert: Insert<R, Optional>;
  Update: Partial<R>;
  Relationships: Rel;
};

export type Database = {
  public: {
    Tables: {
      notebooks: Table<
        NotebookRow,
        | "id"
        | "user_id"
        | "title"
        | "emoji"
        | "overview"
        | "suggested_questions"
        | "overview_updated_at"
        | "created_at"
        | "updated_at"
      >;
      sources: Table<
        SourceRow,
        | "id"
        | "user_id"
        | "url"
        | "storage_path"
        | "content"
        | "summary"
        | "topics"
        | "status"
        | "error"
        | "char_count"
        | "created_at"
        | "updated_at",
        NotebookChild<"sources">
      >;
      chunks: Table<
        ChunkRow,
        "id",
        [...NotebookChild<"chunks">, Relationship<"chunks_source_id_fkey", "source_id", "sources">]
      >;
      messages: Table<MessageRow, "id" | "user_id" | "citations" | "created_at", NotebookChild<"messages">>;
      notes: Table<
        NoteRow,
        "id" | "user_id" | "kind" | "title" | "content" | "created_at" | "updated_at",
        NotebookChild<"notes">
      >;
      audio_overviews: Table<
        AudioOverviewRow,
        | "id"
        | "user_id"
        | "status"
        | "script"
        | "storage_path"
        | "duration_seconds"
        | "error"
        | "created_at"
        | "updated_at",
        NotebookChild<"audio_overviews">
      >;
    };
    Views: { [_ in never]: never };
    Functions: {
      match_chunks: {
        Args: {
          query_embedding: string;
          p_notebook_id: string;
          p_source_ids?: string[] | null;
          match_count?: number;
        };
        Returns: {
          id: number;
          source_id: string;
          chunk_index: number;
          content: string;
          similarity: number;
        }[];
      };
      owns_notebook: { Args: { nb: string }; Returns: boolean };
    };
    Enums: { source_type: SourceType; job_status: JobStatus };
    CompositeTypes: { [_ in never]: never };
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
