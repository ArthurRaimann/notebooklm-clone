# Plan — NotebookLM clone

## Stack

| Layer | Choice |
|---|---|
| App | Next.js 16 (App Router, Server Actions, Route Handlers), React 19, TypeScript strict |
| UI | Tailwind CSS 4, shadcn/ui, lucide icons |
| Data | Supabase — Auth, Postgres + pgvector, Storage, Row Level Security |
| AI | Official Anthropic SDK: Claude Sonnet 5.5 (chat, studio, podcast script) + Haiku 5.5 (summaries) · OpenAI SDK (embeddings `text-embedding-3-small`, TTS `gpt-4o-mini-tts`) |
| Quality | Vitest, Playwright, ESLint, GitHub Actions, gitleaks |
| Hosting | Vercel (app) + Supabase Cloud (db/auth/storage) |

## Architecture

```
Browser ── Server Components / Server Actions / Route Handlers (Vercel)
               │                    │
               │                    ├── Claude  (chat stream, summaries, studio, podcast script)
               │                    └── OpenAI  (embeddings, text-to-speech)
               ▼
           Supabase: auth.users · notebooks · sources · chunks(vector) · messages · notes · audio_overviews
                     Storage buckets: sources (uploads), audio (generated mp3)
```

**Ingestion:** upload/URL/text → `sources` row (`processing`) → `after()` job: extract text →
chunk (~1 000 tokens, overlap) → embed in batches → insert `chunks` → summary via Claude →
status `ready` (or `error` with message).

**Chat (RAG):** question → embed → `match_chunks` RPC (cosine, filtered by notebook + selected
sources) → top-k chunks as numbered, delimited context → Claude streams an answer with `[n]`
citations → client renders citation chips that open the cited passage.

## Milestones & acceptance criteria

### M0 — Foundation
- Repo with skills, plan, CI (typecheck, lint, unit, build, gitleaks), `.env.example`.
- Supabase project linked, migrations apply cleanly; Vercel project deploys `main`.

### M1 — Auth & notebooks
- Sign up / sign in / sign out with email + password; protected routes redirect to `/login`.
- Notebook list (grid) with create, rename, delete; empty state.
- A user can never see or change another user's notebooks (RLS, verified with 2 users).

### M2 — Sources
- Add PDF/TXT/MD upload (≤ 10 MB), website URL, pasted text to a notebook.
- Status shown live (processing → ready / error with message); failed sources can be removed.
- Each ready source has an AI summary + key topics; source viewer shows the full text.
- URL fetch is SSRF-safe; uploads validated by type and size.

### M3 — Chat
- Ask questions; answer streams; answer only uses selected sources and says so when the
  sources do not contain the answer.
- Inline citations `[1]` are clickable and show the exact cited passage + source name.
- Suggested questions; chat history persists per notebook; clear chat.

### M4 — Studio & notes
- Notebook guide: overview summary of all sources + suggested questions.
- Generate: Study guide, FAQ, Briefing doc, Timeline (markdown, saved as notes).
- Notes: create, edit, delete; "Save to note" on any chat answer.

### M5 — Audio overview
- Generate a two-host conversational podcast script from the sources (Claude), synthesize
  with two OpenAI TTS voices, store mp3 in Storage, play it in the Studio panel.
- Progress state while generating; regenerate replaces the old file.

### M6 — Polish & delivery
- Playwright E2E for the core flow (sign in → notebook → source → chat with citation).
- README: features, architecture diagram, local setup, deployment, AI workflow (skills loop).
- Live deployment verified; Loom narration script + demo recording.

## Quality loop (per milestone)

```
developer ──► reviewer ─┐
    ▲        tester ────┤  both PASS? ── yes ──► commit + push + tag mN
    └──── findings ◄────┘  no (max 3 rounds, then escalate to Arthur)
```
Skills: `.claude/skills/{developer,reviewer,tester}/SKILL.md`.
