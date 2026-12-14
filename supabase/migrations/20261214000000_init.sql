-- NotebookLM clone — initial schema
-- Every table is owned by a user and protected by Row Level Security.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Notebooks
-- ---------------------------------------------------------------------------
create table public.notebooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default 'Untitled notebook' check (char_length(title) between 1 and 200),
  emoji text not null default '📓',
  -- Notebook guide (generated): overview of all sources + suggested questions
  overview text,
  suggested_questions jsonb not null default '[]'::jsonb,
  overview_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notebooks_user_id_idx on public.notebooks (user_id, updated_at desc);
create trigger notebooks_updated_at before update on public.notebooks
  for each row execute function public.set_updated_at();

-- Ownership check used by child-table policies. SECURITY INVOKER: RLS on notebooks applies.
create or replace function public.owns_notebook(nb uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.notebooks n where n.id = nb and n.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Sources
-- ---------------------------------------------------------------------------
create type public.source_type as enum ('pdf', 'text', 'markdown', 'url');
create type public.job_status as enum ('processing', 'ready', 'error');

create table public.sources (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null references public.notebooks (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type public.source_type not null,
  title text not null check (char_length(title) between 1 and 300),
  url text,
  storage_path text,
  content text,
  summary text,
  topics text[] not null default '{}',
  status public.job_status not null default 'processing',
  error text,
  char_count integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sources_notebook_idx on public.sources (notebook_id, created_at);
create trigger sources_updated_at before update on public.sources
  for each row execute function public.set_updated_at();

-- A source never moves between notebooks: chunks denormalize notebook_id/user_id.
create or replace function public.prevent_source_move()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.notebook_id is distinct from old.notebook_id
     or new.user_id is distinct from old.user_id
     or new.storage_path is distinct from old.storage_path then
    raise exception 'sources.notebook_id, user_id and storage_path are immutable';
  end if;
  return new;
end $$;
create trigger sources_immutable_owner before update on public.sources
  for each row execute function public.prevent_source_move();

-- ---------------------------------------------------------------------------
-- Chunks (embeddings for retrieval)
-- ---------------------------------------------------------------------------
create table public.chunks (
  id bigint generated always as identity primary key,
  source_id uuid not null references public.sources (id) on delete cascade,
  notebook_id uuid not null references public.notebooks (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  embedding extensions.vector(1536) not null,
  unique (source_id, chunk_index)
);
create index chunks_notebook_idx on public.chunks (notebook_id);
create index chunks_embedding_idx on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- Chat messages
-- ---------------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null references public.notebooks (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  -- [{ n, chunkId, sourceId, sourceTitle, excerpt }]
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index messages_notebook_idx on public.messages (notebook_id, created_at);

-- ---------------------------------------------------------------------------
-- Notes (user notes, saved chat answers, generated studio documents)
-- ---------------------------------------------------------------------------
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null references public.notebooks (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'note'
    check (kind in ('note', 'saved_response', 'study_guide', 'faq', 'briefing', 'timeline')),
  title text not null default 'New note' check (char_length(title) between 1 and 300),
  content text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notes_notebook_idx on public.notes (notebook_id, created_at desc);
create trigger notes_updated_at before update on public.notes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Audio overviews (one per notebook)
-- ---------------------------------------------------------------------------
create table public.audio_overviews (
  id uuid primary key default gen_random_uuid(),
  notebook_id uuid not null unique references public.notebooks (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status public.job_status not null default 'processing',
  -- [{ speaker: 'A' | 'B', text }]
  script jsonb,
  storage_path text,
  duration_seconds integer,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger audio_overviews_updated_at before update on public.audio_overviews
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.notebooks enable row level security;
alter table public.sources enable row level security;
alter table public.chunks enable row level security;
alter table public.messages enable row level security;
alter table public.notes enable row level security;
alter table public.audio_overviews enable row level security;

create policy "own notebooks" on public.notebooks
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "own sources" on public.sources
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and public.owns_notebook(notebook_id)
    -- uploads must live in the owner's folder for this notebook
    and (storage_path is null or storage_path like (select auth.uid())::text || '/' || notebook_id::text || '/%')
  );

-- Chunks are written by the server (service role) only; users may read their own.
create policy "read own chunks" on public.chunks
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "own messages" on public.messages
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_notebook(notebook_id));

create policy "own notes" on public.notes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_notebook(notebook_id));

create policy "own audio overviews" on public.audio_overviews
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_notebook(notebook_id));

-- ---------------------------------------------------------------------------
-- Retrieval: cosine similarity search, RLS-scoped (SECURITY INVOKER)
-- ---------------------------------------------------------------------------
create or replace function public.match_chunks(
  query_embedding extensions.vector(1536),
  p_notebook_id uuid,
  p_source_ids uuid[] default null,
  match_count integer default 8
)
returns table (id bigint, source_id uuid, chunk_index integer, content text, similarity double precision)
language sql stable
set search_path = public, extensions
-- HNSW filters after the index scan; iterative scans keep going until enough
-- rows match the notebook/source filter (pgvector >= 0.8).
set hnsw.iterative_scan = relaxed_order
as $$
  select c.id, c.source_id, c.chunk_index, c.content,
         1 - (c.embedding <=> query_embedding) as similarity
  from public.chunks c
  where c.notebook_id = p_notebook_id
    and (p_source_ids is null or c.source_id = any (p_source_ids))
  order by c.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 20);
$$;

-- ---------------------------------------------------------------------------
-- Storage: private buckets, objects stored under "<user_id>/..."
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('sources', 'sources', false, 10485760, array['application/pdf', 'text/plain', 'text/markdown', 'text/x-markdown']),
  ('audio', 'audio', false, 52428800, array['audio/mpeg'])
on conflict (id) do nothing;

create policy "read own source files" on storage.objects
  for select to authenticated
  using (bucket_id in ('sources', 'audio') and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "upload own source files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'sources' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "delete own files" on storage.objects
  for delete to authenticated
  using (bucket_id in ('sources', 'audio') and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- Realtime: live processing status in the UI (RLS applies to subscribers)
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.sources, public.audio_overviews, public.notebooks;
