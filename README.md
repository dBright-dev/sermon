# Sanctuary — Sermon Workspace (Phase 1 MVP)

React + Vite + Supabase. Auth, sermon CRUD, structured editor with autosave,
system/user templates, version snapshots, tags + full-text search, DOCX /
Markdown / print-PDF / pulpit-notes export, and read-only share links.

## Setup
1. Create a Supabase project. In **SQL Editor**, run `supabase/migrations/001_init.sql`.
2. Auth → URL configuration: add `http://localhost:5173` (and your production URL) as redirect URLs.
   Optional: enable the Google provider.
3. `cp .env.example .env` and fill in the project URL + anon key.
4. `npm install && npm run dev`

## Deploy
`npm run build` and host `dist/`. Configure an SPA fallback (all paths → `index.html`)
so `/s/:token` and `/sermons/:id` work on refresh (Netlify `_redirects`: `/* /index.html 200`).

## Notes
- Share links resolve through the `get_shared_sermon` RPC (security definer); sermon rows are never public.
  Password-protected links need an Edge Function and are not in this MVP.
- Phase 2 tables (`sermon_collaborators`, `comments`, `series`) and their RLS are already in the schema; UI is not built yet.
# sermon
