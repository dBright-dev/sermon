-- Sanctuary: password-protected links, file share links, series artwork, preached-on history,
-- transactional series ordering and onboarding progress. Run after 001 to 005.

create extension if not exists pgcrypto with schema extensions;

-- ───────────── Onboarding progress ─────────────
alter table public.profiles add column if not exists onboarding jsonb not null default '{}'::jsonb;

-- ───────────── Series artwork and ordering ─────────────
alter table public.series add column if not exists artwork_path text;

-- Team members can read artwork of series shared with their team.
create policy storage_series_art_read on storage.objects for select using (
  bucket_id = 'sermon-files' and exists (
    select 1 from public.series s
     where s.artwork_path = storage.objects.name and s.org_id is not null and public.is_org_member(s.org_id))
);

-- One transaction instead of one request per sermon. Runs as the caller, so row-level security applies.
create or replace function public.reorder_series(p_series uuid, p_ids uuid[]) returns void
language sql security invoker set search_path = public as $$
  update public.sermons s set series_order = o.ord - 1
    from unnest(p_ids) with ordinality as o(id, ord)
   where s.id = o.id and s.series_id = p_series;
$$;
revoke all on function public.reorder_series(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_series(uuid, uuid[]) to authenticated;

-- ───────────── Password-protected sermon links ─────────────
alter table public.share_links
  add column if not exists has_password boolean generated always as (password_hash is not null) stored;

create or replace function public.set_link_password(p_link uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_sermon uuid;
begin
  select sermon_id into v_sermon from public.share_links where id = p_link;
  if v_sermon is null or not public.is_sermon_owner(v_sermon) then raise exception 'Link not found'; end if;
  if p_password is null or p_password = '' then
    update public.share_links set password_hash = null where id = p_link;
  else
    if length(p_password) < 4 or length(p_password) > 128 then raise exception 'Use a password of 4 to 128 characters'; end if;
    update public.share_links set password_hash = crypt(p_password, gen_salt('bf', 10)) where id = p_link;
  end if;
end $$;
revoke all on function public.set_link_password(uuid, text) from public, anon;
grant execute on function public.set_link_password(uuid, text) to authenticated;

-- Unknown or expired token: null. Password needed and missing or wrong: {"locked": true}.
-- A wrong password waits a moment, which slows guessing.
drop function if exists public.get_shared_sermon(text);
create or replace function public.get_shared_sermon(p_token text, p_password text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r record; v_hash text;
begin
  select l.password_hash, s.title, s.date, s.content, s.manuscript, s.scripture_refs, s.tags
    into r
    from public.share_links l
    join public.sermons s on s.id = l.sermon_id
   where l.token = p_token
     and (l.expires_at is null or l.expires_at > now());
  if not found then return null; end if;
  v_hash := r.password_hash;
  if v_hash is not null then
    if p_password is null or p_password = '' then return jsonb_build_object('locked', true); end if;
    if crypt(p_password, v_hash) <> v_hash then
      perform pg_sleep(0.5);
      return jsonb_build_object('locked', true, 'wrong', true);
    end if;
  end if;
  return jsonb_build_object('title', r.title, 'date', r.date, 'content', r.content, 'manuscript', r.manuscript,
                            'scripture_refs', r.scripture_refs, 'tags', r.tags);
end $$;
grant execute on function public.get_shared_sermon(text, text) to anon, authenticated;

-- ───────────── File share links ─────────────
-- The public page cannot sign storage URLs itself, so an Edge Function calls resolve_file_share
-- with the service role and signs the URL. Nobody else can run it.
create table public.file_share_links (
  id            uuid primary key default gen_random_uuid(),
  file_id       uuid not null references public.files(id) on delete cascade,
  token         text not null unique,
  expires_at    timestamptz,
  password_hash text,
  has_password  boolean generated always as (password_hash is not null) stored,
  created_at    timestamptz not null default now()
);
create index file_share_links_file_idx on public.file_share_links (file_id);
alter table public.file_share_links enable row level security;
create policy file_links_owner on public.file_share_links for all
  using (exists (select 1 from public.files f where f.id = file_id and f.owner_id = auth.uid()))
  with check (exists (select 1 from public.files f where f.id = file_id and f.owner_id = auth.uid()));

create or replace function public.set_file_link_password(p_link uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from public.file_share_links l join public.files f on f.id = l.file_id
                  where l.id = p_link and f.owner_id = auth.uid()) then
    raise exception 'Link not found';
  end if;
  if p_password is null or p_password = '' then
    update public.file_share_links set password_hash = null where id = p_link;
  else
    if length(p_password) < 4 or length(p_password) > 128 then raise exception 'Use a password of 4 to 128 characters'; end if;
    update public.file_share_links set password_hash = crypt(p_password, gen_salt('bf', 10)) where id = p_link;
  end if;
end $$;
revoke all on function public.set_file_link_password(uuid, text) from public, anon;
grant execute on function public.set_file_link_password(uuid, text) to authenticated;

create or replace function public.resolve_file_share(p_token text, p_password text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r record;
begin
  select l.password_hash, f.title, f.description, f.storage_path, f.original_name, f.extension, f.size_bytes
    into r
    from public.file_share_links l join public.files f on f.id = l.file_id
   where l.token = p_token and f.status = 'ready' and (l.expires_at is null or l.expires_at > now());
  if not found then return null; end if;
  if r.password_hash is not null then
    if p_password is null or p_password = '' then return jsonb_build_object('locked', true); end if;
    if crypt(p_password, r.password_hash) <> r.password_hash then
      perform pg_sleep(0.5);
      return jsonb_build_object('locked', true, 'wrong', true);
    end if;
  end if;
  return jsonb_build_object('title', r.title, 'description', r.description, 'storage_path', r.storage_path,
                            'original_name', r.original_name, 'extension', r.extension, 'size_bytes', r.size_bytes);
end $$;
revoke all on function public.resolve_file_share(text, text) from public, anon, authenticated;
grant execute on function public.resolve_file_share(text, text) to service_role;

-- ───────────── Preached-on history ─────────────
create table public.preached (
  id          uuid primary key default gen_random_uuid(),
  sermon_id   uuid not null references public.sermons(id) on delete cascade,
  preached_on date not null,
  place       text check (place is null or length(place) <= 120),
  notes       text check (notes is null or length(notes) <= 1000),
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index preached_sermon_idx on public.preached (sermon_id, preached_on desc);
alter table public.preached enable row level security;
create policy preached_read on public.preached for select using (public.sermon_role(sermon_id) is not null);
create policy preached_write on public.preached for insert
  with check (public.sermon_role(sermon_id) in ('owner', 'editor') and created_by = auth.uid());
create policy preached_update on public.preached for update
  using (public.sermon_role(sermon_id) in ('owner', 'editor'))
  with check (public.sermon_role(sermon_id) in ('owner', 'editor'));
create policy preached_delete on public.preached for delete
  using (public.sermon_role(sermon_id) in ('owner', 'editor'));
