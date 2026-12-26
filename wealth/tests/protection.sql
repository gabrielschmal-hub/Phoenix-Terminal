-- Rules for two-step login, invitations, accepted terms, status and backups, on a local throwaway Postgres (never the live database).
create function pg_temp.be(u text, e text, x text default '{}') returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else (jsonb_build_object('sub', u, 'email', e) || x::jsonb)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'ok'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 160) end; end $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set B '''00000000-0000-0000-0000-00000000000b'',''bea@x.it'''
\set C '''00000000-0000-0000-0000-00000000000c'',''carl@x.it'''
\set S '''11111111-0000-0000-0000-00000000000b'''
\t on
\o /dev/null
select pg_temp.be(:B); select public.pw_create_plan('Bea home') as p \gset
select public.pw_save(:'p', 'meta', '{"cats":[{"name":"Größe 🍕 \"q\" $$"}],"n":123456789012}', 0); select public.pw_save(:'p', 'tx-2026-12', '{"list":[{"id":"a","amount":-1250}]}', 0);
insert into auth.sessions(id,user_id,refreshed_at) values(:S,'00000000-0000-0000-0000-00000000000b', now() at time zone 'utc');
insert into auth.identities(provider_id,user_id,identity_data,provider) values('b','00000000-0000-0000-0000-00000000000b','{"email":"Bea@x.it"}','email');
select public.pw_trip_new('Rome','EUR','',array['Zed']);
insert into wealth.push_subs(endpoint,user_id,p256dh,auth) values('https://b','00000000-0000-0000-0000-00000000000b','x','y'),('https://a','00000000-0000-0000-0000-00000000000a','x','y');
\o
-- two-step login and sessions
select pg_temp.t('without two-step login the gate is open', 'select public.pw_gate()', 'ok');
select pg_temp.be(:B, '{"session_id":"11111111-0000-0000-0000-00000000000b","aal":"aal1"}');
select pg_temp.t('a live session is fine', 'select public.pw_gate()', 'ok');
select pg_temp.be(:B, '{"session_id":"22222222-0000-0000-0000-00000000000b"}');
select pg_temp.t('an ended session is out at once', 'select public.pw_gate()', 'out');
select pg_temp.t('an ended session reads nothing', format('select count(*) from public.pw_load(%L)', :'p'), 'ERR no access%');
insert into auth.mfa_factors(user_id,status,secret) values('00000000-0000-0000-0000-00000000000b','unverified','s');
select pg_temp.be(:B, '{"aal":"aal1"}');
select pg_temp.t('a half-finished set-up locks nobody out', 'select public.pw_gate()', 'ok');
update auth.mfa_factors set status='verified';
select pg_temp.t('password alone now needs the code', 'select public.pw_gate()', 'code');
select pg_temp.t('password alone cannot read', format('select count(*) from public.pw_load(%L)', :'p'), 'ERR no access%');
select pg_temp.t('password alone cannot save', format('select public.pw_save(%L,''meta'',''{}'',1)', :'p'), 'ERR%');
select pg_temp.t('password alone cannot see trips', 'select public.pw_trips()', 'ERR%');
select pg_temp.t('password alone cannot delete the account', 'select public.pw_delete_account()', 'ERR sign in first');
select pg_temp.be(:B, '{"aal":"aal2"}');
select pg_temp.t('with the code everything opens', format('select count(*) from public.pw_load(%L)', :'p'), '2');
select pg_temp.t('me says two-step is on', 'select public.pw_me()->>''codes''', '1');
-- terms
select pg_temp.t('nothing accepted yet', 'select coalesce(public.pw_me()->>''accepted'',''none'')', 'none');
select pg_temp.t('accept', 'select public.pw_accept(''2026-12-23'')', '%');
select pg_temp.t('accept twice is fine', 'select public.pw_accept(''2026-12-23'')', '%');
select pg_temp.t('accepted version is kept', 'select public.pw_me()->>''accepted''', '2026-12-23');
select pg_temp.t('nonsense version refused', 'select public.pw_accept(''yes'')', 'ERR%');
-- invitations
select pg_temp.be(:A);
select pg_temp.t('let someone in', 'select public.pw_admin_set(''fay@x.it'',''approve'')', '%');
select pg_temp.t('admin sees the one-time code', 'select length(p->>''code'') from jsonb_array_elements(public.pw_admin_people()->''people'') p where p->>''email''=''fay@x.it''', '20');
select pg_temp.t('no code shown for people who joined', 'select count(*) from jsonb_array_elements(public.pw_admin_people()->''people'') p where (p->>''joined'')::boolean and p->>''code'' is not null', '0');
select pg_temp.t('taking an invited e-mail without the link fails', 'insert into auth.users(email) values(''fay@x.it'') returning ''x''', 'ERR INVITE_CODE%');
select pg_temp.t('guessing the code fails', 'insert into auth.users(email,raw_user_meta_data) values(''fay@x.it'',''{"invite":"nope"}'') returning ''x''', 'ERR INVITE_CODE%');
select pg_temp.t('someone not invited fails', 'insert into auth.users(email,raw_user_meta_data) values(''gus@x.it'',''{"invite":"nope"}'') returning ''x''', 'ERR SIGNUPS_CLOSED%');
select pg_temp.t('the link works', 'insert into auth.users(email,raw_user_meta_data) select ''fay@x.it'', jsonb_build_object(''invite'',code) from wealth_admin.invites where email=''fay@x.it'' returning ''x''', 'x');
select pg_temp.t('the code is used up and not kept', 'select (select count(*) from wealth_admin.invites where email=''fay@x.it'' and code is null)||''/''||(select raw_user_meta_data from auth.users where email=''fay@x.it'')', '1/{}');
select pg_temp.t('an account cannot take another e-mail', 'update auth.users set email=''carl2@x.it'' where email=''fay@x.it'' returning ''x''', 'ERR EMAIL_LOCKED%');
select pg_temp.t('other changes to an account still work', 'update auth.users set email=email, last_sign_in_at=now() where email=''fay@x.it'' returning ''x''', 'x');
-- admin
select pg_temp.be(:C);
select pg_temp.t('status is for the admin only', 'select public.pw_admin_status()', 'ERR admins only');
select pg_temp.t('only the admin sets the lock', 'select public.pw_backup_key_set(''{}'',''AAAAAAAA'')', 'ERR admins only');
select pg_temp.t('only the admin turns off codes', 'select public.pw_admin_set(''bea@x.it'',''codes_off'')', 'ERR admins only');
select pg_temp.be(:A);
select pg_temp.t('status has counts', 'select (public.pw_admin_status()->>''people'')||''/''||(public.pw_admin_status()->>''plans'')||''/''||(public.pw_admin_status()->>''trips'')', '4/1/1');
select pg_temp.t('status counts who was active', 'select public.pw_admin_status()->>''active''', '1');
select pg_temp.t('admin cannot turn off own codes here', 'select public.pw_admin_set(''gabrielschmal@gmail.com'',''codes_off'')', 'ERR Turn off%');
-- space per person
select pg_temp.be(:B, '{"aal":"aal2"}');
select pg_temp.t('I see my space', 'select (public.pw_me()->>''space'')||''/''||((public.pw_me()->>''used'')::int between 100 and 5000)::text', '5242880/true');
select pg_temp.t('members do not see how many people there are', 'select count(*) from jsonb_object_keys(public.pw_me()) k where k in (''people'',''db'')', '0');
select pg_temp.t('a member cannot change the space', 'select public.pw_admin_space(100)', 'ERR admins only');
select pg_temp.t('nor read messages', 'select public.pw_admin_done(gen_random_uuid())', 'ERR admins only');
create function pg_temp.big(n int) returns jsonb language sql as $$ select jsonb_build_object('list', jsonb_agg(md5(random()::text)||md5(random()::text))) from generate_series(1,n) $$;
select pg_temp.t('a big month fits', format('select public.pw_save(%L,''tx-2026-01'',pg_temp.big(15000),0)->>''ok''', :'p'), 'true');
select pg_temp.be(:A);
select pg_temp.t('less space for one person', 'select public.pw_admin_set(''bea@x.it'',''mb:1'')', '%');
select pg_temp.t('admin sees who uses what', 'select (p->>''space'')||''/''||((p->>''used'')::int > 400000)::text from jsonb_array_elements(public.pw_admin_people()->''people'') p where p->>''email''=''bea@x.it''', '1/true');
select pg_temp.be(:B, '{"aal":"aal2"}');
select pg_temp.t('over the limit is refused', format('select public.pw_save(%L,''tx-2026-02'',pg_temp.big(15000),0)', :'p'), 'ERR STORAGE_FULL');
select pg_temp.t('and nothing half-saved', format('select count(*) from public.pw_load(%L) where doc_id=''tx-2026-02''', :'p'), '0');


select pg_temp.t('a month can still be made smaller when full', format('select public.pw_save(%L,''tx-2026-01'',pg_temp.big(50),1)->>''ok''', :'p'), 'true');
select pg_temp.t('then there is room again', format('select public.pw_save(%L,''tx-2026-02'',pg_temp.big(200),0)->>''ok''', :'p'), 'true');
select pg_temp.be(:A);
select pg_temp.t('back to the usual amount', 'select public.pw_admin_set(''bea@x.it'',''mb:0'')', '%');
select pg_temp.t('nonsense amount refused', 'select public.pw_admin_space(0)', 'ERR Choose%');
select pg_temp.t('more for everyone', 'select public.pw_admin_space(8)', '%');
select pg_temp.be(:B, '{"aal":"aal2"}');
select pg_temp.t('everyone has it', 'select public.pw_me()->>''space''', '8388608');
-- messages
delete from net.q;
select pg_temp.t('a member writes', 'select public.pw_message(''Hello'',''someone@else.it'')', '%');
select pg_temp.t('and it carries their own address', 'select email from wealth_admin.messages', 'bea@x.it');
select pg_temp.t('the admin is told', 'select body->>''kind'' from net.q', 'message');
select pg_temp.be('','');
select pg_temp.t('a visitor needs an address', 'select public.pw_message(''Delete me from the trip'','''')', 'ERR Enter a valid%');
select pg_temp.t('a visitor writes', 'select public.pw_message(''Delete me from the trip'',''Zed@x.it'')', '%');
select pg_temp.t('one notice for messages close together', 'select count(*) from net.q', '1');
select pg_temp.t('empty message refused', 'select public.pw_message('' '',''zed@x.it'')', 'ERR Write a message%');
select pg_temp.t('five a day per address', 'select count(public.pw_message(''again'',''zed@x.it'')) from generate_series(1,6)', 'ERR Too many%');
select pg_temp.be(:C);
select pg_temp.t('members cannot read them', 'select public.pw_admin_status()', 'ERR admins only');
select pg_temp.be(:A);
select pg_temp.t('the admin reads them', 'select jsonb_array_length(public.pw_admin_status()->''messages'')||''/''||(public.pw_me()->>''messages'')', '2/2');
select pg_temp.t('and marks one done', 'select public.pw_admin_done((public.pw_admin_status()->''messages''->0->>''id'')::uuid)', '%');
select pg_temp.t('one left', 'select public.pw_me()->>''messages''', '1');
select pg_temp.be(:B, '{"aal":"aal2"}'); select public.pw_trip_new('Full','EUR','',array['Zed']) as t \gset
select (public.pw_trip_get(:'t')->'people'->0->>'id') as me \gset
select pg_temp.t('trip expense fits', format('select public.pw_trip_item(%L,null,jsonb_build_object(''id'',''item01'',''kind'',''expense'',''title'',''A'',''day'',''2026-01-01'',''amount'',5,''payer'',%L,''split'',jsonb_build_object(%L,5)),0)->>''ok''', :'t', :'me', :'me'), 'true');
insert into wealth.docs(plan_id,doc_id,body) select :'p','tx-2025-0'||g, pg_temp.big(20000) from generate_series(1,3) g; update wealth_admin.invites set mb=1 where email='bea@x.it';
select pg_temp.t('a full owner takes no new trip expenses', format('select public.pw_trip_item(%L,null,jsonb_build_object(''id'',''item02'',''kind'',''expense'',''title'',''B'',''day'',''2026-01-01'',''amount'',5,''payer'',%L,''split'',jsonb_build_object(%L,5)),0)->>''ok''', :'t', :'me', :'me'), 'ERR The person who made this trip%');
select pg_temp.t('but one can be removed', format('select public.pw_trip_item_del(%L,null,''item01'')', :'t'), '%');
update wealth_admin.invites set mb=null where email='bea@x.it'; delete from wealth.trips where id=:'t'; select pg_temp.be(:A);
delete from wealth.docs where doc_id in ('tx-2025-01','tx-2025-02','tx-2025-03','tx-2026-01','tx-2026-02','tx-2026-03');
-- backups
select pg_temp.t('no lock, no copy', 'select public.pw_backup_dump()->>''skip''', 'no key');
select pg_temp.t('watch stays quiet before set-up', 'select wealth_backup.watch()', 'not set up');
select pg_temp.t('a private key is refused', 'select public.pw_backup_key_set(jsonb_build_object(''kty'',''EC'',''crv'',''P-256'',''x'',repeat(''a'',43),''y'',repeat(''b'',43),''d'',''z''),''AAAAAAAA'')', 'ERR That is not%');
select pg_temp.t('lock saved', 'select public.pw_backup_key_set(jsonb_build_object(''kty'',''EC'',''crv'',''P-256'',''x'',repeat(''a'',43),''y'',repeat(''b'',43)),''AAAAAAAA'')', '%');
select pg_temp.t('a copy has every table', 'select count(*) from jsonb_object_keys(public.pw_backup_dump()->''data''->''tables'')', (select array_length(wealth_backup.tables(),1)::text));
select pg_temp.t('no table of ours is forgotten', 'select coalesce(string_agg(n.nspname||''.''||c.relname, '',''),''none'') from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind=''r'' and n.nspname in (''wealth'',''wealth_admin'') and not (n.nspname||''.''||c.relname = any(wealth_backup.tables())) and c.relname not in (''backup_runs'', ''trip_reads'', ''reminders'')', 'none');
select pg_temp.t('a good copy passes the check', 'select public.pw_backup_drill(public.pw_backup_dump()->''data'')', 'ok');
select pg_temp.t('a copy with one changed amount fails', 'select public.pw_backup_drill(replace((public.pw_backup_dump()->''data'')::text,''-1250'',''-1251'')::jsonb)', 'different wealth.docs');
select pg_temp.t('a copy with a missing table fails', 'select public.pw_backup_drill((public.pw_backup_dump()->''data'') #- ''{tables,wealth.trips}'')', 'missing wealth.trips');
select pg_temp.t('run logged', 'select public.pw_backup_log(null,''{"sha256":"f","checked":true,"bytes":5}'') is not null', 'true');
select pg_temp.t('wrong fingerprint is not a stored copy', 'select public.pw_backup_log((select id from wealth_admin.backup_runs),''{"sha256":"other"}'') is not null and (select stored_at is null from wealth_admin.backup_runs)', 'true');
update wealth_admin.backup_key set made_at = now() - interval '3 days'; delete from net.q;
select pg_temp.t('watch speaks up when the copy is missing', 'select wealth_backup.watch()', 'told');
select pg_temp.t('and asks for the right notice', 'select body->>''kind'' from net.q', 'backup');
select pg_temp.t('that notice goes to the admin only', 'select string_agg(endpoint,'','') from public.pw_push_targets(''backup'')', 'https://a');
select pg_temp.t('right fingerprint is', 'select public.pw_backup_log((select id from wealth_admin.backup_runs),''{"sha256":"f"}'') is not null', 'true');
select pg_temp.t('watch is happy', 'select wealth_backup.watch()', 'fine');
select pg_temp.t('one good copy a day is enough', 'select public.pw_backup_dump()->>''skip''', 'done already');
-- lost phone, leaving
select pg_temp.t('admin turns off codes for someone', 'select public.pw_admin_set(''bea@x.it'',''codes_off'')', '%');
select pg_temp.t('their devices are signed out too', 'select (select count(*) from auth.sessions)+(select count(*) from auth.mfa_factors)', '0');
select pg_temp.be(:B);
select pg_temp.t('they get back in with the password', 'select public.pw_gate()', 'ok');
select pg_temp.t('deleting the account', 'select public.pw_delete_account()', '%');
select pg_temp.t('nothing about them stays', 'select (select count(*) from wealth.accepts)||''/''||(select count(*) from wealth.audit where detail like ''%%bea@x.it%%'' or user_id=''00000000-0000-0000-0000-00000000000b'')||''/''||(select count(*) from auth.users where email=''bea@x.it'')', '0/0/0');
insert into wealth.audit(at,action) values(now()-interval '13 months','old'); insert into wealth_admin.access_requests(email,declined_at) values('no@x.it', now()-interval '91 days');
select pg_temp.t('old notes and declined requests are cleared', 'select (wealth_backup.take_v2()>=0)::text||(select count(*) from wealth.audit where action=''old'')||(select count(*) from wealth_admin.access_requests where email=''no@x.it'')', 'true__');
select pg_temp.t('cleared for real', 'select (select count(*) from wealth.audit where action=''old'')||''/''||(select count(*) from wealth_admin.access_requests where email=''no@x.it'')', '0/0');
-- who may call what
set role anon;
select pg_temp.t('a visitor cannot read messages', 'select count(*) from wealth_admin.messages', 'ERR permission denied%');
select pg_temp.t('a visitor cannot make a copy', 'select public.pw_backup_dump()', 'ERR permission denied%');
select pg_temp.t('a visitor cannot ask the gate', 'select public.pw_gate()', 'ERR permission denied%');
reset role; set role authenticated;
select pg_temp.t('someone signed in cannot make a copy', 'select public.pw_backup_dump()', 'ERR permission denied%');
select pg_temp.t('nor load one', 'select public.pw_backup_drill(''{}'')', 'ERR permission denied%');
select pg_temp.t('nor read the shared keys', 'select public.pw_push_config()', 'ERR permission denied%');
select pg_temp.t('nor read who accepted', 'select count(*) from wealth.accepts', 'ERR permission denied%');
reset role;
