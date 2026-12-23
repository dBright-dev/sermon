\set ON_ERROR_STOP on
begin;
create schema t; grant usage on schema t to public;
grant select, insert on storage.objects to authenticated; grant select on storage.objects to anon;
insert into auth.users (id,email) values
 ('00000000-0000-0000-0000-00000000000a','pastor@grace.org'),
 ('00000000-0000-0000-0000-00000000000b','bea@grace.org'),
 ('00000000-0000-0000-0000-00000000000c','eve@other.org');
create function t.act(u text) returns void language plpgsql as $$
begin
  reset role;
  if u = 'anon' then perform set_config('request.jwt.claims','',true); set local role anon; return; end if;
  perform set_config('request.jwt.claims', json_build_object('sub',('00000000-0000-0000-0000-00000000000'||u),'email',
     (select email from auth.users where id=('00000000-0000-0000-0000-00000000000'||u)::uuid))::text, true);
  set local role authenticated;
end $$;
create function t.fails(sql text, pat text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if sqlerrm ilike '%'||pat||'%' then return; end if;
    raise exception 'wrong error for [%]: %', sql, sqlerrm;
  end;
  raise exception 'expected failure but succeeded: %', sql;
end $$;
create function t.eq(a anyelement, b anyelement, what text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception 'FAIL %: got % expected %', what, a, b; end if; end $$;
create table t.ids (k text primary key, v uuid); grant all on t.ids to public;

select t.act('a');
with s as (insert into public.sermons (owner_id,title,content) values (auth.uid(),'Hope','{"sections":[]}') returning id) insert into t.ids select 's1', id from s;
with l as (insert into public.share_links (sermon_id, token) values ((select v from t.ids where k='s1'),'tok-open') returning id) insert into t.ids select 'l_open', id from l;
with l as (insert into public.share_links (sermon_id, token) values ((select v from t.ids where k='s1'),'tok-pw') returning id) insert into t.ids select 'l_pw', id from l;
insert into public.share_links (sermon_id, token, expires_at) values ((select v from t.ids where k='s1'),'tok-old', now() - interval '1 day');
select t.eq((select has_password from public.share_links where token='tok-pw'), false, 'no pw yet');
select public.set_link_password((select v from t.ids where k='l_pw'), 'grace-1234');
select t.eq((select has_password from public.share_links where token='tok-pw'), true, 'pw set');
select t.fails($$select public.set_link_password((select v from t.ids where k='l_pw'),'ab')$$, '4 to 128');

-- B cannot set a password on A's link
select t.act('b');
select t.fails($$select public.set_link_password((select v from t.ids where k='l_pw'),'hacked-pass')$$, 'not found');

-- anonymous visitors
select t.act('anon');
select t.eq((select public.get_shared_sermon('tok-open')->>'title'), 'Hope', 'open link works');
select t.eq((select public.get_shared_sermon('tok-pw')->>'locked'), 'true', 'locked without pw');
select t.eq((select public.get_shared_sermon('tok-pw')->>'title'), null, 'no content when locked');
select t.eq((select public.get_shared_sermon('tok-pw','nope')->>'wrong'), 'true', 'wrong pw flagged');
select t.eq((select public.get_shared_sermon('tok-pw','nope')->>'title'), null, 'no content on wrong pw');
select t.eq((select public.get_shared_sermon('tok-pw','grace-1234')->>'title'), 'Hope', 'right pw works');
select t.eq((select public.get_shared_sermon('tok-old')), null::jsonb, 'expired = null');
select t.eq((select public.get_shared_sermon('missing')), null::jsonb, 'unknown = null');
select t.fails($$select * from public.share_links$$, 'permission denied');
select t.fails($$select public.resolve_file_share('x')$$, 'permission denied');

-- file links
select t.act('a');
insert into public.files (id,owner_id,title,storage_path,original_name,mime_type,extension,size_bytes,category,status)
 values ('11111111-1111-1111-1111-111111111111',auth.uid(),'Slides','a/f/s.pdf','s.pdf','application/pdf','pdf',10,'document','ready');
with l as (insert into public.file_share_links (file_id, token) values ('11111111-1111-1111-1111-111111111111','ftok') returning id) insert into t.ids select 'fl', id from l;
select public.set_file_link_password((select v from t.ids where k='fl'),'secret99');
select t.act('b');
select t.eq((select count(*) from public.file_share_links), 0::bigint, 'B cannot see file links');
select t.fails($$insert into public.file_share_links (file_id, token) values ('11111111-1111-1111-1111-111111111111','evil')$$, 'row-level security');
select t.fails($$select public.set_file_link_password((select v from t.ids where k='fl'),'hacked-pass')$$, 'not found');
reset role; set local role service_role;
select t.eq((select public.resolve_file_share('ftok')->>'locked'), 'true', 'file locked');
select t.eq((select public.resolve_file_share('ftok','secret99')->>'storage_path'), 'a/f/s.pdf', 'file resolves');
select t.eq((select public.resolve_file_share('ftok','bad')->>'storage_path'), null, 'bad pw gives nothing');

-- preached history
select t.act('a');
insert into public.preached (sermon_id, preached_on, place) values ((select v from t.ids where k='s1'),'2026-12-20','Main service');
select t.act('c');
select t.eq((select count(*) from public.preached), 0::bigint, 'outsider sees no history');
select t.fails($$insert into public.preached (sermon_id, preached_on) values ((select v from t.ids where k='s1'),'2026-12-21')$$, 'row-level security');
select t.act('a');
insert into public.sermon_collaborators (sermon_id, user_id, role) values ((select v from t.ids where k='s1'),'00000000-0000-0000-0000-00000000000b','viewer');
select t.act('b');
select t.eq((select count(*) from public.preached), 1::bigint, 'viewer reads history');
select t.fails($$insert into public.preached (sermon_id, preached_on) values ((select v from t.ids where k='s1'),'2026-12-21')$$, 'row-level security');
delete from public.preached; 
select t.eq((select count(*) from public.preached), 1::bigint, 'viewer cannot delete');
select t.act('a');
update public.sermon_collaborators set role='editor';
select t.act('b');
insert into public.preached (sermon_id, preached_on, place) values ((select v from t.ids where k='s1'),'2026-12-27','Evening');
select t.eq((select count(*) from public.preached), 2::bigint, 'editor adds');

-- series ordering in one call
select t.act('a');
with s as (insert into public.series (owner_id,title) values (auth.uid(),'Advent') returning id) insert into t.ids select 'ser', id from s;
insert into public.sermons (owner_id,title,series_id,series_order) select auth.uid(), 'S'||i, (select v from t.ids where k='ser'), i from generate_series(1,3) i;
select public.reorder_series((select v from t.ids where k='ser'),
  array(select id from public.sermons where series_id=(select v from t.ids where k='ser') order by title desc));
select t.eq((select string_agg(title,',' order by series_order) from public.sermons where series_id=(select v from t.ids where k='ser')), 'S3,S2,S1', 'reordered');
select t.act('c');
select public.reorder_series((select v from t.ids where k='ser'), array(select id from public.sermons));
select t.act('a');
select t.eq((select string_agg(title,',' order by series_order) from public.sermons where series_id=(select v from t.ids where k='ser')), 'S3,S2,S1', 'outsider cannot reorder');

-- series artwork readable by team only when series is shared
select t.act('a');
select public.create_org('Grace');
update public.series set artwork_path='aaa/series/cover.png', org_id=(select org_id from public.org_members where user_id=auth.uid());
reset role; insert into storage.objects (bucket_id,name) values ('sermon-files','aaa/series/cover.png');
select t.act('a');
select public.invite_to_org((select org_id from public.org_members where user_id=auth.uid()),'bea@grace.org','member');
select t.act('b');
select public.accept_invite((select id from public.my_invites() limit 1));
select t.eq((select count(*) from storage.objects where name='aaa/series/cover.png'), 1::bigint, 'team reads artwork');
select t.act('c');
select t.eq((select count(*) from storage.objects where name='aaa/series/cover.png'), 0::bigint, 'outsider cannot read artwork');

-- onboarding column is self-editable only
select t.act('b');
update public.profiles set onboarding='{"first_sermon":true}' where id=auth.uid();
select t.eq((select onboarding->>'first_sermon' from public.profiles where id=auth.uid()), 'true', 'onboarding saved');
rollback;
\echo ALL 006 TESTS PASSED
