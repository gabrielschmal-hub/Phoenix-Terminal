-- Rules for signing up from a trip link or a shared budget, on a local throwaway Postgres (never the live database).
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'ok'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 160) end; end $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set B '''00000000-0000-0000-0000-00000000000b'',''bea@x.it'''
\t on
\o /dev/null
select pg_temp.be(:A); select public.pw_trip_new('Rome','EUR','',array['Zed','Yan']) as t \gset
select link as l from wealth.trips where id = :'t' \gset
select public.pw_create_plan('Home') as p \gset
select id as zed from wealth.trip_people where name='Zed' \gset
select id as yan from wealth.trip_people where name='Yan' \gset
select pg_temp.be('',''); select public.pw_trip_join(:'l', :'zed', null)->>'key' as zk \gset
select public.pw_trip_join(:'l', :'yan', null)->>'key' as yk \gset
insert into wealth_admin.invites(email,code) values('eva@x.it','evacode');
alter table auth.users disable trigger user; insert into auth.users(id,email) values('00000000-0000-0000-0000-0000000000f0','old@x.it'); alter table auth.users enable trigger user;
\o
set role anon;
select pg_temp.t('no key, no sign-up', format('select public.pw_trip_signup(%L,null,''zed@x.it'')', :'t'), 'ERR no access%');
select pg_temp.t('a wrong key neither', format('select public.pw_trip_signup(%L,''x'',''zed@x.it'')', :'t'), 'ERR no access%');
select pg_temp.t('a guest asks, also on a trip Gabriel made', format('select public.pw_trip_signup(%L,%L,'' Zed@x.it'')::text', :'t', :'zk'), '{"state": "asked"}');
select pg_temp.t('asking again changes nothing', format('select public.pw_trip_signup(%L,%L,''zed@x.it'')::text', :'t', :'zk'), '{"state": "asked"}');
select pg_temp.t('nor get the code of a person invited directly', format('select public.pw_trip_signup(%L,%L,''eva@x.it'')::text', :'t', :'yk'), '{"state": "sent"}');
select pg_temp.t('an existing account is sent to sign in', format('select public.pw_trip_signup(%L,%L,''bea@x.it'')::text', :'t', :'yk'), '{"state": "have"}');
select pg_temp.t('an account that was closed isn''t reopened by a guest', format('select public.pw_trip_signup(%L,%L,''old@x.it'')::text', :'t', :'yk'), '{"state": "asked"}');
reset role; insert into wealth.plan_invites(plan_id,email,role,invited_by) values(:'p','aunt@x.it','editor','00000000-0000-0000-0000-00000000000a'); set role anon;
select pg_temp.t('nor can a guest take the place of someone a budget waits for', format('select public.pw_trip_signup(%L,%L,''aunt@x.it'')::text', :'t', :'yk'), '{"state": "asked"}');
select pg_temp.t('nonsense e-mail refused', format('select public.pw_trip_signup(%L,%L,''zed'')', :'t', :'zk'), 'ERR Enter a valid%');
reset role;
select pg_temp.t('neither is let in', 'select count(*) from wealth_admin.invites where email in (''old@x.it'',''aunt@x.it'')', '0');
select pg_temp.t('asking makes no invitation', 'select count(*) from wealth_admin.invites where email = ''zed@x.it''', '0');
select pg_temp.t('and no account', 'insert into auth.users(email) values(''zed@x.it'') returning ''x''', 'ERR SIGNUPS_CLOSED%');
select pg_temp.be(:A); select pg_temp.t('Gabriel says yes', 'select public.pw_admin_set(''zed@x.it'',''approve'')', '%'); select pg_temp.be('','');
select pg_temp.t('the guest is told a link is on its way, never the code', format('select public.pw_trip_signup(%L,%L,''zed@x.it'')::text', :'t', :'zk'), '{"state": "sent"}');
select pg_temp.t('without the code still no account', 'insert into auth.users(email) values(''zed@x.it'') returning ''x''', 'ERR INVITE_CODE%');
select pg_temp.t('the code makes the account', 'insert into auth.users(id,email,raw_user_meta_data) select ''00000000-0000-0000-0000-00000000000d'',''zed@x.it'', jsonb_build_object(''invite'',code) from wealth_admin.invites where email=''zed@x.it'' returning ''x''', 'x');
select pg_temp.be('00000000-0000-0000-0000-00000000000d','zed@x.it');
select pg_temp.t('and the trip moves into it', format('select (public.pw_trip_join(%L,%L,null)->>''me'') = %L', :'l', :'zed', :'zed'), 'true');
select pg_temp.t('trip is in their list', 'select public.pw_trips()->0->>''name''', 'Rome');
select pg_temp.t('they get a budget of their own', 'select public.pw_create_plan(''My plan'') is not null', 'true');
select pg_temp.t('and still cannot see the owner''s', format('select count(*) from public.pw_load(%L)', :'p'), 'ERR no access%');
select pg_temp.be('','');
select pg_temp.t('their guest key stops working', format('select public.pw_trip_signup(%L,%L,''more@x.it'')', :'t', :'zk'), 'ERR no access%');
select pg_temp.t('there is a limit on tries', format('select max((public.pw_trip_signup(%L,%L,''t''||g||''@x.it'')->>''state'')) from generate_series(1,12) g', :'t', :'yk'), 'ERR Too many tries%');
select pg_temp.be(:A);
-- a trip somebody else made
\o /dev/null
select pg_temp.be(:B); select public.pw_trip_new('Oslo','EUR','',array['Kim']) as t2 \gset
select link as l2 from wealth.trips where id = :'t2' \gset
select id as kim from wealth.trip_people where name='Kim' \gset
select pg_temp.be('',''); select public.pw_trip_join(:'l2', :'kim', null)->>'key' as kk \gset
\o
select pg_temp.t('on someone else''s trip a guest asks', format('select public.pw_trip_signup(%L,%L,''kim@x.it'')::text', :'t2', :'kk'), '{"state": "asked"}');
select pg_temp.t('the admin finds the request', 'select name||''/''||note from wealth_admin.access_requests where email=''kim@x.it''', 'Kim/In the trip Oslo');
select pg_temp.t('and nobody is let in by it', 'insert into auth.users(email) values(''kim@x.it'') returning ''x''', 'ERR SIGNUPS_CLOSED%');
update wealth_admin.access_requests set declined_at=now() where email='kim@x.it';
\o /dev/null
select public.pw_trip_join(:'l', null, 'Kim')->>'key' as kk3 \gset
\o
select pg_temp.t('someone declined can''t come in through a trip', format('select public.pw_trip_signup(%L,%L,''kim@x.it'')::text', :'t', :'kk3'), '{"state": "asked"}');
-- sharing a budget
select pg_temp.be(:A);
select pg_temp.t('the admin shares with someone new: they need their link', format('select public.pw_share(%L,''mum@x.it'')', :'p'), 'link');
select pg_temp.t('no request to himself', 'select count(*) from wealth_admin.access_requests where email=''mum@x.it''', '0');
select pg_temp.t('sharing again keeps the same code', format('select (select code from wealth_admin.invites where email=''mum@x.it'') = (select code from wealth_admin.invites where email=''mum@x.it'' and public.pw_share(%L,''mum@x.it'',''viewer'') = ''link'')', :'p'), 'true');
select pg_temp.t('someone with an account is ready', format('select public.pw_share(%L,''bea@x.it'')', :'p'), 'ready');
select pg_temp.t('mum signs up', 'insert into auth.users(id,email,raw_user_meta_data) select ''00000000-0000-0000-0000-0000000000ee'',''mum@x.it'', jsonb_build_object(''invite'',code) from wealth_admin.invites where email=''mum@x.it'' returning ''x''', 'x');
select pg_temp.be('00000000-0000-0000-0000-0000000000ee','mum@x.it');
select pg_temp.t('and sees the shared budget', 'select string_agg(name||role, '','') from public.pw_my_plans()', 'Homeviewer');
select pg_temp.t('and can start her own', 'select public.pw_create_plan(''Mine'') is not null and (select count(*) from public.pw_my_plans()) = 2', 'true');
select pg_temp.be(:B); select public.pw_create_plan('Bea home') as p2 \gset
select pg_temp.t('other people still need the admin', format('select public.pw_share(%L,''friend@x.it'')', :'p2'), 'waiting');
-- finished trips
select pg_temp.be('00000000-0000-0000-0000-00000000000d','zed@x.it');
select pg_temp.t('an open trip stays on the list', format('select public.pw_trip_hide(%L,true)', :'t'), 'ERR Only a finished%');
select pg_temp.be(:A); select public.pw_trip_set(:'t','close') is null;
select pg_temp.be('00000000-0000-0000-0000-00000000000d','zed@x.it');
select pg_temp.t('a member takes it off their list', format('select (public.pw_trip_hide(%L,true) is not null)::text || jsonb_array_length(public.pw_trips())', :'t'), '%');
select pg_temp.t('gone for them', 'select jsonb_array_length(public.pw_trips())', '0');
select pg_temp.t('a member can''t delete it', format('select public.pw_trip_set(%L,''delete'')', :'t'), 'ERR Only the person%');
select pg_temp.be(:A);
select pg_temp.t('still there for the others', 'select jsonb_array_length(public.pw_trips())', '1');
select pg_temp.t('reopened, it comes back for everyone', format('select public.pw_trip_set(%L,''reopen'') is null', :'t'), 'true');
select pg_temp.be('00000000-0000-0000-0000-00000000000d','zed@x.it');
select pg_temp.t('back on their list', 'select jsonb_array_length(public.pw_trips())', '1');
select pg_temp.be(:A);
select pg_temp.t('delete', format('select public.pw_trip_set(%L,''delete'') is null', :'t'), 'true');
select pg_temp.t('gone', 'select jsonb_array_length(public.pw_trips())', '0');
select pg_temp.be('00000000-0000-0000-0000-00000000000d','zed@x.it');
select pg_temp.t('only its maker can bring it back', format('select public.pw_trip_undelete(%L)', :'t'), 'ERR This trip can%');
select pg_temp.be(:A);
select pg_temp.t('undo', format('select public.pw_trip_undelete(%L)', :'t'), '%');
select pg_temp.t('back with everyone in it', 'select public.pw_trips()->0->>''people''', '4');
set role authenticated;
select pg_temp.t('nobody reads the invitations', 'select count(*) from wealth_admin.invites', 'ERR permission denied%');
reset role;
