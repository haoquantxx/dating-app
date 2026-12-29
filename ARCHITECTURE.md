# Architecture — MutualGrid (`dating-app`)

Follows the portfolio-wide layered architecture:
- `src/server.js` — HTTP server & static asset allowlist (port `8791` default).
- `src/api/routes.js` — Thin HTTP route handlers only; **never imports `src/db/` directly**.
- `src/services/` — Pure domain rules (`visibility.js`, `compatibility.js`, `music-taste.js`, `vibe.js`, `profile.js`, `messaging.js`, `billing.js`, `support.js`, `jobs.js`).
- `src/db/` — `dating-store.js` (local JSON state) and `supabase-store.js` (Supabase Auth & RLS REST client).
- `src/ai/index.js` — Single AI provider switch (`gemini` | `openai` | `anthropic`) with safe fallback.
- `src/worker.js` + `src/jobs/handlers/vibe-analysis.js` — Standalone background worker for photo vibe extraction & moderation safety reviews.
- `supabase/schema.sql` — PostgreSQL schema with `ENABLE` + `FORCE ROW LEVEL SECURITY` on all 8 tables.
