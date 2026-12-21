# Sanctuary: Sermon Workspace

React + Vite + Supabase. Sermon editor with autosave, templates, folders and file uploads,
series and calendar, collaboration with roles and comments, version history, and export.
Three themes (Sanctuary, Ink & Ember, Dusk Liturgy), each with light and dark.

## Setup
1. Create a Supabase project. In the **SQL Editor**, run these in order:
   `001_init.sql`, `002_files_folders.sql`, `003_phase2.sql`, `004_realtime.sql` (all in `supabase/migrations/`).
2. Auth → URL configuration: add `http://localhost:5173` and your production URL as redirect URLs.
   Optional: enable the Google provider.
3. `cp .env.example .env` and fill in the project URL and anon key.
4. `npm install && npm run dev`

## What is in it
- **Sermons:** structured editor with prompts, outline or manuscript mode, autosave, tags, status, word count and speaking time.
- **Library:** nested folders holding sermons and uploaded files together. Upload PDF, Word, PowerPoint, Excel, images, audio and video.
  Drag items onto folders to move them, drag files from your desktop to upload, bulk move and delete, preview before download,
  and "Open as sermon" for .docx, .md and .txt.
- **Series and calendar:** ordered series, a month calendar, and the previous sermon's big idea shown in the editor.
- **Collaboration:** invite people by email as Editor, Commenter or Viewer; "Shared with me"; comments per section.
  Saves are checked against the last version you saw, so two people editing cannot silently overwrite each other.
- **Live co-editing:** open the same sermon in two places and changes appear within about a second of each save. Avatars show who is here, and a badge shows which section someone is editing.
  Different sections merge automatically. If two people change the same section, you choose "Use theirs" or "Keep mine" (keeping yours stores theirs as a version first), and saving pauses until you choose.
- **Version history:** named snapshots, an automatic snapshot every 30 minutes while editing, compare and restore.
- **Export:** Word, Markdown, print/PDF, and pulpit notes. Read-only share links need no account.

## Notes and limits
- Invited people must already have signed in once. The invite looks them up by email on the server.
- Supabase free projects cap each stored object at 50 MB. The per-type limits in the app (video 200 MB, audio 100 MB) need a plan that allows them.
- Uploads show per-file state (ready, uploading, uploaded, failed with retry) but not a percentage, because supabase-js does not report upload progress.
- Storage quota is 5 GB per user (`QUOTA_BYTES` in `src/lib/files.js`).
- Files cannot be shared by link yet. Sermon links work; file links need an Edge Function to mint signed URLs.
- Live editing is save-based, not keystroke-level: people see each other's work after autosave (about 1 second), not letter by letter. Merging is per section; the manuscript is merged as one block, so two people changing it at once get a choice.
- Realtime needs the `sermons` table in the `supabase_realtime` publication. `004_realtime.sql` does this; check Database → Replication if updates never arrive. Without it, saving still works and conflicts are caught on save.
- Not built yet: organisations and team admin, series artwork, password-protected share links, and an orphaned-upload cleanup job.

## Deploy
`npm run build` and host `dist/` with a fallback that serves `index.html` for every path
(Netlify `_redirects`: `/* /index.html 200`), so `/s/:token` and `/sermons/:id` work on refresh.
