-- Rules for bills, news and reminders (013), run on a local throwaway Postgres after 001 to 013 (never the live database).
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'null'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 300) end; end $$;
create function pg_temp.it(id text, kind text, amount bigint, payer uuid, split jsonb, w jsonb default null) returns jsonb language sql as $$ select jsonb_build_object('id', id, 'kind', kind, 'title', 'Dinner', 'day', '2026-12-22', 'amount', amount, 'payer', payer, 'split', split, 'mode', 'equal', 'weights', w) $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set B '''00000000-0000-0000-0000-00000000000b'',''bea@x.it'''
\set C '''00000000-0000-0000-0000-00000000000c'',''carl@x.it'''
\set N ''''',''''' 
\t on
\o /dev/null
delete from wealth.trips; delete from wealth.plans; delete from wealth.push_subs; delete from wealth.follows; truncate net.q;
select pg_temp.be(:B);
select public.pw_trip_new('Sardinia', 'EUR', 'sea', array['Carl', 'Marta']) as t \gset
select public.pw_trip_new('Other', 'EUR', '', array['Zed']) as t2 \gset
select id as b from wealth.trip_people where trip_id = :'t' and user_id is not null \gset
select id as c from wealth.trip_people where trip_id = :'t' and name = 'Carl' \gset
select id as m from wealth.trip_people where trip_id = :'t' and name = 'Marta' \gset
select link from wealth.trips where id = :'t' \gset
select pg_temp.be(:C); select public.pw_trip_join(:'link', :'c');
select pg_temp.be(:N); select public.pw_trip_join(:'link', :'m') ->> 'key' as mk \gset
\o
select pg_temp.be(:N);
select pg_temp.t('a guest with the key may have a bill read', format('select public.pw_trip_read(%L, %L)', :'t', :'mk'), '%"EUR"%');
select pg_temp.t('without a key nobody may', format('select public.pw_trip_read(%L, null)', :'t'), 'ERR no access%');
select pg_temp.t('nor with a key of another trip', format('select public.pw_trip_read(%L, %L)', :'t2', :'mk'), 'ERR no access%');
select pg_temp.t('a guest can''t switch news on', format('select public.pw_follow(''trip'', %L, true)', :'t'), 'ERR You''re not part%');
select pg_temp.t('or see who can be reminded', format('select public.pw_remind_who(''trip'', %L)', :'t'), 'ERR You''re not part%');
\o /dev/null
insert into wealth.trip_reads (trip_id, person_id) select :'t', :'m' from generate_series(1, 14);
\o
select pg_temp.t('fifteen an hour for one person', format('select public.pw_trip_read(%L, %L)', :'t', :'mk'), 'ERR No more bills%');
select pg_temp.be(:B);
select pg_temp.t('someone else in the trip still can', format('select public.pw_trip_read(%L)', :'t'), '%EUR%');
\o /dev/null
insert into wealth.trip_reads (trip_id, person_id) select :'t', gen_random_uuid() from generate_series(1, 30);
\o
select pg_temp.t('forty a day for one trip', format('select public.pw_trip_read(%L)', :'t'), 'ERR No more bills%');
select pg_temp.t('another trip isn''t affected', format('select public.pw_trip_read(%L)', :'t2'), '%EUR%');
\o /dev/null
insert into wealth.trip_reads (trip_id, person_id) select :'t', gen_random_uuid() from generate_series(1, 260);
\o
select pg_temp.t('three hundred a day for everyone together', format('select public.pw_trip_read(%L)', :'t2'), 'ERR No more bills%');
\o /dev/null
update wealth.trip_reads set at = now() - interval '3 days';
\o
select pg_temp.t('it starts again the next day', format('select public.pw_trip_read(%L)', :'t'), '%EUR%');
select pg_temp.t('and old counts are gone', 'select count(*) from wealth.trip_reads', '1');
-- news
select pg_temp.t('nobody asked for news: an expense sends nothing', format('select public.pw_trip_item(%L, null, %L::jsonb) ->> ''ok'' || (select count(*) from net.q)', :'t', pg_temp.it('dinner-1', 'expense', 9000, :'b', jsonb_build_object(:'b', 3000, :'c', 3000, :'m', 3000))), 'true0');
select pg_temp.be(:C);
select pg_temp.t('Carl turns news on', format('select public.pw_follow(''trip'', %L, true)', :'t'), '');
select pg_temp.t('twice is fine', format('select public.pw_follow(''trip'', %L, true)', :'t'), '');
select pg_temp.t('and sees it''s on', 'select public.pw_follows()', '["' || :'t' || '"]');
select pg_temp.t('not for a trip he isn''t in', format('select public.pw_follow(''trip'', %L, true)', :'t2'), 'ERR You''re not part%');
select pg_temp.t('nor with a wrong kind', format('select public.pw_follow(''x'', %L, true)', :'t'), 'ERR You''re not part%');
\o /dev/null
select public.pw_push_subscribe('https://push/carl', 'pk', 'au', false, false, false); select public.pw_trip_item(:'t', null, pg_temp.it('own-one1', 'expense', 100, :'c', jsonb_build_object(:'c', 100)));
\o
select pg_temp.t('his own expense tells him nothing', 'select count(*) from net.q', '0');
select pg_temp.be(:B);
select pg_temp.t('Bea adds one', format('select public.pw_trip_item(%L, null, %L::jsonb) ->> ''ok''', :'t', pg_temp.it('dinner-2', 'expense', 8600, :'b', jsonb_build_object(:'b', 4000, :'c', 4600))), 'true');
select pg_temp.t('Carl''s notification is on its way, with no names or amounts in it', 'select jsonb_agg(body) from net.q', '[{"ref": "%", "item": "dinner-2", "kind": "trip"}]');
select pg_temp.t('what it will say', 'select public.pw_push_news((select body from net.q))::text', '%"amount": 8600%');
select pg_temp.t('his part', 'select public.pw_push_news((select body from net.q)) #>> ''{targets,0,part}''', '4600');
select pg_temp.t('who, what, where', 'select (x ->> ''who'') || (x ->> ''what'') || (x ->> ''name'') || (x ->> ''bill'') from public.pw_push_news((select body from net.q)) x', 'BeaDinnerSardiniafalse');
select pg_temp.t('only his device', 'select jsonb_array_length(public.pw_push_news((select body from net.q)) -> ''targets'')', '1');
select pg_temp.t('changing an expense sends nothing more', format('select public.pw_trip_item(%L, null, %L::jsonb, 1) ->> ''ok'' || (select count(*) from net.q)', :'t', pg_temp.it('dinner-2', 'expense', 8600, :'b', jsonb_build_object(:'b', 8600))), 'true1');
\o /dev/null
truncate net.q; select pg_temp.be(:N); select public.pw_trip_item(:'t', :'mk', pg_temp.it('guest-01', 'expense', 500, :'m', jsonb_build_object(:'c', 500), '{"v":1,"who":[],"on":[],"l":[["Pizza",500,1,{}]]}'));
\o
select pg_temp.t('a guest''s expense reaches him too, as a bill', 'select (x ->> ''who'') || (x ->> ''bill'') from public.pw_push_news((select body from net.q)) x', 'Martatrue');
\o /dev/null
truncate net.q; select public.pw_trip_item(:'t', :'mk', pg_temp.it('paid-001', 'payment', 700, :'m', jsonb_build_object(:'c', 700)));
\o
select pg_temp.t('and a payment says to whom', 'select (x ->> ''item'') || (x ->> ''payer'') || (x ->> ''to'') from public.pw_push_news((select body from net.q)) x', 'paymentMartaCarl');
select pg_temp.be(:C);
select pg_temp.t('a signed-in person can''t read notifications', 'set local role authenticated; select public.pw_push_news(''{}'')', 'ERR%');
reset role;
\o /dev/null
select public.pw_follow('trip', :'t', false); truncate net.q; select pg_temp.be(:B); select public.pw_trip_item(:'t', null, pg_temp.it('dinner-3', 'expense', 100, :'b', jsonb_build_object(:'b', 100)));
\o
select pg_temp.t('switched off again: nothing', 'select count(*) from net.q', '0');
-- a shared budget
\o /dev/null
select public.pw_accept('2099-01-01'); select public.pw_create_plan('Casa', 'EUR') as pl \gset
select public.pw_save(:'pl', 'meta', '{"settings":{"currency":"EUR"}}', 0); select public.pw_share(:'pl', 'carl@x.it', 'editor'); select pg_temp.be(:C); select public.pw_my_plans();
select public.pw_follow('plan', :'pl', true); truncate net.q; select pg_temp.be(:B);
select public.pw_save(:'pl', 'tx-2026-12', '{"list":[{"id":"a1","amount":-4500,"payee":"Esselunga","date":"2026-12-26"},{"id":"a2","amount":100000,"payee":"Salary"},{"id":"a3","amount":-900,"xfer":"x"}]}', 0);
\o
select pg_temp.t('budget: one purchase is news, salary and transfers aren''t', 'select body ->> ''n'' || (body ->> ''item'') from net.q', '1a1');
select pg_temp.t('what it says', 'select (x ->> ''who'') || (x ->> ''what'') || (x ->> ''amount'') || (x ->> ''name'') || jsonb_array_length(x -> ''targets'') from public.pw_push_news((select body from net.q)) x', 'BeaEsselunga4500Casa1');
\o /dev/null
truncate net.q; select public.pw_save(:'pl', 'tx-2026-12', '{"list":[{"id":"a1","amount":-4600,"payee":"Esselunga","date":"2026-12-26"},{"id":"a2","amount":100000,"payee":"Salary"}]}', 1);
\o
select pg_temp.t('editing one isn''t news', 'select count(*) from net.q', '0');
\o /dev/null
select public.pw_save(:'pl', 'tx-2026-12', '{"list":[{"id":"a1","amount":-4600},{"id":"b1","amount":-1,"payee":"x"},{"id":"b2","amount":-1},{"id":"b3","amount":-1}]}', 2);
\o
select pg_temp.t('three at once are one notification', 'select count(*) || max(body ->> ''n'') from net.q', '13');
select pg_temp.t('a strange document is still saved', format('select public.pw_save(%L, ''tx-2026-11'', ''{"list":"odd"}'', 0) ->> ''ok''', :'pl'), 'true');
\o /dev/null
truncate net.q; select pg_temp.be(:C); select public.pw_save(:'pl', 'tx-2026-10', '{"list":[{"id":"c1","amount":-5,"payee":"Bar"}]}', 0);
\o
select pg_temp.t('his own purchases tell him nothing', 'select count(*) from net.q', '0');
\o /dev/null
select public.pw_leave(:'pl'); select pg_temp.be(:B); select public.pw_save(:'pl', 'tx-2026-09', '{"list":[{"id":"d1","amount":-5,"payee":"Bar"}]}', 0);
\o
select pg_temp.t('someone who left hears nothing', 'select count(*) from net.q', '0');
-- reminders
select pg_temp.t('who a reminder reaches', format('select public.pw_remind_who(''trip'', %L)', :'t'), '%"can": true, "name": "Carl"%"can": false, "name": "Marta"%');
select pg_temp.t('sent to one device', format('select public.pw_remind(''trip'', %L, %L)', :'t', E'  Add what you\n paid '), '1');
select pg_temp.t('its text is tidied', 'select x ->> ''text'' || ''|'' || (x ->> ''who'') || ''|'' || (x ->> ''name'') || jsonb_array_length(x -> ''targets'') from public.pw_push_news((select body from net.q)) x', 'Add what you paid|Bea|Sardinia1');
select pg_temp.t('not empty', format('select public.pw_remind(''trip'', %L, '' '')', :'t'), 'ERR Write up to%');
select pg_temp.t('not too long', format('select public.pw_remind(''trip'', %L, repeat(''x'', 161))', :'t'), 'ERR Write up to%');
\o /dev/null
select public.pw_remind('trip', :'t', 'b'); select public.pw_remind('trip', :'t', 'c');
\o
select pg_temp.t('three a day', format('select public.pw_remind(''trip'', %L, ''d'')', :'t'), 'ERR You sent three%');
select pg_temp.t('nobody to reach: nothing sent, nothing counted', format('select public.pw_remind(''trip'', %L, ''d'')', :'t2'), '0');
select pg_temp.be(:C);
select pg_temp.t('not into a trip he isn''t in', format('select public.pw_remind(''trip'', %L, ''d'')', :'t2'), 'ERR You''re not part%');
select pg_temp.t('nor a budget he left', format('select public.pw_remind(''plan'', %L, ''d'')', :'pl'), 'ERR You''re not part%');
select pg_temp.t('no table can be read from the browser', 'set local role authenticated; select count(*) from wealth.reminders', 'ERR permission denied%');
reset role;
select pg_temp.t('a deleted trip''s news goes nowhere', format('update wealth.trips set deleted_at = now() where id = %L; select coalesce(jsonb_array_length(public.pw_push_news(jsonb_build_object(''kind'', ''remind'', ''item'', (select id from wealth.reminders limit 1))) -> ''targets''), 0)', :'t'), '0');
select pg_temp.t('the nightly copy knows every lasting table', 'select string_agg(c.relname, '','') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = ''wealth'' and c.relkind = ''r'' and not (''wealth.'' || c.relname = any(wealth_backup.tables()))', '%reminders%');
