-- Rules for trips, run on a local throwaway Postgres after 001 to 006 (never the live database).
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'null'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 200) end; end $$;
create function pg_temp.it(id text, kind text, amount bigint, payer uuid, split jsonb) returns jsonb language sql as $$ select jsonb_build_object('id', id, 'kind', kind, 'title', 'Dinner', 'day', '2026-12-22', 'amount', amount, 'payer', payer, 'split', split, 'mode', 'equal') $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set B '''00000000-0000-0000-0000-00000000000b'',''bea@x.it'''
\set C '''00000000-0000-0000-0000-00000000000c'',''carl@x.it'''
\set N ''''',''''' 
\t on
\o /dev/null
select pg_temp.be(:B);
select public.pw_trip_new('Sardinia', 'eur', 'sea', array['Paolo', ' Marta ', '', 'paolo']) as t \gset
select public.pw_trip_new('Other', 'EUR', '', array['Zed']) as t2 \gset
select id as b from wealth.trip_people where trip_id = :'t' and user_id is not null \gset
select id as p from wealth.trip_people where trip_id = :'t' and name = 'Paolo' \gset
select id as m from wealth.trip_people where trip_id = :'t' and name = 'Marta' \gset
select id as z from wealth.trip_people where trip_id = :'t2' and name = 'Zed' \gset
select link from wealth.trips where id = :'t' \gset
\o
select pg_temp.t('new trip: me and each name once', format('select string_agg(name, '','' order by added_at) from wealth.trip_people where trip_id=%L', :'t'), 'Bea,Paolo,Marta');
select pg_temp.t('link is long and random', format('select length(%L)', :'link'), '32');
-- outsiders
select pg_temp.be(:C);
select pg_temp.t('another account cannot open it', format('select public.pw_trip_get(%L)', :'t'), 'ERR no access%');
select pg_temp.t('nor add to it', format('select public.pw_trip_item(%L,null,pg_temp.it(''abcdef1'',''expense'',100,%L,jsonb_build_object(%L,100)))', :'t', :'b', :'b'), 'ERR no access%');
select pg_temp.t('nor delete an expense', format('select public.pw_trip_item_del(%L,null,''abcdef1'')', :'t'), 'ERR no access%');
select pg_temp.t('nor change people', format('select public.pw_trip_person(%L,null,''add'',null,''Eve'')', :'t'), 'ERR no access%');
select pg_temp.t('nor delete it', format('select public.pw_trip_set(%L,''delete'')', :'t'), 'ERR Only%');
select pg_temp.t('and does not see it listed', 'select jsonb_array_length(public.pw_trips())', '0');
select pg_temp.be(:N);
select pg_temp.t('signed out: no trips list', 'select public.pw_trips()', 'ERR not on%');
select pg_temp.t('signed out: cannot make a trip', 'select public.pw_trip_new(''x'',''EUR'','''',null)', 'ERR not on%');
select pg_temp.t('signed out without a key: nothing', format('select public.pw_trip_get(%L)', :'t'), 'ERR no access%');
select pg_temp.t('wrong key: nothing', format('select public.pw_trip_get(%L,''deadbeef'')', :'t'), 'ERR no access%');
select pg_temp.t('empty key: nothing', format('select public.pw_trip_get(%L,'''')', :'t'), 'ERR no access%');
select pg_temp.t('wrong link shows nothing', 'select public.pw_trip_peek(''0000'')', 'null');
select pg_temp.t('no link shows nothing', 'select public.pw_trip_peek(null)', 'null');
select pg_temp.t('wrong link cannot join', 'select public.pw_trip_join(''0000'',null,''Eve'')', 'ERR This link%');
select pg_temp.t('the link shows names, no expenses or e-mails', format('select (x ? ''items'')::text||(x::text like ''%%@%%'')::text||jsonb_array_length(x->''people'') from public.pw_trip_peek(%L) x', :'link'), 'falsefalse3');
select pg_temp.t('nobody can take the name of someone with an account', format('select public.pw_trip_join(%L,%L)', :'link', :'b'), 'ERR That name belongs%');
select pg_temp.t('nor pick a person from another trip', format('select public.pw_trip_join(%L,%L)', :'link', :'z'), 'ERR That name belongs%');
select pg_temp.t('a name already there must be picked, not typed', format('select public.pw_trip_join(%L,null,''PAOLO'')', :'link'), 'ERR That name is already%');
\o /dev/null
select public.pw_trip_join(:'link', :'p') ->> 'key' as k \gset
\o
select pg_temp.t('key is long', format('select length(%L)', :'k'), '64');
select pg_temp.t('key is stored only as a fingerprint', format('select count(*) from wealth.trip_keys where hash = %L', :'k'), '0');
select pg_temp.t('guest opens the trip as Paolo', format('select (x->>''me'' = %L)::text||(x->>''owner'') from public.pw_trip_get(%L,%L) x', :'p', :'t', :'k'), 'truefalse');
select pg_temp.t('guest key does not open another trip', format('select public.pw_trip_get(%L,%L)', :'t2', :'k'), 'ERR no access%');
select pg_temp.t('guest cannot use owner actions', format('select public.pw_trip_set(%L,''delete'')', :'t'), 'ERR Only%');
select pg_temp.t('guest cannot remove others', format('select public.pw_trip_person(%L,%L,''remove'',%L)', :'t', :'k', :'m'), 'ERR Only%');
select pg_temp.t('guest cannot rename others', format('select public.pw_trip_person(%L,%L,''rename'',%L,''X'')', :'t', :'k', :'m'), 'ERR You can only%');
select pg_temp.t('guest cannot reach a budget', 'select public.pw_my_plans()', 'ERR not on%');
-- expenses
select pg_temp.t('guest adds an expense', format('select public.pw_trip_item(%L,%L,pg_temp.it(''dinner1'',''expense'',1000,%L,jsonb_build_object(%L,334,%L,333,%L,333)))->>''ok''', :'t', :'k', :'p', :'b', :'p', :'m'), 'true');
select pg_temp.t('it says who added it', format('select (by_person=%L)::text from wealth.trip_items where id=''dinner1''', :'p'), 'true');
select pg_temp.t('parts must add up', format('select public.pw_trip_item(%L,%L,pg_temp.it(''dinner2'',''expense'',1000,%L,jsonb_build_object(%L,999)))', :'t', :'k', :'p', :'b'), 'ERR The parts%');
select pg_temp.t('no negative parts', format('select public.pw_trip_item(%L,%L,pg_temp.it(''dinner2'',''expense'',1000,%L,jsonb_build_object(%L,-1,%L,1001)))', :'t', :'k', :'p', :'b', :'m'), 'ERR Every part%');
select pg_temp.t('no zero total', format('select public.pw_trip_item(%L,%L,pg_temp.it(''dinner2'',''expense'',0,%L,jsonb_build_object(%L,0)))', :'t', :'k', :'p', :'b'), 'ERR %amount%');
select pg_temp.t('nobody from outside in the split', format('select public.pw_trip_item(%L,%L,pg_temp.it(''dinner2'',''expense'',10,%L,jsonb_build_object(%L,10)))', :'t', :'k', :'p', :'z'), 'ERR Someone%');
select pg_temp.t('nor as payer', format('select public.pw_trip_item(%L,%L,pg_temp.it(''dinner2'',''expense'',10,%L,jsonb_build_object(%L,10)))', :'t', :'k', :'z', :'p'), 'ERR Someone%');
select pg_temp.t('a payment needs exactly one other person', format('select public.pw_trip_item(%L,%L,pg_temp.it(''pay0001'',''payment'',10,%L,jsonb_build_object(%L,10)))', :'t', :'k', :'p', :'p'), 'ERR A payment%');
select pg_temp.t('odd id refused', format('select public.pw_trip_item(%L,%L,pg_temp.it(''a b'',''expense'',10,%L,jsonb_build_object(%L,10)))', :'t', :'k', :'p', :'p'), 'ERR %');
select pg_temp.be(:B);
select pg_temp.t('my balance after his dinner', 'select x->>''balance'' from jsonb_array_elements(public.pw_trips()) x where x->>''name''=''Sardinia''', '-334');
select pg_temp.t('I change it with the right version', format('select public.pw_trip_item(%L,null,pg_temp.it(''dinner1'',''expense'',900,%L,jsonb_build_object(%L,300,%L,300,%L,300)),1)->>''ok''', :'t', :'p', :'b', :'p', :'m'), 'true');
select pg_temp.t('an old version does not overwrite it', format('select (x->>''ok'')||(x->''item''->>''amount'') from public.pw_trip_item(%L,null,pg_temp.it(''dinner1'',''expense'',1,%L,jsonb_build_object(%L,1)),1) x', :'t', :'p', :'b'), 'false900');
select pg_temp.t('the earlier version is kept', 'select was->>''amount'' from wealth.trip_log', '1000');
select pg_temp.t('settling: I pay Paolo 300', format('select public.pw_trip_item(%L,null,pg_temp.it(''pay0001'',''payment'',300,%L,jsonb_build_object(%L,300)))->>''ok''', :'t', :'b', :'p'), 'true');
select pg_temp.t('and I am even', 'select x->>''balance'' from jsonb_array_elements(public.pw_trips()) x where x->>''name''=''Sardinia''', '0');
select pg_temp.t('payments do not count as spent', 'select x->>''spent'' from jsonb_array_elements(public.pw_trips()) x where x->>''name''=''Sardinia''', '900');
select pg_temp.t('everyone together is always zero', format('select sum(b)::text from (select p.id, (select coalesce(sum(case when i.payer=p.id then i.amount else 0 end - coalesce((i.split->>p.id::text)::bigint,0)),0) b from wealth.trip_items i where i.trip_id=p.trip_id and i.deleted_at is null) from wealth.trip_people p where p.trip_id=%L) q', :'t'), '0');
select pg_temp.t('cannot remove someone in an expense', format('select public.pw_trip_person(%L,null,''remove'',%L)', :'t', :'m'), 'ERR They are part%');
select pg_temp.t('cannot remove the person who made it', format('select public.pw_trip_person(%L,null,''remove'',%L)', :'t', :'b'), 'ERR The person who made%');
select pg_temp.t('add and remove a new name', format('select (public.pw_trip_person(%L,null,''remove'',public.pw_trip_person(%L,null,''add'',null,''Nina'')) is not null)::text', :'t', :'t'), 'true');
select pg_temp.t('same version: nothing is sent', format('select (x->>''same'')||(x ? ''items'')::text from public.pw_trip_get(%L,null,(select rev from wealth.trips where id=%L)) x', :'t', :'t'), 'truefalse');
select pg_temp.t('delete an expense', format('select public.pw_trip_item_del(%L,null,''pay0001'')::text', :'t'), '%');
select pg_temp.t('it is gone from the trip', format('select jsonb_array_length(public.pw_trip_get(%L)->''items'')', :'t'), '1');
select pg_temp.t('and put it back', format('select public.pw_trip_item(%L,null,pg_temp.it(''pay0001'',''payment'',300,%L,jsonb_build_object(%L,300)),2)->>''ok''', :'t', :'b', :'p'), 'true');
-- finishing, links, accounts
select pg_temp.t('finish it', format('select coalesce(public.pw_trip_set(%L,''close''),''done'')', :'t'), 'done');
select pg_temp.t('finished: no changes', format('select public.pw_trip_item_del(%L,null,''pay0001'')', :'t'), 'ERR This trip is finished%');
select pg_temp.be(:N);
select pg_temp.t('finished: a guest can still read', format('select public.pw_trip_get(%L,%L)->>''closed''', :'t', :'k'), 'true');
select pg_temp.t('finished: a stranger with the link cannot be added', format('select public.pw_trip_join(%L,null,''Late'')', :'link'), 'ERR This trip is finished%');
select pg_temp.be(:B);
select pg_temp.t('reopen and make a new link', format('select coalesce(public.pw_trip_set(%L,''reopen''),'''')||length(public.pw_trip_set(%L,''newlink''))', :'t', :'t'), '32');
select pg_temp.be(:N);
select pg_temp.t('the old link is dead', format('select public.pw_trip_peek(%L)', :'link'), 'null');
select pg_temp.t('and so is the old guest key', format('select public.pw_trip_get(%L,%L)', :'t', :'k'), 'ERR no access%');
select link from wealth.trips where id = :'t' \gset
select pg_temp.be(:C);
select pg_temp.t('someone with an account joins as Paolo, no key needed', format('select (x ? ''key'')::text||(x->>''me''=%L)::text from public.pw_trip_join(%L,%L) x', :'p', :'link', :'p'), 'falsetrue');
select pg_temp.t('and sees it in their list', 'select jsonb_array_length(public.pw_trips())', '1');
select pg_temp.t('joining twice changes nothing', format('select (public.pw_trip_join(%L,%L)->>''me''=%L)::text', :'link', :'m', :'p'), 'true');
select pg_temp.t('but still no budget of the other person', 'select count(*) from public.pw_my_plans()', '0');
select pg_temp.t('member is not the owner', format('select public.pw_trip_set(%L,''newlink'')', :'t'), 'ERR Only%');
select pg_temp.be(:B);
select pg_temp.t('deleting my account hands the trip to Carl', 'select public.pw_delete_account()::text', '%');
select pg_temp.t('trip kept, owner is Carl, my name still on it', format('select (owner=''00000000-0000-0000-0000-00000000000c'')::text||(select string_agg(name,'','' order by added_at) from wealth.trip_people where trip_id=t.id) from wealth.trips t where id=%L', :'t'), 'trueBea,Paolo,Marta');
select pg_temp.t('the trip only I used is gone', format('select count(*) from wealth.trips where id=%L', :'t2'), '0');
select pg_temp.be(:C);
select pg_temp.t('delete the trip', format('select coalesce(public.pw_trip_set(%L,''delete''),''done'')', :'t'), 'done');
select pg_temp.t('nobody opens it any more', format('select public.pw_trip_get(%L)', :'t'), 'ERR no access%');
select pg_temp.t('erased after 30 days', format('with x as (update wealth.trips set deleted_at=now()-interval ''31 days'' where id=%L returning 1) select count(*) from x', :'t'), '1');
select pg_temp.t('housekeeping runs', 'select (wealth_backup.take_v2()>=0)::text', 'true');
select pg_temp.t('nothing of it is left', 'select (select count(*) from wealth.trips)+(select count(*) from wealth.trip_people)+(select count(*) from wealth.trip_items)+(select count(*) from wealth.trip_log)+(select count(*) from wealth.trip_keys)', '0');
select pg_temp.t('tables closed to the browser', 'select string_agg(distinct has_table_privilege(r,''wealth.''||t,''select,insert,update,delete'')::text,'','') from unnest(array[''anon'',''authenticated'']) r, unnest(array[''trips'',''trip_people'',''trip_keys'',''trip_items'',''trip_log'']) t', 'false');
select pg_temp.t('signed-out visitors can run only these', 'select string_agg(p.proname,'','' order by p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=''public'' and p.proname like ''pw_%'' and has_function_privilege(''anon'',p.oid,''execute'')', 'pw_am_i_allowed,pw_message,pw_pay,pw_request_access,pw_trip_get,pw_trip_item,pw_trip_item_del,pw_trip_join,pw_trip_peek,pw_trip_person,pw_trip_photo,pw_trip_read,pw_trip_signup');
