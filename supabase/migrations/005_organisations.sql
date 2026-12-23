-- Sanctuary: organisations (a church or team) with member roles, invites and shared content.
-- Run after 001 to 004.

-- profiles.org_id and profiles.role were editable by the signed-in user through the
-- "profiles_self" policy, so they cannot be trusted for access. Membership now lives in org_members.
drop policy if exists files_org_read on public.files;
alter table public.profiles drop column if exists org_id;
alter table public.profiles drop column if exists role;

-- ───────────── Tables ─────────────
create table public.org_members (
  org_id    uuid not null references public.organizations(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  role      text not null check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
-- One team per person, and exactly one owner per team.
create unique index org_members_one_org on public.org_members (user_id);
create unique index org_members_one_owner on public.org_members (org_id) where role = 'owner';

create table public.org_invites (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  email      text not null check (email = lower(email) and length(email) <= 254),
  role       text not null check (role in ('admin', 'member')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, email)
);
create index org_invites_email_idx on public.org_invites (email);

-- Sermons can be opened to the team at a chosen level.
alter table public.sermons
  add column org_access text not null default 'none' check (org_access in ('none', 'view', 'comment', 'edit'));
alter table public.sermons
  add constraint sermons_org_access_needs_org check (org_access = 'none' or org_id is not null);

create index files_storage_path_idx on public.files (storage_path);

-- ───────────── Helpers (security definer, so policies never recurse into org_members) ─────────────
create or replace function public.org_role(p_org uuid) returns text
language sql security definer stable set search_path = public as $$
  select role from public.org_members where org_id = p_org and user_id = auth.uid();
$$;

create or replace function public.is_org_member(p_org uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select p_org is not null and exists (
    select 1 from public.org_members where org_id = p_org and user_id = auth.uid());
$$;

create or replace function public.is_org_admin(p_org uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select p_org is not null and exists (
    select 1 from public.org_members
     where org_id = p_org and user_id = auth.uid() and role in ('owner', 'admin'));
$$;

create or replace function public.my_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')); $$;

-- Internal: return a person's (or a whole team's) shared content to personal ownership.
-- Not callable from the API.
create or replace function public.detach_org_content(p_org uuid, p_user uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('sanctuary.bypass', 'on', true);
  update public.sermons   set org_id = null, org_access = 'none' where org_id = p_org and (p_user is null or owner_id = p_user);
  update public.series    set org_id = null where org_id = p_org and (p_user is null or owner_id = p_user);
  update public.templates set org_id = null where org_id = p_org and (p_user is null or owner_id = p_user);
  update public.files     set org_id = null where org_id = p_org and (p_user is null or owner_id = p_user);
  update public.folders   set org_id = null where org_id = p_org and (p_user is null or owner_id = p_user);
  perform set_config('sanctuary.bypass', 'off', true);
end $$;
revoke all on function public.detach_org_content(uuid, uuid) from public, anon, authenticated;

-- ───────────── Who may put content in a team ─────────────
create or replace function public.enforce_org_membership() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.org_id is not null
     and (tg_op = 'INSERT' or new.org_id is distinct from old.org_id)
     and auth.uid() is not null
     and coalesce(current_setting('sanctuary.bypass', true), '') <> 'on'
     and not exists (select 1 from public.org_members where org_id = new.org_id and user_id = auth.uid())
  then
    raise exception 'You are not a member of that team';
  end if;
  return new;
end $$;

create trigger sermons_org_member   before insert or update of org_id on public.sermons   for each row execute function public.enforce_org_membership();
create trigger series_org_member    before insert or update of org_id on public.series    for each row execute function public.enforce_org_membership();
create trigger templates_org_member before insert or update of org_id on public.templates for each row execute function public.enforce_org_membership();
create trigger files_org_member     before insert or update of org_id on public.files     for each row execute function public.enforce_org_membership();
create trigger folders_org_member   before insert or update of org_id on public.folders   for each row execute function public.enforce_org_membership();

-- Only the owner decides team placement and access; the bypass flag is set only inside the functions above.
create or replace function public.sermons_protect_columns() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null
     and auth.uid() <> old.owner_id
     and coalesce(current_setting('sanctuary.bypass', true), '') <> 'on' then
    new.owner_id := old.owner_id;
    new.org_id := old.org_id;
    new.org_access := old.org_access;
    new.folder_id := old.folder_id;
    new.series_id := old.series_id;
    new.series_order := old.series_order;
  end if;
  return new;
end $$;

-- ───────────── Access rules ─────────────
-- A person's own invite wins over team access; otherwise team access applies.
create or replace function public.sermon_role(sid uuid) returns text
language sql security definer stable set search_path = public as $$
  select case
    when s.owner_id = auth.uid() then 'owner'
    else coalesce(
      (select c.role from public.sermon_collaborators c where c.sermon_id = s.id and c.user_id = auth.uid()),
      case when s.org_id is not null and s.org_access <> 'none'
                and exists (select 1 from public.org_members m where m.org_id = s.org_id and m.user_id = auth.uid())
           then case s.org_access when 'edit' then 'editor' when 'comment' then 'commenter' else 'viewer' end
      end)
  end
  from public.sermons s where s.id = sid;
$$;

alter table public.org_members enable row level security;
alter table public.org_invites enable row level security;

create policy org_select on public.organizations for select using (public.is_org_member(id));
create policy org_members_self on public.org_members for select using (user_id = auth.uid());
-- org_invites has no policies: it is reached only through the functions below.

create policy series_org_read on public.series for select
  using (org_id is not null and public.is_org_member(org_id));

drop policy templates_select on public.templates;
create policy templates_select on public.templates for select
  using (is_system or is_public or owner_id = auth.uid()
         or (org_id is not null and public.is_org_member(org_id)));
drop policy templates_update on public.templates;
create policy templates_update on public.templates for update
  using (is_system = false and (owner_id = auth.uid() or (org_id is not null and public.is_org_admin(org_id))));
drop policy templates_delete on public.templates;
create policy templates_delete on public.templates for delete
  using (is_system = false and (owner_id = auth.uid() or (org_id is not null and public.is_org_admin(org_id))));

create policy folders_org_read on public.folders for select
  using (org_id is not null and public.is_org_member(org_id));
create policy files_org_read on public.files for select
  using (org_id is not null and status = 'ready' and public.is_org_member(org_id));

create policy storage_org_read on storage.objects for select using (
  bucket_id = 'sermon-files' and exists (
    select 1 from public.files f
     where f.storage_path = storage.objects.name and f.org_id is not null and public.is_org_member(f.org_id))
);

-- ───────────── Team functions ─────────────
create or replace function public.create_org(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if length(v_name) < 1 or length(v_name) > 80 then raise exception 'Give the team a name of up to 80 characters'; end if;
  if exists (select 1 from public.org_members where user_id = auth.uid()) then
    raise exception 'You are already in a team. Leave it first.';
  end if;
  insert into public.organizations (name) values (v_name) returning id into v_id;
  insert into public.org_members (org_id, user_id, role) values (v_id, auth.uid(), 'owner');
  return v_id;
end $$;

create or replace function public.my_org() returns jsonb
language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'name', o.name, 'role', m.role,
    'member_count', (select count(*) from public.org_members x where x.org_id = o.id))
  from public.org_members m join public.organizations o on o.id = m.org_id
  where m.user_id = auth.uid();
$$;

create or replace function public.list_org_members(p_org uuid)
returns table (user_id uuid, name text, email text, role text, joined_at timestamptz)
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_org_member(p_org) then raise exception 'Not a member of this team'; end if;
  return query
    select m.user_id,
           coalesce(p.name, split_part(u.email::text, '@', 1)),
           case when public.is_org_admin(p_org) then u.email::text end,
           m.role, m.joined_at
      from public.org_members m
      join auth.users u on u.id = m.user_id
      left join public.profiles p on p.id = m.user_id
     where m.org_id = p_org
     order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, 2;
end $$;

create or replace function public.list_org_invites(p_org uuid)
returns table (id uuid, email text, role text, created_at timestamptz)
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_org_admin(p_org) then raise exception 'Only team admins can see invites'; end if;
  return query select i.id, i.email, i.role, i.created_at from public.org_invites i where i.org_id = p_org order by i.created_at;
end $$;

create or replace function public.my_invites()
returns table (id uuid, org_name text, role text, invited_by_name text, created_at timestamptz)
language sql security definer stable set search_path = public as $$
  select i.id, o.name, i.role, p.name, i.created_at
    from public.org_invites i
    join public.organizations o on o.id = i.org_id
    left join public.profiles p on p.id = i.invited_by
   where i.email = public.my_email() and public.my_email() <> ''
   order by i.created_at desc;
$$;

create or replace function public.invite_to_org(p_org uuid, p_email text, p_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid;
begin
  if not public.is_org_admin(p_org) then raise exception 'Only team admins can invite people'; end if;
  if p_role not in ('admin', 'member') then raise exception 'Role must be admin or member'; end if;
  if p_role = 'admin' and public.org_role(p_org) <> 'owner' then raise exception 'Only the owner can invite an admin'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then raise exception 'Enter a valid email address'; end if;
  if exists (select 1 from public.org_members m join auth.users u on u.id = m.user_id
              where m.org_id = p_org and lower(u.email::text) = v_email) then
    raise exception 'That person is already on the team';
  end if;
  if (select count(*) from public.org_invites where org_id = p_org) >= 50
     and not exists (select 1 from public.org_invites where org_id = p_org and email = v_email) then
    raise exception 'Too many pending invites. Revoke some first.';
  end if;
  insert into public.org_invites (org_id, email, role, invited_by)
  values (p_org, v_email, p_role, auth.uid())
  on conflict (org_id, email) do update set role = excluded.role, invited_by = excluded.invited_by
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select org_id into v_org from public.org_invites where id = p_invite;
  if v_org is null or not public.is_org_admin(v_org) then raise exception 'Invite not found'; end if;
  delete from public.org_invites where id = p_invite;
end $$;

create or replace function public.accept_invite(p_invite uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.org_invites;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into v from public.org_invites where id = p_invite and email = public.my_email();
  if not found then raise exception 'Invite not found'; end if;
  if exists (select 1 from public.org_members where user_id = auth.uid()) then
    raise exception 'You are already in a team. Leave it first.';
  end if;
  insert into public.org_members (org_id, user_id, role) values (v.org_id, auth.uid(), v.role);
  delete from public.org_invites where id = p_invite;
  return v.org_id;
end $$;

create or replace function public.decline_invite(p_invite uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.org_invites where id = p_invite and email = public.my_email();
$$;

create or replace function public.set_member_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.org_role(p_org) <> 'owner' then raise exception 'Only the owner can change roles'; end if;
  if p_role not in ('admin', 'member') then raise exception 'Role must be admin or member'; end if;
  if p_user = auth.uid() then raise exception 'Transfer ownership before changing your own role'; end if;
  update public.org_members set role = p_role where org_id = p_org and user_id = p_user and role <> 'owner';
  if not found then raise exception 'Member not found'; end if;
end $$;

create or replace function public.remove_member(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_mine text := public.org_role(p_org); v_theirs text;
begin
  if v_mine not in ('owner', 'admin') then raise exception 'Only team admins can remove people'; end if;
  select role into v_theirs from public.org_members where org_id = p_org and user_id = p_user;
  if v_theirs is null then raise exception 'Member not found'; end if;
  if p_user = auth.uid() then raise exception 'Use Leave team instead'; end if;
  if v_theirs = 'owner' or (v_theirs = 'admin' and v_mine <> 'owner') then
    raise exception 'You cannot remove this person';
  end if;
  delete from public.org_members where org_id = p_org and user_id = p_user;
  perform public.detach_org_content(p_org, p_user);
end $$;

create or replace function public.leave_org() returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_role text;
begin
  select org_id, role into v_org, v_role from public.org_members where user_id = auth.uid();
  if v_org is null then raise exception 'You are not in a team'; end if;
  if v_role = 'owner' then raise exception 'Transfer ownership or delete the team before leaving'; end if;
  delete from public.org_members where org_id = v_org and user_id = auth.uid();
  perform public.detach_org_content(v_org, auth.uid());
end $$;

create or replace function public.transfer_ownership(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.org_role(p_org) <> 'owner' then raise exception 'Only the owner can transfer ownership'; end if;
  if p_user = auth.uid() then raise exception 'You already own this team'; end if;
  if not exists (select 1 from public.org_members where org_id = p_org and user_id = p_user) then
    raise exception 'Member not found';
  end if;
  update public.org_members set role = 'admin' where org_id = p_org and user_id = auth.uid();
  update public.org_members set role = 'owner' where org_id = p_org and user_id = p_user;
end $$;

create or replace function public.rename_org(p_org uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, ''));
begin
  if not public.is_org_admin(p_org) then raise exception 'Only team admins can rename the team'; end if;
  if length(v_name) < 1 or length(v_name) > 80 then raise exception 'Give the team a name of up to 80 characters'; end if;
  update public.organizations set name = v_name where id = p_org;
end $$;

-- Deleting a team never deletes anyone's work: everything returns to its owner, unshared.
create or replace function public.delete_org(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.org_role(p_org) <> 'owner' then raise exception 'Only the owner can delete the team'; end if;
  perform public.detach_org_content(p_org, null);
  delete from public.organizations where id = p_org;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'org_role(uuid)', 'is_org_member(uuid)', 'is_org_admin(uuid)', 'my_email()',
    'create_org(text)', 'my_org()', 'list_org_members(uuid)', 'list_org_invites(uuid)', 'my_invites()',
    'invite_to_org(uuid,text,text)', 'revoke_invite(uuid)', 'accept_invite(uuid)', 'decline_invite(uuid)',
    'set_member_role(uuid,uuid,text)', 'remove_member(uuid,uuid)', 'leave_org()',
    'transfer_ownership(uuid,uuid)', 'rename_org(uuid,text)', 'delete_org(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Defence in depth: these tables change only through the functions above.
revoke all on public.org_invites from anon, authenticated;
revoke all on public.org_members from anon;
revoke insert, update, delete, truncate on public.org_members from authenticated;
revoke all on public.organizations from anon;
revoke insert, update, delete, truncate on public.organizations from authenticated;
