# Notebook — a NotebookLM-style research assistant

Upload your sources (PDFs, websites, text, Markdown), then chat with them. Every answer is grounded in your sources and cites the exact passages it uses. Generate study guides, FAQs, briefing docs, timelines and a two-host **Audio Overview** podcast from your material.

> Built as a take-home project: a NotebookLM clone with Next.js, TypeScript and Supabase, developed with an AI-assisted developer → reviewer → tester loop.

**Live demo:** https://notebooklm-clone-rho.vercel.app

## Features

| Area | What it does |
|---|---|
| **Notebooks** | Email/password auth, create / rename / delete notebooks, per-user isolation via Row Level Security |
| **Sources** | PDF, TXT, Markdown upload (≤ 10 MB, direct-to-storage), website import (readability extraction, SSRF-safe), pasted text. Live processing status, retry, per-source AI summary + key topics, full-text viewer |
| **Chat (RAG)** | Streaming answers from the selected sources only, inline citations `[1]` with hover preview; clicking a citation opens the source with the passage highlighted. Notebook overview + suggested questions, persistent history |
| **Studio** | One-click Study guide, FAQ, Briefing doc, Timeline (saved as notes). Notes with Markdown editor; "Save to note" on any answer |
| **Audio Overview** | Claude writes a natural two-host conversation, OpenAI TTS voices it with two speakers; player + transcript |

## Architecture

```
Browser (Next.js App Router · React 19 · Tailwind · shadcn/ui)
   │  Server Components · Server Actions · Route Handler (NDJSON streaming)
   ▼
Next.js on Vercel ──► Claude (Anthropic SDK)  chat · summaries · studio · podcast script
   │               └► OpenAI                  embeddings (text-embedding-3-small) · TTS
   ▼
Supabase  Auth · Postgres + pgvector · Storage (private buckets) · Realtime · RLS
```

**Ingestion** — `sources` row (`processing`) → background job via `after()`: extract text (unpdf / Readability) → chunk (~900 tokens, overlap, paragraph-aware) → embed in batches → `chunks` (pgvector, HNSW) → Claude Haiku summary → `ready`. The UI updates live through Supabase Realtime with a polling fallback.

**Chat** — question → embedding → `match_chunks` RPC (cosine similarity, `SECURITY INVOKER` so RLS applies, filtered by notebook + selected sources) → top-k passages as numbered, XML-escaped context → Claude Sonnet streams an answer with `[n]` citations → only the cited passages are stored with the message.

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Cache Components / PPR, `proxy.ts`), React 19, TypeScript strict |
| UI | Tailwind CSS 4, shadcn/ui (Base UI), lucide, react-markdown |
| Data | Supabase Postgres + pgvector, Auth, Storage, Realtime |
| AI | `claude-sonnet-5-5` (chat, studio, podcast; server-side refusal fallback), `claude-haiku-5-5` (summaries, notebook guide), OpenAI `text-embedding-3-small`, `gpt-4o-mini-tts` |
| Quality | Vitest, Playwright, ESLint, GitHub Actions, gitleaks |

## Security

- **Row Level Security on every table**; child rows can only be created inside notebooks you own. Storage objects live under `<user_id>/…` with folder-scoped policies.
- **Secrets stay server-side**: validated with Zod, imported only from `server-only` modules. Only `.env.example` is committed; gitleaks runs as a pre-commit hook and in CI.
- **SSRF protection** for website import: scheme/port/IP-literal checks plus a connection-time DNS guard (blocks private, loopback, link-local and metadata addresses, also after DNS rebinding); redirects re-validated; size and time limits.
- **Prompt-injection hardening**: source text is XML-escaped inside delimited blocks and declared untrusted; model Markdown is rendered without raw HTML and without remote images (no exfiltration channel).
- Input validation with Zod on every Server Action and route; provider errors are never shown to users.

## Local setup

Requirements: Node ≥ 22, pnpm, a Supabase project, Anthropic and OpenAI API keys.

```bash
pnpm install
cp .env.example .env.local        # fill in the values
# apply the schema: paste supabase/migrations/*.sql into the Supabase SQL editor,
# or: pnpm exec supabase link --project-ref <ref> && pnpm exec supabase db push
pnpm dev
```

In Supabase → Authentication → Email, disable "Confirm email" for instant sign-up (optional).

| Script | Purpose |
|---|---|
| `pnpm dev` / `pnpm build` | develop / production build |
| `pnpm typecheck` · `pnpm lint` | static checks |
| `pnpm test` | unit tests (Vitest) |
| `pnpm test:e2e` | end-to-end tests (Playwright, needs `.env.local`) |

## How it was built — AI-assisted workflow

The project was built with Claude Code using three project skills in [`.claude/skills`](.claude/skills):

- **developer** — implements one milestone from [`docs/PLAN.md`](docs/PLAN.md) against fixed conventions (strict types, Zod at every boundary, auth + RLS, secrets handling).
- **reviewer** — read-only review of the diff (security → correctness → architecture → UX) returning `PASS` or numbered findings.
- **tester** — static gates, unit/E2E tests per acceptance criterion and an exploratory run of the real app.

Each milestone loops developer → reviewer + tester → fixes until both pass. The reviews caught real issues, e.g. a DNS-rebinding SSRF bypass, an image-based prompt-injection exfiltration channel, a PKCE email-confirmation bug and a retry race condition — all fixed with tests.

## Known limitations

- Background processing uses `after()` (best effort). A lost job is detected after 10 minutes and can be retried from the UI; a durable queue (e.g. Vercel Workflow) would be the next step.
- Scanned PDFs without a text layer are not OCR'd.
- Audio Overview takes 1–3 minutes and is generated in one language (the sources' dominant language).
