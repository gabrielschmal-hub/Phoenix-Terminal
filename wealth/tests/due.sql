-- Rules for the scheduled payment notices (015), run on a local throwaway Postgres after 001 to 015 (never the live database).
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'null'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 400) end; end $$;
\t on
\o /dev/null
delete from wealth.plans; delete from wealth.push_subs;
insert into wealth_admin.invites(email) values ('bea@x.it'), ('carl@x.it') on conflict do nothing;
insert into wealth.plans(id, name, currency, created_by) values ('00000000-0000-0000-0000-0000000000f1', 'Casa', 'EUR', '00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-0000000000f2', 'Carl', 'EUR', '00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-0000000000f3', 'Empty', 'EUR', '00000000-0000-0000-0000-00000000000b');
insert into wealth.plan_members(plan_id, user_id, role) values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000b', 'owner'), ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-00000000000c', 'owner'), ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-00000000000b', 'owner') on conflict do nothing;
insert into wealth.docs(plan_id, doc_id, body) values ('00000000-0000-0000-0000-0000000000f1', 'meta', '{"settings":{"currency":"CHF"},"accounts":[{"name":"Secret account"}],"scheduled":[{"id":"r","name":"Rent","amount":-95000,"freq":"month","start":"2027-01-02","auto":true,"account":"a1"},{"id":"p","name":"Piano","amount":-6000,"freq":"week","start":"2027-01-02","ask":true}]}'),
  ('00000000-0000-0000-0000-0000000000f2', 'meta', '{"scheduled":[{"id":"x","name":"Carl rent","amount":-1,"freq":"month","start":"2027-01-02"}]}'), ('00000000-0000-0000-0000-0000000000f3', 'meta', '{"scheduled":[]}');
insert into wealth.push_subs(endpoint, user_id, p256dh, auth) values ('https://b', '00000000-0000-0000-0000-00000000000b', 'x', 'y'), ('https://c', '00000000-0000-0000-0000-00000000000c', 'x', 'y');
\o
select pg_temp.t('on for a device that has notifications', 'select due from wealth.push_subs where endpoint = ''https://b''', 'true');
select pg_temp.t('each device gets its own budgets, empty ones left out', 'select string_agg((e ->> ''endpoint'') || ''='' || (e -> ''list'' -> 0 ->> ''name''), '','' order by e ->> ''endpoint'') from jsonb_array_elements(public.pw_push_due()) e', 'https://b=Rent,https://c=Carl rent');
select pg_temp.t('with the currency', 'select e ->> ''currency'' from jsonb_array_elements(public.pw_push_due()) e where e ->> ''endpoint'' = ''https://b''', 'CHF');
select pg_temp.t('adds itself or asks', 'select string_agg((l ->> ''auto'') || ''/'' || (l ->> ''ask''), '','' order by l ->> ''name'') from jsonb_array_elements(public.pw_push_due()) e, jsonb_array_elements(e -> ''list'') l where e ->> ''endpoint'' = ''https://b''', 'false/true,true/false');
select pg_temp.t('nothing else of the budget goes along', 'select (public.pw_push_due()::text like ''%Secret%'')::text || (public.pw_push_due()::text like ''%"account"%'')::text', 'falsefalse');
set role authenticated;
select pg_temp.be('00000000-0000-0000-0000-00000000000b', 'bea@x.it');
select pg_temp.t('nobody signed in can read that list', 'select public.pw_push_due()', 'ERR permission denied%');
select pg_temp.t('someone else''s device can''t be switched', 'select public.pw_push_due_set(''https://c'', false)', '%');
select pg_temp.t('her own can', 'select public.pw_push_due_set(''https://b'', false)', '%');
set role anon;
select pg_temp.t('not signed in: no list', 'select public.pw_push_due()', 'ERR permission denied%');
select pg_temp.t('not signed in: no switch', 'select public.pw_push_due_set(''https://b'', true)', 'ERR permission denied%');
reset role;
select pg_temp.t('only hers went off', 'select string_agg(endpoint || ''='' || due, '','' order by endpoint) from wealth.push_subs', 'https://b=false,https://c=true');
select pg_temp.t('and she is left out', 'select string_agg(e ->> ''endpoint'', '','') from jsonb_array_elements(public.pw_push_due()) e', 'https://c');
\o /dev/null
delete from wealth_admin.invites where email = 'carl@x.it';
\o
select pg_temp.t('someone taken off the list hears nothing', 'select jsonb_array_length(public.pw_push_due())', '0');
\o /dev/null
insert into wealth_admin.invites(email) values ('carl@x.it');
update wealth.docs set body = '{"scheduled":"odd"}' where plan_id = '00000000-0000-0000-0000-0000000000f2';
\o
select pg_temp.t('a damaged list doesn''t stop the others', 'select jsonb_array_length(public.pw_push_due())', '0');
