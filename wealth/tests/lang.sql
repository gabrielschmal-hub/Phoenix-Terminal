-- The language of a device, on a local throwaway Postgres (never the live database). sh tests/fresh.sh, then: psql -q -d w5 -f tests/lang.sql
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'ok'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 160) end; end $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set B '''00000000-0000-0000-0000-00000000000b'',''bea@x.it'''
\t on
insert into wealth.push_subs(endpoint,user_id,p256dh,auth) values('https://b','00000000-0000-0000-0000-00000000000b','x','y'),('https://a','00000000-0000-0000-0000-00000000000a','x','y');
select pg_temp.t('phones that were already there stay English', 'select string_agg(lang, '','') from wealth.push_subs', 'en,en');
select pg_temp.be(:B);
select pg_temp.t('the app as it was can still save its choices', 'select public.pw_push_prefs(p_endpoint => ''https://b'', p_weekly => true, p_monthly => true, p_quarterly => false, p_quiet => true)::text', 'ok');
select pg_temp.t('and that leaves the language alone', 'select weekly||''/''||quiet||''/''||lang from wealth.push_subs where endpoint = ''https://b''', 'true/true/en');
select pg_temp.t('the new app sends Italian', 'select public.pw_push_prefs(p_endpoint => ''https://b'', p_weekly => true, p_monthly => true, p_quarterly => false, p_quiet => false, p_lang => ''it'')::text', 'ok');
select pg_temp.t('it is kept', 'select lang from wealth.push_subs where endpoint = ''https://b''', 'it');
select pg_temp.t('a made-up language changes nothing', 'select public.pw_push_prefs(''https://b'', true, true, false, false, ''xx'')::text', 'ok');
select pg_temp.t('still Italian', 'select lang from wealth.push_subs where endpoint = ''https://b''', 'it');
select pg_temp.t('nobody changes someone else''s phone', 'select public.pw_push_prefs(''https://a'', true, true, true, false, ''pt'')::text', 'ok');
select pg_temp.t('it is as it was', 'select lang from wealth.push_subs where endpoint = ''https://a''', 'en');
select pg_temp.t('the sender gets the language', 'select string_agg(endpoint||''=''||lang, '','' order by endpoint) from public.pw_push_targets(''weekly'')', '%https://b=it%');
select pg_temp.t('only the sender may read the list', 'select has_function_privilege(''anon'',''public.pw_push_targets(text)'',''execute'')::text||has_function_privilege(''authenticated'',''public.pw_push_targets(text)'',''execute'')::text', 'falsefalse');
select pg_temp.t('signed-out visitors can''t change a phone', 'select has_function_privilege(''anon'',''public.pw_push_prefs(text,boolean,boolean,boolean,boolean,text)'',''execute'')::text', 'false');
