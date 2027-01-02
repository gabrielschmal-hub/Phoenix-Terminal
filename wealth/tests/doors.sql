-- Only people on the list can sign in (016), on a local throwaway Postgres after 001 to 016 (never the live database).
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'null'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 200) end; end $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set off 'select string_agg(split_part(email, ''@'', 1), '','' order by email) from auth.users where banned_until > now()'
\t on
\o /dev/null
alter table auth.users disable trigger user; insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000f1', 'Old@x.it'), ('00000000-0000-0000-0000-0000000000f2', null); alter table auth.users enable trigger user;
insert into auth.sessions(user_id) values ('00000000-0000-0000-0000-0000000000f1'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000a');
insert into wealth_admin.invites(email) values ('bea@x.it'), ('carl@x.it') on conflict do nothing;
\o
select pg_temp.t('before: an old account could still sign in', :'off', 'null');
\o /dev/null
\i sql/016_doors.sql
\o
select pg_temp.t('now only the one that isn''t on the list is switched off', :'off', 'Old');
select pg_temp.t('the date is one the sign-in service can read', 'select banned_until::text from auth.users where email = ''Old@x.it''', '2999-12-31%');
select pg_temp.t('and signed out everywhere', 'select count(*) from auth.sessions where user_id = ''00000000-0000-0000-0000-0000000000f1''', '0');
select pg_temp.t('the others stay signed in', 'select count(*) from auth.sessions', '2');
select pg_temp.be(:A);
select pg_temp.t('Gabriel blocks someone', 'select public.pw_admin_set(''bea@x.it'', ''remove'')', '%');
select pg_temp.t('they can''t sign in any more', :'off', 'Old,bea');
select pg_temp.t('and are signed out', 'select count(*) from auth.sessions where user_id = ''00000000-0000-0000-0000-00000000000b''', '0');
select pg_temp.t('their budgets are still there', 'select count(*) > 0 from auth.users where email = ''bea@x.it''', 'true');
select pg_temp.t('let in again', 'select public.pw_admin_set(''bea@x.it'', ''approve'')', '%');
select pg_temp.t('they can sign in', :'off', 'Old');
select pg_temp.t('an old account let in works again, without a code', 'select public.pw_admin_set(''old@x.it'', ''approve'')', '%');
select pg_temp.t('nobody is switched off', :'off', 'null');
select pg_temp.t('Gabriel can''t lock himself out', 'select public.pw_admin_set(''gabrielschmal@gmail.com'', ''remove'')', 'ERR You can%');
\o /dev/null
delete from wealth_admin.invites where email = 'gabrielschmal@gmail.com';
\o
select pg_temp.t('not even by taking his line away', :'off', 'null');
\o /dev/null
insert into wealth_admin.invites(email) values ('gabrielschmal@gmail.com');
\o
select pg_temp.t('someone new needs the code from the link', 'insert into auth.users(email) values (''new@x.it'') returning ''x''', 'ERR SIGNUPS_CLOSED%');
select pg_temp.t('let in by Gabriel', 'select public.pw_admin_set(''new@x.it'', ''approve'')', '%');
select pg_temp.t('the e-mail alone isn''t enough', 'insert into auth.users(email) values (''new@x.it'') returning ''x''', 'ERR INVITE_CODE%');
select pg_temp.t('with the link it is', 'insert into auth.users(email, raw_user_meta_data) select email, jsonb_build_object(''invite'', code) from wealth_admin.invites where email = ''new@x.it'' returning ''x''', 'x');
select pg_temp.t('and the new account can sign in', :'off', 'null');
set role authenticated;
select pg_temp.t('nobody can switch accounts on or off themselves', 'select wealth_admin.door(''old@x.it'')', 'ERR permission denied%');
reset role;
