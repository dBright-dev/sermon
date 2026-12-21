-- Sanctuary: realtime co-editing support. Run after 003_phase2.sql.

-- Which browser tab made the last change (so a tab can ignore its own echo), and who.
alter table public.sermons add column last_client text;
alter table public.sermons add column updated_by uuid references auth.users(id) on delete set null;

create or replace function public.sermons_before_write() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.search_tsv :=
    setweight(to_tsvector('english', coalesce(new.title, '')), 'A') ||
    setweight(to_tsvector('english', array_to_string(new.tags, ' ')), 'B') ||
    setweight(to_tsvector('english', array_to_string(new.scripture_refs, ' ')), 'B') ||
    setweight(to_tsvector('english', coalesce(new.content::text, '')), 'C') ||
    setweight(to_tsvector('english', coalesce(new.manuscript, '')), 'D');
  return new;
end $$;

-- Stream changes to subscribed clients. Realtime applies Row Level Security, so people
-- only receive changes to sermons they can already read.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sermons'
  ) then
    alter publication supabase_realtime add table public.sermons;
  end if;
end $$;
