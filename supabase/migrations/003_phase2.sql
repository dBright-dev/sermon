-- Sanctuary Phase 2: series ordering, collaboration helpers, comments with authors.
-- Run after 002_files_folders.sql.

alter table public.sermons add column series_order int not null default 0;
create index sermons_series_idx on public.sermons(series_id, series_order);

-- ───────────── Collaboration ─────────────

-- Invite an existing user by email. The browser cannot look up auth.users, so this runs
-- with definer rights, and only for the sermon's owner.
create or replace function public.invite_collaborator(p_sermon uuid, p_email text, p_role text)
returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not public.is_sermon_owner(p_sermon) then
    raise exception 'Only the owner can invite people';
  end if;
  if p_role not in ('editor', 'viewer', 'commenter') then
    raise exception 'Invalid role';
  end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then
    raise exception 'No Sanctuary account uses that email yet. Ask them to sign in once, then invite them again.';
  end if;
  if uid = auth.uid() then
    raise exception 'You already own this sermon';
  end if;
  insert into public.sermon_collaborators (sermon_id, user_id, role)
  values (p_sermon, uid, p_role)
  on conflict (sermon_id, user_id) do update set role = excluded.role;
  return jsonb_build_object('user_id', uid);
end $$;

-- People on a sermon. Emails are shown to the owner only.
create or replace function public.list_collaborators(p_sermon uuid)
returns table (user_id uuid, role text, name text, email text)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if public.sermon_role(p_sermon) is null then
    raise exception 'No access';
  end if;
  return query
    select c.user_id, c.role, p.name,
           case when public.is_sermon_owner(p_sermon) then u.email::text else null end
      from public.sermon_collaborators c
      join auth.users u on u.id = c.user_id
      left join public.profiles p on p.id = c.user_id
     where c.sermon_id = p_sermon
     order by p.name nulls last;
end $$;

-- Comments with the author's display name.
create or replace function public.list_comments(p_sermon uuid)
returns table (id uuid, section_id text, body text, created_at timestamptz, user_id uuid, author text)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if public.sermon_role(p_sermon) is null then
    raise exception 'No access';
  end if;
  return query
    select c.id, c.section_id, c.body, c.created_at, c.user_id,
           coalesce(p.name, split_part(u.email::text, '@', 1))
      from public.comments c
      join auth.users u on u.id = c.user_id
      left join public.profiles p on p.id = c.user_id
     where c.sermon_id = p_sermon
     order by c.created_at;
end $$;

grant execute on function public.invite_collaborator(uuid, text, text) to authenticated;
grant execute on function public.list_collaborators(uuid) to authenticated;
grant execute on function public.list_comments(uuid) to authenticated;
grant execute on function public.sermon_role(uuid) to authenticated;

-- ───────────── Tighten Phase 2 permissions ─────────────

-- Row Level Security cannot limit which columns an editor changes, so this trigger does:
-- only the owner can change ownership, folder or series placement.
create or replace function public.sermons_protect_columns() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null and auth.uid() <> old.owner_id then
    new.owner_id := old.owner_id;
    new.org_id := old.org_id;
    new.folder_id := old.folder_id;
    new.series_id := old.series_id;
    new.series_order := old.series_order;
  end if;
  return new;
end $$;

create trigger sermons_protect_columns before update on public.sermons
  for each row execute function public.sermons_protect_columns();

-- Viewers can read but not comment.
drop policy comments_insert on public.comments;
create policy comments_insert on public.comments for insert
  with check (
    user_id = auth.uid()
    and public.sermon_role(sermon_id) in ('owner', 'editor', 'commenter')
  );
