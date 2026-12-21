-- Sanctuary: folders, uploaded files, private storage bucket, unified library view.
-- Run after 001_init.sql.

create extension if not exists pg_trgm;

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ───────────── Folders (nested tree, per owner) ─────────────
create table public.folders (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  org_id      uuid references public.organizations(id) on delete cascade,
  parent_id   uuid references public.folders(id) on delete cascade,
  name        text not null,
  color       text,
  icon        text,
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint folders_name_not_blank check (length(trim(name)) > 0)
);

-- No duplicate sibling names (case-insensitive)
create unique index folders_unique_sibling_name on public.folders
  (owner_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index folders_parent_idx on public.folders(parent_id);

create trigger folders_updated_at before update on public.folders
  for each row execute function public.set_updated_at();

-- A folder may not be its own ancestor, and its parent must belong to the same owner.
create or replace function public.folders_guard() returns trigger
language plpgsql as $$
begin
  if new.parent_id is not null then
    if new.parent_id = new.id then
      raise exception 'A folder cannot be its own parent';
    end if;
    if not exists (select 1 from public.folders where id = new.parent_id and owner_id = new.owner_id) then
      raise exception 'Invalid parent folder';
    end if;
    if exists (
      with recursive up as (
        select id, parent_id from public.folders where id = new.parent_id
        union all
        select f.id, f.parent_id from public.folders f join up on f.id = up.parent_id
      )
      select 1 from up where id = new.id
    ) then
      raise exception 'A folder cannot be moved inside itself';
    end if;
  end if;
  return new;
end $$;

create trigger folders_guard before insert or update of parent_id on public.folders
  for each row execute function public.folders_guard();

-- Sermons live in the same folder tree.
alter table public.sermons
  add column folder_id uuid references public.folders(id) on delete set null;
create index sermons_folder_idx on public.sermons(owner_id, folder_id);

-- ───────────── Uploaded files ─────────────
create table public.files (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references auth.users(id) on delete cascade,
  org_id         uuid references public.organizations(id) on delete cascade,
  folder_id      uuid references public.folders(id) on delete set null,
  title          text not null,
  description    text,
  tags           text[] not null default '{}',
  storage_path   text not null,
  original_name  text not null,
  mime_type      text not null,
  extension      text not null,
  size_bytes     bigint not null,
  checksum       text,
  category       text not null
    check (category in ('document','presentation','spreadsheet','image','audio','video')),
  status         text not null default 'ready'
    check (status in ('uploading','ready','failed','quarantined')),
  thumbnail_path text,
  metadata       jsonb not null default '{}',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  search         tsvector generated always as (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(description, ''))
  ) stored,
  constraint files_title_not_blank check (length(trim(title)) > 0)
);

create index files_owner_folder on public.files (owner_id, folder_id);
create index files_tags_gin on public.files using gin (tags);
create index files_title_trgm on public.files using gin (title gin_trgm_ops);
create index files_search_idx on public.files using gin (search);

create trigger files_updated_at before update on public.files
  for each row execute function public.set_updated_at();

-- Items may only be filed in a folder their owner owns.
create or replace function public.enforce_folder_owner() returns trigger
language plpgsql as $$
begin
  if new.folder_id is not null and not exists (
    select 1 from public.folders where id = new.folder_id and owner_id = new.owner_id
  ) then
    raise exception 'Invalid folder';
  end if;
  return new;
end $$;

create trigger files_folder_owner before insert or update of folder_id on public.files
  for each row execute function public.enforce_folder_owner();
create trigger sermons_folder_owner before insert or update of folder_id on public.sermons
  for each row execute function public.enforce_folder_owner();

-- One list for the folder browser: sermons and files together.
-- security_invoker makes the underlying tables' RLS apply to the caller.
create view public.library_items with (security_invoker = true) as
  select
    'sermon'::text as kind,
    s.id, s.owner_id, s.org_id, s.folder_id,
    s.title, s.tags, s.created_at, s.updated_at,
    s.status::text as status,
    null::text as mime_type,
    null::bigint as size_bytes,
    null::text as category
  from public.sermons s
  union all
  select
    'file'::text as kind,
    f.id, f.owner_id, f.org_id, f.folder_id,
    f.title, f.tags, f.created_at, f.updated_at,
    f.status,
    f.mime_type,
    f.size_bytes,
    f.category
  from public.files f;

-- Bytes used by the signed-in user, for the storage quota check.
create or replace function public.storage_used() returns bigint
language sql stable security invoker as $$
  select coalesce(sum(size_bytes), 0)::bigint from public.files where owner_id = auth.uid();
$$;

-- ───────────── Row Level Security ─────────────
alter table public.folders enable row level security;
alter table public.files   enable row level security;

create policy folders_owner_all on public.folders
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy files_owner_all on public.files
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy files_org_read on public.files
  for select using (
    org_id is not null and org_id = (select org_id from public.profiles where id = auth.uid())
  );

-- ───────────── Storage ─────────────
-- Private bucket. Supabase free projects cap each object at 50 MB; the 200 MB
-- limit below only takes effect on a plan that allows it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'sermon-files', 'sermon-files', false, 209715200,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/x-iwork-keynote-sffkey',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain', 'text/markdown', 'text/csv', 'application/rtf',
    'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'audio/mpeg', 'audio/mp4', 'audio/wav',
    'video/mp4', 'video/quicktime'
  ]
)
on conflict (id) do nothing;

-- Path convention: {owner_id}/{file_id}/{safe_name}
create policy storage_owner_read on storage.objects
  for select using (
    bucket_id = 'sermon-files' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy storage_owner_insert on storage.objects
  for insert with check (
    bucket_id = 'sermon-files' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy storage_owner_update on storage.objects
  for update using (
    bucket_id = 'sermon-files' and (storage.foldername(name))[1] = auth.uid()::text
  );
create policy storage_owner_delete on storage.objects
  for delete using (
    bucket_id = 'sermon-files' and (storage.foldername(name))[1] = auth.uid()::text
  );
