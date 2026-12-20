-- Sanctuary: Phase 1 schema (profiles, sermons, versions, templates, series,
-- collaborators, comments, share links, favorites) with Row Level Security.

create extension if not exists "pgcrypto";

-- ───────────── Tables ─────────────
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan text not null default 'free'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text,
  role text not null default 'owner',
  org_id uuid references public.organizations(id)
);

create table public.series (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid references public.organizations(id),
  title text not null,
  description text,
  start_date date,
  end_date date
);

create table public.sermons (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  org_id uuid references public.organizations(id),
  title text not null default 'Untitled sermon',
  series_id uuid references public.series(id) on delete set null,
  date date,
  status text not null default 'draft'
    check (status in ('idea','draft','ready','delivered','archived')),
  content jsonb not null default '{"sections":[]}'::jsonb,
  manuscript text not null default '',
  tags text[] not null default '{}',
  scripture_refs text[] not null default '{}',
  search_tsv tsvector,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sermons_owner_idx on public.sermons(owner_id, updated_at desc);
create index sermons_search_idx on public.sermons using gin (search_tsv);
create index sermons_tags_idx on public.sermons using gin (tags);

create table public.sermon_versions (
  id uuid primary key default gen_random_uuid(),
  sermon_id uuid not null references public.sermons(id) on delete cascade,
  title text,
  content jsonb not null,
  manuscript text not null default '',
  saved_by uuid references auth.users(id),
  label text,
  created_at timestamptz not null default now()
);
create index sermon_versions_idx on public.sermon_versions(sermon_id, created_at desc);

create table public.templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  org_id uuid references public.organizations(id),
  name text not null,
  description text,
  structure jsonb not null,
  is_system boolean not null default false,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.sermon_collaborators (
  id uuid primary key default gen_random_uuid(),
  sermon_id uuid not null references public.sermons(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('editor','viewer','commenter')),
  unique (sermon_id, user_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  sermon_id uuid not null references public.sermons(id) on delete cascade,
  section_id text,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  sermon_id uuid not null references public.sermons(id) on delete cascade,
  token text not null unique,
  password_hash text,
  expires_at timestamptz,
  permission text not null default 'view',
  created_at timestamptz not null default now()
);

create table public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  template_id uuid not null references public.templates(id) on delete cascade,
  primary key (user_id, template_id)
);

-- ───────────── Triggers ─────────────
create or replace function public.sermons_before_write() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.search_tsv :=
    setweight(to_tsvector('english', coalesce(new.title, '')), 'A') ||
    setweight(to_tsvector('english', array_to_string(new.tags, ' ')), 'B') ||
    setweight(to_tsvector('english', array_to_string(new.scripture_refs, ' ')), 'B') ||
    setweight(to_tsvector('english', coalesce(new.content::text, '')), 'C') ||
    setweight(to_tsvector('english', coalesce(new.manuscript, '')), 'D');
  return new;
end $$;

create trigger sermons_before_write
  before insert or update on public.sermons
  for each row execute function public.sermons_before_write();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────── Helper functions (avoid RLS recursion) ─────────────
create or replace function public.is_sermon_owner(sid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.sermons where id = sid and owner_id = auth.uid());
$$;

create or replace function public.sermon_role(sid uuid) returns text
language sql security definer stable set search_path = public as $$
  select case
    when exists (select 1 from public.sermons where id = sid and owner_id = auth.uid()) then 'owner'
    else (select role from public.sermon_collaborators where sermon_id = sid and user_id = auth.uid())
  end;
$$;

-- ───────────── Row Level Security ─────────────
alter table public.organizations        enable row level security;
alter table public.profiles             enable row level security;
alter table public.series               enable row level security;
alter table public.sermons              enable row level security;
alter table public.sermon_versions      enable row level security;
alter table public.templates            enable row level security;
alter table public.sermon_collaborators enable row level security;
alter table public.comments             enable row level security;
alter table public.share_links          enable row level security;
alter table public.favorites            enable row level security;

create policy profiles_self on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

create policy series_owner on public.series
  for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy sermons_select on public.sermons for select
  using (owner_id = auth.uid() or public.sermon_role(id) is not null);
create policy sermons_insert on public.sermons for insert
  with check (owner_id = auth.uid());
create policy sermons_update on public.sermons for update
  using (owner_id = auth.uid() or public.sermon_role(id) = 'editor');
create policy sermons_delete on public.sermons for delete
  using (owner_id = auth.uid());

create policy versions_select on public.sermon_versions for select
  using (public.sermon_role(sermon_id) is not null);
create policy versions_insert on public.sermon_versions for insert
  with check (public.sermon_role(sermon_id) in ('owner','editor'));

create policy templates_select on public.templates for select
  using (is_system or is_public or owner_id = auth.uid());
create policy templates_insert on public.templates for insert
  with check (owner_id = auth.uid() and is_system = false);
create policy templates_update on public.templates for update
  using (owner_id = auth.uid() and is_system = false);
create policy templates_delete on public.templates for delete
  using (owner_id = auth.uid() and is_system = false);

create policy collab_select on public.sermon_collaborators for select
  using (user_id = auth.uid() or public.is_sermon_owner(sermon_id));
create policy collab_owner_write on public.sermon_collaborators for all
  using (public.is_sermon_owner(sermon_id)) with check (public.is_sermon_owner(sermon_id));

create policy comments_select on public.comments for select
  using (public.sermon_role(sermon_id) is not null);
create policy comments_insert on public.comments for insert
  with check (user_id = auth.uid() and public.sermon_role(sermon_id) is not null);
create policy comments_delete on public.comments for delete
  using (user_id = auth.uid());

create policy share_owner on public.share_links for all
  using (public.is_sermon_owner(sermon_id)) with check (public.is_sermon_owner(sermon_id));

create policy favorites_self on public.favorites
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ───────────── Public share links ─────────────
-- Viewers do not need an account. Rows are never exposed directly: the token
-- is resolved by this function, which runs with definer rights and returns
-- only the fields needed to render a read-only view.
create or replace function public.get_shared_sermon(p_token text) returns jsonb
language plpgsql security definer stable set search_path = public as $$
declare r record;
begin
  select s.title, s.date, s.content, s.manuscript, s.scripture_refs, s.tags
    into r
    from public.share_links l
    join public.sermons s on s.id = l.sermon_id
   where l.token = p_token
     and l.password_hash is null
     and (l.expires_at is null or l.expires_at > now());
  if not found then return null; end if;
  return to_jsonb(r);
end $$;

grant execute on function public.get_shared_sermon(text) to anon, authenticated;

-- ───────────── Seed: system templates ─────────────
insert into public.templates (name, description, is_system, is_public, structure) values
('Expository', 'Walk through a passage verse by verse.', true, true, '{"sections":[
  {"type":"big_idea","title":"Big Idea","prompt":"What is the one thing this passage says?"},
  {"type":"intro","title":"Context","prompt":"Who wrote it, to whom, and why?"},
  {"type":"point","title":"Main Point I","prompt":"Where does the text begin to build?"},
  {"type":"point","title":"Main Point II","prompt":"Where does the text turn?"},
  {"type":"application","title":"Application","prompt":"What should we believe, do, or stop doing?"},
  {"type":"response","title":"Response","prompt":"How will you invite people to respond?"}]}'),
('Topical', 'Gather scripture around one theme.', true, true, '{"sections":[
  {"type":"big_idea","title":"Big Idea","prompt":"What question or theme are we answering?"},
  {"type":"intro","title":"Introduction","prompt":"Why does this matter to people this week?"},
  {"type":"point","title":"What Scripture says","prompt":"Which passages speak most clearly?"},
  {"type":"point","title":"Why it matters","prompt":"What is at stake?"},
  {"type":"application","title":"Application","prompt":"What is one concrete next step?"},
  {"type":"response","title":"Response","prompt":"What is the invitation?"}]}'),
('Narrative', 'Tell the story, then draw out the truth.', true, true, '{"sections":[
  {"type":"big_idea","title":"Big Idea","prompt":"What truth does this story carry?"},
  {"type":"intro","title":"Setting","prompt":"Where and when are we? Who is here?"},
  {"type":"point","title":"Tension","prompt":"What goes wrong or is at risk?"},
  {"type":"point","title":"Turning point","prompt":"What changes, and who changes it?"},
  {"type":"point","title":"Resolution","prompt":"Where does the story land?"},
  {"type":"application","title":"Where we fit","prompt":"Where do we find ourselves in this story?"},
  {"type":"response","title":"Response","prompt":"How do we respond to what we heard?"}]}'),
('Three-Point', 'Classic introduction, three points, conclusion.', true, true, '{"sections":[
  {"type":"big_idea","title":"Big Idea","prompt":"Say it in one sentence."},
  {"type":"intro","title":"Introduction","prompt":"What opens the door to this message?"},
  {"type":"point","title":"Point I","prompt":"What is the first truth?"},
  {"type":"point","title":"Point II","prompt":"What is the second truth?"},
  {"type":"point","title":"Point III","prompt":"What is the third truth?"},
  {"type":"conclusion","title":"Conclusion","prompt":"Restate the big idea and land the plane."}]}'),
('One-Point', 'One idea, driven home from several angles.', true, true, '{"sections":[
  {"type":"big_idea","title":"The One Point","prompt":"What is the single idea?"},
  {"type":"intro","title":"Introduction","prompt":"What makes people lean in?"},
  {"type":"point","title":"See it","prompt":"Where do we see this in Scripture?"},
  {"type":"point","title":"Feel it","prompt":"Where do we feel this in life?"},
  {"type":"application","title":"Live it","prompt":"What does this change on Monday?"}]}'),
('Funeral', 'A gentle outline for a service of remembrance.', true, true, '{"sections":[
  {"type":"intro","title":"Welcome and comfort","prompt":"What does the family most need to hear first?"},
  {"type":"point","title":"Remembering","prompt":"Which stories and qualities honor this life?"},
  {"type":"point","title":"Hope in Christ","prompt":"Which passage carries our hope?"},
  {"type":"conclusion","title":"Commendation","prompt":"What is the closing word of comfort?"}]}'),
('Wedding', 'Short and warm, centered on covenant.', true, true, '{"sections":[
  {"type":"intro","title":"Welcome","prompt":"What is the tone of the day?"},
  {"type":"point","title":"The passage","prompt":"What does Scripture say about love and covenant?"},
  {"type":"application","title":"To the couple","prompt":"What do you want them to remember?"},
  {"type":"response","title":"Blessing","prompt":"What do you pray over them?"}]}'),
('Bible Study', 'Questions-first outline for small groups.', true, true, '{"sections":[
  {"type":"intro","title":"Opening question","prompt":"What gets everyone talking?"},
  {"type":"point","title":"Observe","prompt":"What does the text say?"},
  {"type":"point","title":"Interpret","prompt":"What does it mean?"},
  {"type":"application","title":"Apply","prompt":"What will we do about it?"},
  {"type":"response","title":"Prayer","prompt":"How will we pray together?"}]}');
