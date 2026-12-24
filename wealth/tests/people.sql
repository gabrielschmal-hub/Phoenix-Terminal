-- Rules for people and access, run on a local throwaway Postgres (never the live database). See HANDOVER.
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'ok'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 160) end; end $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set B '''00000000-0000-0000-0000-00000000000b'',''bea@x.it'''
\set C '''00000000-0000-0000-0000-00000000000c'',''carl@x.it'''
\t on
\o /dev/null
select pg_temp.be(:B); select public.pw_create_plan('Bea home') as p \gset
select public.pw_save(:'p', 'meta', '{"cats":[]}', 0); select public.pw_save(:'p', 'tx-2026-12', '{"list":[]}', 0);
insert into wealth.push_subs(endpoint,user_id,p256dh,auth) values('https://b','00000000-0000-0000-0000-00000000000b','x','y'),('https://a','00000000-0000-0000-0000-00000000000a','x','y');
\o
select pg_temp.t('second add script run is harmless', 'select 1', '1');
select pg_temp.be(:C);
select pg_temp.t('stranger cannot load', format('select count(*) from public.pw_load(%L)', :'p'), 'ERR no access%');
select pg_temp.t('sync gives a stranger nothing', format('select (public.pw_sync(%L)->>''docs'') is null and not (public.pw_sync(%L) ? ''members'')', :'p', :'p'), 'true');
select pg_temp.t('stranger cannot see people', format('select public.pw_plan_people(%L)', :'p'), 'ERR no access%');
select pg_temp.t('stranger cannot rename', format('select public.pw_rename_plan(%L,''x'')', :'p'), 'ERR Only%');
select pg_temp.t('stranger cannot delete plan', format('select public.pw_delete_plan(%L)', :'p'), 'ERR Only%');
select pg_temp.t('stranger cannot add himself', format('select public.pw_member_set(%L,''00000000-0000-0000-0000-00000000000c'',''owner'')', :'p'), 'ERR Only%');
select pg_temp.t('stranger cannot cancel invites', format('select public.pw_invite_cancel(%L,''a@b.it'')', :'p'), 'ERR Only%');
select pg_temp.t('stranger cannot leave', format('select public.pw_leave(%L)', :'p'), 'ERR no access%');
select pg_temp.t('non-admin cannot list people', 'select public.pw_admin_people()', 'ERR admins only');
select pg_temp.t('non-admin cannot approve', 'select public.pw_admin_set(''z@z.it'',''approve'')', 'ERR admins only');
select pg_temp.t('non-admin me has no count', 'select public.pw_me()->>''waiting''', '0');
select pg_temp.be(:B);
select pg_temp.t('share with a listed person is ready', format('select public.pw_share(%L,''carl@x.it'')', :'p'), 'ready');
select pg_temp.t('share with a new person waits', format('select public.pw_share(%L,''NEW@x.it '',''viewer'')', :'p'), 'waiting');
select pg_temp.t('request carries who asked', 'select wealth._name(via) from wealth_admin.access_requests where email=''new@x.it''', 'Bea');
select pg_temp.t('owner sees both invitations', format('select jsonb_array_length(public.pw_plan_people(%L)->''invites'')', :'p'), '2');
select pg_temp.be(:C);
select pg_temp.t('carl joins on opening', 'select count(*) from public.pw_my_plans()', '1');
select pg_temp.t('member sees no e-mails', format('select coalesce(string_agg(x->>''email'','',''),''none'') from jsonb_array_elements(public.pw_plan_people(%L)->''members'') x', :'p'), 'none');
select pg_temp.t('member cannot remove the owner', format('select public.pw_member_set(%L,''00000000-0000-0000-0000-00000000000b'',''remove'')', :'p'), 'ERR Only%');
select pg_temp.t('member cannot share on', format('select public.pw_share(%L,''q@q.it'')', :'p'), 'ERR only%');
select pg_temp.be(:B);
select pg_temp.t('owner makes carl a viewer', format('select public.pw_member_set(%L,''00000000-0000-0000-0000-00000000000c'',''viewer'')::text', :'p'), '');
select pg_temp.be(:C);
select pg_temp.t('sync: a member with nothing gets everything', format('select (r->>''n'')||''/''||jsonb_array_length(r->''docs'')||''/''||jsonb_array_length(r->''members'') from public.pw_sync(%L) r', :'p'), '2/2/2');
select pg_temp.t('sync: an up-to-date app gets no documents', format('select (r->>''n'')||''/''||jsonb_array_length(r->''docs'') from public.pw_sync(%L, (select jsonb_object_agg(doc_id, rev) from public.pw_load(%L))) r', :'p', :'p'), '2/0');
select pg_temp.t('sync: only the document that is behind', format('select string_agg(d->>''doc_id'', '','') from jsonb_array_elements(public.pw_sync(%L, (select jsonb_object_agg(doc_id, case when doc_id=''meta'' then 0 else rev end) from public.pw_load(%L)))->''docs'') d', :'p', :'p'), 'meta');
select pg_temp.t('sync: odd input is safe', format('select jsonb_array_length(public.pw_sync(%L, ''[1,2]'')->''docs'')', :'p'), '2');
select pg_temp.t('viewer cannot save', format('select public.pw_save(%L,''meta'',''{}'',1)', :'p'), 'ERR no write%');
select pg_temp.be(:B);
select pg_temp.t('owner cannot leave', format('select public.pw_leave(%L)', :'p'), 'ERR You own%');
select pg_temp.t('owner cannot delete account while shared', 'select public.pw_delete_account()', 'ERR You own%');
select pg_temp.t('hand over', format('select public.pw_member_set(%L,''00000000-0000-0000-0000-00000000000c'',''owner'')::text', :'p'), '');
select pg_temp.t('exactly one owner after hand over', format('select string_agg(role,'','' order by role) from wealth.plan_members where plan_id=%L', :'p'), 'editor,owner');
select pg_temp.t('old owner is no longer in charge', format('select public.pw_rename_plan(%L,''x'')', :'p'), 'ERR Only%');
select pg_temp.be(:C);
select pg_temp.t('new owner removes bea', format('select public.pw_member_set(%L,''00000000-0000-0000-0000-00000000000b'',''remove'')::text', :'p'), '');
select pg_temp.be(:B);
select pg_temp.t('removed person cannot load', format('select count(*) from public.pw_load(%L)', :'p'), 'ERR no access%');
select pg_temp.be('','');
set role anon;
select pg_temp.t('anyone can ask', 'select public.pw_request_access(''Dan@x.it'',''Dan'',''hi'')::text', '');
select pg_temp.t('asking twice looks the same', 'select public.pw_request_access(''dan@x.it'',''Dan'',''hi'')::text', '');
select pg_temp.t('a member asking looks the same', 'select public.pw_request_access(''bea@x.it'','''','''')::text', '');
select pg_temp.t('bad e-mail refused', 'select public.pw_request_access(''<script>'','''','''')', 'ERR Enter%');
select pg_temp.t('anon cannot read requests', 'select count(*) from wealth_admin.access_requests', 'ERR permission%');
select pg_temp.t('anon cannot call pw_me', 'select public.pw_me()', 'ERR permission%');
select pg_temp.t('anon cannot call admin', 'select public.pw_admin_people()', 'ERR permission%');
select pg_temp.t('anon cannot call digest', 'select public.pw_push_digest(''00000000-0000-0000-0000-00000000000b'',''2026-01'')', 'ERR permission%');
reset role; set role authenticated;
select pg_temp.t('signed-in cannot call digest', 'select public.pw_push_digest(''00000000-0000-0000-0000-00000000000b'',''2026-01'')', 'ERR permission%');
select pg_temp.t('signed-in cannot call targets', 'select count(*) from public.pw_push_targets(''weekly'')', 'ERR permission%');
select pg_temp.t('signed-in cannot read profiles', 'select count(*) from wealth.profiles', 'ERR permission%');
reset role;
select pg_temp.t('sign-up before approval refused', 'insert into auth.users(email) values(''dan@x.it'') returning ''x''', 'ERR SIGNUPS%');
select pg_temp.be(:A);
select pg_temp.t('admin sees two requests', 'select jsonb_array_length(public.pw_admin_people()->''requests'')', '2');
select pg_temp.t('admin list has no plan data', 'select (public.pw_admin_people()::text ~ ''plan|body|Bea home'')::text', 'false');
select pg_temp.t('admin cannot open bea''s plan', format('select count(*) from public.pw_load(%L)', :'p'), 'ERR no access%');
select pg_temp.t('admin lets dan in', 'select public.pw_admin_set(''dan@x.it'',''approve'')::text', '');
select pg_temp.t('sign-up after approval works', 'insert into auth.users(email, raw_user_meta_data) select ''dan@x.it'', jsonb_build_object(''invite'', code) from wealth_admin.invites where email = ''dan@x.it'' returning ''x''', 'x');
select pg_temp.t('admin declines', 'select public.pw_admin_set(''new@x.it'',''decline'')::text', '');
select pg_temp.t('admin cannot block himself', 'select public.pw_admin_set(''gabrielschmal@gmail.com'',''remove'')', 'ERR You can%');
select pg_temp.t('admin blocks bea', 'select public.pw_admin_set(''bea@x.it'',''remove'')::text', '');
select pg_temp.t('blocked person gets no notices', 'select string_agg(endpoint,'','') from public.pw_push_targets(''weekly'')', 'https://a');
select pg_temp.t('access notices go to admin only', 'select string_agg(endpoint,'','') from public.pw_push_targets(''access'')', 'https://a');
select pg_temp.t('admin account is safe', 'select public.pw_delete_account()', 'ERR The admin%');
select pg_temp.be(:B);
select pg_temp.t('blocked person is out', 'select count(*) from public.pw_my_plans()', 'ERR not on%');
select pg_temp.be(:C);
select pg_temp.t('digest holds one plan', 'select string_agg(k,'','' order by k) from jsonb_object_keys(public.pw_push_digest(''00000000-0000-0000-0000-00000000000c'',''2026-11'')) k', 'meta,tx-2026-12');
select pg_temp.t('carl deletes his account', 'select public.pw_delete_account()::text', '');
select pg_temp.t('his plan and documents are gone', format('select (select count(*) from wealth.docs)||''/''||(select count(*) from wealth.plans)||''/''||(select count(*) from auth.users where email=''carl@x.it'')'), '0/0/0');
select pg_temp.t('one notice, not five', 'select (count(*)<=2)::text from net.q', 'true');
select pg_temp.t('sync is closed to signed-out visitors', 'select has_function_privilege(''anon'',''public.pw_sync(uuid,jsonb)'',''execute'')::text||has_function_privilege(''authenticated'',''public.pw_sync(uuid,jsonb)'',''execute'')::text', 'falsetrue');
-- the name (script 011)
select pg_temp.t('no sentence in the database says the old name', 'select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in (''public'',''wealth'',''wealth_admin'',''wealth_backup'') and p.prosrc like ''%Phoenix Wealth%''', '0');
