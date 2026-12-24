-- Rules for trip photos, run on a local throwaway Postgres after 001 to 010 (never the live database).
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'null'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 200) end; end $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set B '''00000000-0000-0000-0000-00000000000b'',''bea@x.it'''
\set C '''00000000-0000-0000-0000-00000000000c'',''carl@x.it'''
\set N ''''',''''' 
\t on
\o /dev/null
create function pg_temp.pic(n int) returns text language sql immutable as $$ select '/9j/' || repeat('AAAA', n) || 'AP/Z' $$;
select pg_temp.be(:B);
select public.pw_trip_new('Sardinia', 'EUR', 'sea', array['Paolo', 'Marta']) as t \gset
select public.pw_trip_new('Other', 'EUR', '', array['Zed']) as t2 \gset
select id as p from wealth.trip_people where trip_id = :'t' and name = 'Paolo' \gset
select link from wealth.trips where id = :'t' \gset
select link as link2 from wealth.trips where id = :'t2' \gset
\o
-- adding
select pg_temp.t('the person who made it adds a photo', format('select length(public.pw_trip_photo_set(%L, pg_temp.pic(2000), pg_temp.pic(100)))', :'t'), '12');
select pg_temp.t('it takes the place of the ready-made one', format('select x->>''photo'' || ''/'' || (length(x->>''cover'')) || ''/'' || (x->>''small'' = pg_temp.pic(100)) from public.pw_trip_get(%L) x', :'t'), '/12/true');
select pg_temp.t('and reads it back whole', format('select (public.pw_trip_photo(%L)->>''body'' = pg_temp.pic(2000))::text', :'t'), 'true');
select pg_temp.t('it is in the list', 'select string_agg((x->>''name'') || '':'' || coalesce(length(x->>''small'')::text, ''-''), '','' order by x->>''name'') from jsonb_array_elements(public.pw_trips()) x', 'Other:-,Sardinia:408');
select pg_temp.t('the trip counts as changed, so the others get it', format('select rev from wealth.trips where id=%L', :'t'), '2');
-- what is refused
select pg_temp.t('not a JPEG', format('select public.pw_trip_photo_set(%L, ''iVBORw0KGgo'' || repeat(''A'', 400), pg_temp.pic(100))', :'t'), 'ERR This photo can''t be used%');
select pg_temp.t('not base64', format('select public.pw_trip_photo_set(%L, ''/9j/"><script>'' || repeat(''A'', 400), pg_temp.pic(100))', :'t'), 'ERR This photo can''t be used%');
select pg_temp.t('no small copy', format('select public.pw_trip_photo_set(%L, pg_temp.pic(2000), null)', :'t'), 'ERR This photo can''t be used%');
select pg_temp.t('cut off halfway', format('select public.pw_trip_photo_set(%L, ''/9j/'' || repeat(''AAAA'', 200), pg_temp.pic(100))', :'t'), 'ERR This photo can''t be used%');
select pg_temp.t('still carrying the camera''s notes (place, time)', format('select public.pw_trip_photo_set(%L, encode(''\xffd8ffe1''::bytea || ''\x457869660000''::bytea || decode(repeat(''00'', 299), ''hex'') || ''\xffd9''::bytea, ''hex''), pg_temp.pic(100))', :'t'), 'ERR This photo can''t be used%');
select pg_temp.t('the same as real base64', format('select public.pw_trip_photo_set(%L, replace(encode(''\xffd8ffe1''::bytea || ''\x0020457869660000''::bytea || decode(repeat(''00'', 299), ''hex'') || ''\xffd9''::bytea, ''base64''), E''\n'', ''''), pg_temp.pic(100))', :'t'), 'ERR This photo can''t be used%');
select pg_temp.t('without those notes the same bytes are fine', format('select length(public.pw_trip_photo_set(%L, replace(encode(''\xffd8ffe1''::bytea || ''\x0020457869660100''::bytea || decode(repeat(''00'', 299), ''hex'') || ''\xffd9''::bytea, ''base64''), E''\n'', ''''), pg_temp.pic(100)))', :'t'), '12');
select pg_temp.t('too big', format('select public.pw_trip_photo_set(%L, pg_temp.pic(100001), pg_temp.pic(100))', :'t'), 'ERR This photo is too big%');
select pg_temp.t('small copy too big', format('select public.pw_trip_photo_set(%L, pg_temp.pic(2000), pg_temp.pic(5000))', :'t'), 'ERR This photo is too big%');
-- other people
select pg_temp.be(:C);
select pg_temp.t('another account can''t see it', format('select public.pw_trip_photo(%L)', :'t'), 'null');
select pg_temp.t('nor with another trip''s link', format('select public.pw_trip_photo(%L, null, %L)', :'t', :'link2'), 'null');
select pg_temp.t('nor change it', format('select public.pw_trip_photo_set(%L, pg_temp.pic(2000), pg_temp.pic(100))', :'t'), 'ERR Only the person%');
select pg_temp.t('nor remove it', format('select public.pw_trip_photo_set(%L)', :'t'), 'ERR Only the person%');
select pg_temp.be(:N);
select pg_temp.t('a stranger can''t see it', format('select public.pw_trip_photo(%L)', :'t'), 'null');
select pg_temp.t('nor by guessing a key', format('select public.pw_trip_photo(%L, ''abc'')', :'t'), 'null');
select pg_temp.t('someone with the link sees it on the join page', format('select (length(x->>''small'')>0)::text || (public.pw_trip_photo(%L, '''', %L) is not null)::text from public.pw_trip_peek(%L) x', :'t', :'link', :'link'), 'truetrue');
select public.pw_trip_join(:'link', :'p') ->> 'key' as k \gset
select pg_temp.t('a guest in the trip sees it', format('select (public.pw_trip_photo(%L, %L)->>''ver'' = (public.pw_trip_get(%L, %L)->>''cover''))::text', :'t', :'k', :'t', :'k'), 'true');
select pg_temp.t('a guest''s key opens no other trip''s photo', format('select public.pw_trip_photo(%L, %L)', :'t2', :'k'), 'null');
select pg_temp.t('a guest can''t change it', format('select public.pw_trip_photo_set(%L, pg_temp.pic(2000), pg_temp.pic(100))', :'t'), 'ERR Only the person%');
select pg_temp.t('signed out: may look, may not add', 'select has_function_privilege(''anon'',''public.pw_trip_photo(uuid,text,text)'',''execute'')::text || has_function_privilege(''anon'',''public.pw_trip_photo_set(uuid,text,text)'',''execute'')::text', 'truefalse');
select pg_temp.t('the table is closed to the browser', 'select string_agg(distinct has_table_privilege(r,''wealth.trip_photos'',''select,insert,update,delete'')::text,'','') from unnest(array[''anon'',''authenticated'']) r', 'false');
select pg_temp.t('and the helpers too', 'select string_agg(distinct has_function_privilege(r,f,''execute'')::text,'','') from unnest(array[''anon'',''authenticated'']) r, unnest(array[''wealth._jpeg_ok(text)'',''wealth._photo_swap()'',''wealth._used(uuid)'']) f', 'false');
-- changing your mind
select pg_temp.be(:B);
select public.pw_trip_set(:'t', 'photo', 'rock') \g /dev/null
select pg_temp.t('a ready-made photo puts it away', 'select count(*) from wealth.trip_photos', '0');
select pg_temp.t('the trip shows the ready-made one', format('select x->>''photo'' || coalesce(x->>''cover'',''/none'') from public.pw_trip_get(%L) x', :'t'), 'rock/none');
select pg_temp.t('add, then remove', format('select length(public.pw_trip_photo_set(%L, pg_temp.pic(2000), pg_temp.pic(100))) || coalesce(public.pw_trip_photo_set(%L), ''-'')', :'t', :'t'), '12-');
select pg_temp.t('nothing of it stays', 'select count(*) from wealth.trip_photos', '0');
-- space
select wealth._used('00000000-0000-0000-0000-00000000000b') as u0 \gset
select pg_temp.t('add a big one', format('select length(public.pw_trip_photo_set(%L, pg_temp.pic(99000), pg_temp.pic(100)))', :'t'), '12');
select pg_temp.t('by its real size', format('select wealth._used(''00000000-0000-0000-0000-00000000000b'') - %s', :'u0'), '396416');
update wealth_admin.invites set mb = 1 where email = 'bea@x.it';
select public.pw_trip_new('T' || g, 'EUR', '', '{}') from generate_series(1, 3) g \g /dev/null
select pg_temp.t('full: no more photos', 'select string_agg(public.pw_trip_photo_set(t.id, pg_temp.pic(99000), pg_temp.pic(100)), '''') from wealth.trips t where t.name like ''T_''', 'ERR There''s no space left%');
select pg_temp.t('and the refused ones left nothing', 'select count(*) from wealth.trip_photos', '1');
select pg_temp.t('a smaller one always works', format('select length(public.pw_trip_photo_set(%L, pg_temp.pic(50000), pg_temp.pic(100)))', :'t'), '12');
insert into wealth.audit (user_id, action, detail) select '00000000-0000-0000-0000-00000000000b', 'trip', 'cover x' from generate_series(1, 40);
select pg_temp.t('no flooding: 40 a day', format('select public.pw_trip_photo_set(%L, pg_temp.pic(100), pg_temp.pic(100))', :'t'), 'ERR That''s a lot of photos%');
delete from wealth.audit where detail = 'cover x'; update wealth_admin.invites set mb = null where email = 'bea@x.it';
-- deleting
select pg_temp.t('delete the trip', format('select coalesce(public.pw_trip_set(%L,''delete''),''done'')', :'t'), 'done');
select pg_temp.t('then nobody sees the photo, link or not', format('select coalesce(public.pw_trip_photo(%L)::text,''-'') || coalesce(public.pw_trip_photo(%L,%L)::text,''-'') || coalesce(public.pw_trip_photo(%L,null,%L)::text,''-'')', :'t', :'t', :'k', :'t', :'link'), '---');
select public.pw_trip_undelete(:'t') \g /dev/null
select pg_temp.t('undo brings it back', format('select (public.pw_trip_photo(%L) is not null)::text', :'t'), 'true');
select public.pw_trip_set(:'t', 'delete') \g /dev/null
update wealth.trips set deleted_at = now() - interval '31 days' where id = :'t';
select wealth_backup.take_v2() \g /dev/null
select pg_temp.t('after 30 days it is erased with the trip', 'select count(*) from wealth.trip_photos', '0');
-- leaving
select pg_temp.t('a photo on a trip with someone else', format('select length(public.pw_trip_photo_set(%L, pg_temp.pic(2000), pg_temp.pic(100)))', :'t2'), '12');
select pg_temp.be(:C);
select public.pw_trip_join(:'link2', null, 'Carl') \g /dev/null
select pg_temp.t('Carl joins with his account and sees it', format('select (public.pw_trip_photo(%L) is not null)::text', :'t2'), 'true');
select pg_temp.be(:B);
select pg_temp.t('I delete my account', 'select public.pw_delete_account()::text', '%');
select pg_temp.t('the trip stays with Carl, my photo is gone', format('select (select owner from wealth.trips where id=%L)::text || ''/'' || (select count(*) from wealth.trip_photos)', :'t2'), '00000000-0000-0000-0000-00000000000c/0');
select pg_temp.be(:C);
select pg_temp.t('Carl still opens the trip, without a photo', format('select x->>''name'' || coalesce(x->>''cover'',''/none'') from public.pw_trip_get(%L) x', :'t2'), 'Other/none');
select pg_temp.t('and can add his own', format('select length(public.pw_trip_photo_set(%L, pg_temp.pic(2000), pg_temp.pic(100)))', :'t2'), '12');
select pg_temp.t('the nightly copy takes photos along', 'select (''wealth.trip_photos'' = any(wealth_backup.tables()))::text', 'true');
