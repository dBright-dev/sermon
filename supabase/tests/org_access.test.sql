\set ON_ERROR_STOP on
begin;
grant select, insert on storage.objects to authenticated; create schema t; grant usage on schema t to public;
insert into auth.users (id,email) values
 ('00000000-0000-0000-0000-00000000000a','pastor@grace.org'),
 ('00000000-0000-0000-0000-00000000000b','bea@grace.org'),
 ('00000000-0000-0000-0000-00000000000c','eve@other.org'),
 ('00000000-0000-0000-0000-00000000000d','dan@grace.org');

create function t.act(u text) returns void language plpgsql as $$
begin
  reset role;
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
insert into t.ids select 'org', public.create_org('Grace Church');
insert into t.ids select 's1', id from (select id from public.sermons limit 0) x; -- placeholder
with s as (insert into public.sermons (owner_id,title,content) values ('00000000-0000-0000-0000-00000000000a','Hope','{"sections":[]}') returning id)
 insert into t.ids select 's1', id from s;
select t.fails($$select public.create_org('Second')$$, 'already in a team');

-- 1. outsider/pre-member sees nothing
select t.act('b');
select t.eq((select count(*) from public.sermons), 0::bigint, 'B sees none before');
select t.act('a');
update public.sermons set org_id=(select v from t.ids where k='org'), org_access='edit' where id=(select v from t.ids where k='s1');
select t.eq((select public.sermon_role((select v from t.ids where k='s1'))), 'owner', 'A role');

-- 2. invites
select t.fails($$select public.invite_to_org((select v from t.ids where k='org'),'nope','member')$$, 'valid email');
insert into t.ids select 'inv_b', public.invite_to_org((select v from t.ids where k='org'),'Bea@Grace.org ','member');
insert into t.ids select 'inv_c', public.invite_to_org((select v from t.ids where k='org'),'dan@grace.org','admin');
select t.act('c');
select t.eq((select count(*) from public.my_invites()), 0::bigint, 'C no invites');
select t.fails($$select public.accept_invite((select v from t.ids where k='inv_b'))$$, 'not found');
select t.fails($$select * from public.list_org_invites((select v from t.ids where k='org'))$$, 'Only team admins');
select t.fails($$select * from public.org_invites$$, 'permission denied');
select t.act('b');
select t.eq((select count(*) from public.my_invites()), 1::bigint, 'B has invite');
select public.accept_invite((select v from t.ids where k='inv_b'));
select t.fails($$select public.accept_invite((select v from t.ids where k='inv_b'))$$, 'not found');

-- 3. member access via org_access
select t.eq((select public.sermon_role((select v from t.ids where k='s1'))), 'editor', 'B editor via team');
update public.sermons set title='Hope (B edit)' where id=(select v from t.ids where k='s1');
select t.eq((select title from public.sermons where id=(select v from t.ids where k='s1')), 'Hope (B edit)', 'B edit landed');
update public.sermons set org_access='none', org_id=null where id=(select v from t.ids where k='s1');
select t.eq((select org_access from public.sermons where id=(select v from t.ids where k='s1')), 'edit', 'B cannot change access');
select t.eq((select count(*) from public.sermons where org_id is not null), 1::bigint, 'B cannot detach');

-- 4. outsider
select t.act('c');
select t.eq((select count(*) from public.sermons), 0::bigint, 'C sees none');
insert into public.sermons (owner_id,title) values ('00000000-0000-0000-0000-00000000000c','mine');
select t.fails($$update public.sermons set org_id=(select v from t.ids where k='org') where owner_id=auth.uid()$$, 'not a member');
select t.fails($$insert into public.sermons (owner_id,title,org_id) values (auth.uid(),'x',(select v from t.ids where k='org'))$$, 'not a member');

-- 5. member powers
select t.act('b');
select t.fails($$select public.invite_to_org((select v from t.ids where k='org'),'x@y.org','member')$$, 'Only team admins');
select t.fails($$select public.set_member_role((select v from t.ids where k='org'),auth.uid(),'admin')$$, 'Only the owner');
select t.fails($$insert into public.org_members (org_id,user_id,role) values ((select v from t.ids where k='org'),auth.uid(),'owner')$$, 'permission');
select t.fails($$update public.organizations set name='Hijack'$$, 'permission');
select t.fails($$update public.profiles set org_id = gen_random_uuid()$$, 'column');
select t.fails($$select * from public.list_org_invites((select v from t.ids where k='org'))$$, 'Only team admins');
select t.eq((select count(*) from public.list_org_members((select v from t.ids where k='org')) where email is not null), 0::bigint, 'member sees no emails');

-- 6. admin powers
select t.act('d');
select public.accept_invite((select v from t.ids where k='inv_c'));
select t.eq((select public.org_role((select v from t.ids where k='org'))), 'admin', 'D admin');
select t.eq((select count(*) from public.list_org_members((select v from t.ids where k='org')) where email is not null), 3::bigint, 'admin sees emails');
select t.fails($$select public.invite_to_org((select v from t.ids where k='org'),'z@y.org','admin')$$, 'Only the owner can invite an admin');
select public.invite_to_org((select v from t.ids where k='org'),'z@y.org','member');
select t.fails($$select public.remove_member((select v from t.ids where k='org'),'00000000-0000-0000-0000-00000000000a')$$, 'cannot remove');
select t.fails($$select public.transfer_ownership((select v from t.ids where k='org'),auth.uid())$$, 'Only the owner');

-- 7. team files + storage
select t.act('a');
insert into public.files (id,owner_id,org_id,title,storage_path,original_name,mime_type,extension,size_bytes,category)
 values ('11111111-1111-1111-1111-111111111111',auth.uid(),(select v from t.ids where k='org'),'Order of service',
 '00000000-0000-0000-0000-00000000000a/f1/os.pdf','os.pdf','application/pdf','pdf',100,'document');
reset role; insert into storage.objects (bucket_id,name) values ('sermon-files','00000000-0000-0000-0000-00000000000a/f1/os.pdf'); select t.act('a');
select t.act('b');
select t.eq((select count(*) from public.files), 1::bigint, 'B sees team file');
select t.eq((select count(*) from storage.objects), 1::bigint, 'B can read team object');
update public.files set title='tampered';
select t.eq((select title from public.files where id='11111111-1111-1111-1111-111111111111'), 'Order of service', 'B cannot edit A file');
select t.act('c');
select t.eq((select count(*) from public.files), 0::bigint, 'C no files');
select t.eq((select count(*) from storage.objects), 0::bigint, 'C no objects');

-- 8. templates + series
select t.act('a');
insert into public.templates (owner_id,org_id,name,structure) values (auth.uid(),(select v from t.ids where k='org'),'Our Sunday','{"sections":[]}');
select t.act('b');
select t.eq((select count(*) from public.templates where name='Our Sunday'), 1::bigint, 'B sees org template');
delete from public.templates where name='Our Sunday';
select t.eq((select count(*) from public.templates where name='Our Sunday'), 1::bigint, 'member cannot delete');
select t.act('d');
delete from public.templates where name='Our Sunday';
select t.act('a');
select t.eq((select count(*) from public.templates where name='Our Sunday'), 0::bigint, 'admin deleted org template');

-- 9. removing a member detaches their content even though an admin acts
select t.act('b');
insert into public.sermons (owner_id,title,org_id,org_access) values (auth.uid(),'Bea sermon',(select v from t.ids where k='org'),'view');
select t.act('d');
select t.eq((select count(*) from public.sermons where title='Bea sermon'), 1::bigint, 'D sees B sermon');
select public.remove_member((select v from t.ids where k='org'),'00000000-0000-0000-0000-00000000000b');
select t.act('b');
select t.eq((select org_id is null and org_access='none' from public.sermons where title='Bea sermon'), true, 'B content detached');
select t.eq((select count(*) from public.sermons where title='Hope (B edit)'), 0::bigint, 'B lost team access');
select t.eq((select count(*) from public.files), 0::bigint, 'B lost team files');
select t.eq(public.my_org(), null::jsonb, 'B no org');

-- 10. owner rules, transfer, leave, delete
select t.act('a');
select t.fails($$select public.leave_org()$$, 'Transfer ownership');
select public.transfer_ownership((select v from t.ids where k='org'),'00000000-0000-0000-0000-00000000000d');
select t.eq((select public.org_role((select v from t.ids where k='org'))), 'admin', 'A now admin');
select t.act('d');
select t.eq((select public.org_role((select v from t.ids where k='org'))), 'owner', 'D now owner');
select t.act('a');
select public.leave_org();
select t.eq((select org_id is null from public.sermons where title='Hope (B edit)'), true, 'A content detached on leave');
select t.eq((select count(*) from public.files where owner_id=auth.uid() and org_id is null), 1::bigint, 'A file survives leave');
select t.act('d');
select public.delete_org((select v from t.ids where k='org'));
select t.eq((select count(*) from public.org_members), 0::bigint, 'members gone');
select t.eq((select count(*) from public.organizations), 0::bigint, 'org gone');
reset role;
select t.eq((select count(*) from public.files), 1::bigint, 'file row not cascaded away');

-- 11. anon cannot call team functions
set local role anon;
select t.fails($$select public.create_org('x')$$, 'permission denied');
rollback;
\echo ALL ORG TESTS PASSED
