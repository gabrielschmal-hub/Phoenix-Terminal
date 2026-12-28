-- Rules for purchases that arrive from an iPhone, on a local throwaway Postgres (never the live database).
create function pg_temp.be(u text, e text) returns void language sql as $$ select set_config('request.jwt.claims', case when u = '' then '' else jsonb_build_object('sub', u, 'email', e)::text end, false) $$;
create function pg_temp.t(label text, q text, want text) returns text language plpgsql as $$ declare r text; begin begin execute q into r; r := coalesce(r, 'ok'); exception when others then r := 'ERR ' || sqlerrm; end;
  return case when r like want then 'pass  ' else 'FAIL  ' end || label || case when r like want then '' else '  got: ' || left(r, 160) end; end $$;
\set A '''00000000-0000-0000-0000-00000000000a'',''gabrielschmal@gmail.com'''
\set B '''00000000-0000-0000-0000-00000000000b'',''bea@x.it'''
\t on
\o /dev/null
select pg_temp.be(:A); select public.pw_create_plan('Home') as p \gset
select public.pw_pay_key(:'p') as k \gset
select pg_temp.be(:B); select public.pw_create_plan('Bea home') as p2 \gset
select public.pw_pay_key(:'p2') as kb \gset
select pg_temp.be('','');
\o
select pg_temp.t('the key is long', format('select length(%L)', :'k'), '32');
select pg_temp.t('and never stored', format('select count(*) from wealth.pay_keys where key_hash like %L or key_hash = %L', '%' || :'k' || '%', :'k'), '0');
set role anon;
select pg_temp.t('a purchase arrives from the phone', format('select public.pw_pay(%L, ''€12.50'', ''Esselunga  Milano'', ''Visa'')', :'k'), 'Esselunga Milano €12.50 is in Phoenix');
select pg_temp.t('the same one twice in a minute counts once', format('select public.pw_pay(%L, ''€12.50'', ''Esselunga Milano'', ''Visa'')', :'k'), 'Already in%');
select pg_temp.t('without an amount it still arrives', format('select public.pw_pay(%L, '''', ''Bar Luce'')', :'k'), 'Bar Luce is in%');
select pg_temp.t('the play button: no purchase, but it says it is connected', format('select public.pw_pay(%L, '''', '' '')', :'k'), 'Phoenix is connected%');
select pg_temp.t('a wrong key is refused', 'select public.pw_pay(''0123456789abcdef0123456789abcdef'', ''€1'', ''X'')', 'ERR This key%');
select pg_temp.t('no key is refused', 'select public.pw_pay(null, ''€1'', ''X'')', 'ERR This key%');
select pg_temp.t('the phone can''t read what is waiting', 'select public.pw_pays()', 'ERR permission denied%');
select pg_temp.t('nor the table', 'select count(*) from wealth.pays', 'ERR permission denied%');
select pg_temp.t('nor make keys', format('select public.pw_pay_key(%L)', :'p'), 'ERR permission denied%');
reset role;
select pg_temp.be(:A);
select pg_temp.t('and I see when it was checked', 'select (public.pw_pays()->>''test'' is not null)::text', 'true');
select pg_temp.t('I see mine, newest first', 'select (r->>''on'') || jsonb_array_length(r->''list'') || (r->''list''->0->>''shop'') from public.pw_pays() r', 'true2Bar Luce%');
select id as one from wealth.pays where shop = 'Esselunga Milano' \gset
select pg_temp.be(:B);
select pg_temp.t('others see only theirs', 'select jsonb_array_length(public.pw_pays()->''list'')', '0');
select pg_temp.t('and can''t remove mine', format('select public.pw_pay_done(array[%L]::uuid[]) is not null', :'one'), '%');
select pg_temp.t('it is still there', 'select count(*) from wealth.pays', '2');
select pg_temp.t('nor point their key at my budget', format('select public.pw_pay_key(%L)', :'p'), 'ERR You can''t%');
select pg_temp.t('or move it there', format('select public.pw_pay_plan(%L)', :'p'), 'ERR You can''t%');
select pg_temp.be(:A);
select pg_temp.t('added to the budget: gone from the list', format('select (public.pw_pay_done(array[%L]::uuid[]) is not null)::text', :'one'), '%');
select pg_temp.t('one left', 'select jsonb_array_length(public.pw_pays()->''list'')', '1');
select public.pw_pay_key(:'p') as k2 \gset
select pg_temp.t('a new key starts unchecked', 'select (public.pw_pays()->>''test'' is null and public.pw_pays()->>''last'' is null)::text', 'true');
select pg_temp.t('a new key stops the old one', format('select public.pw_pay(%L, ''€1'', ''X'')', :'k'), 'ERR This key%');
select pg_temp.t('and works', format('select public.pw_pay(%L, ''€1'', ''X'')', :'k2'), 'X €1 is in%');
select pg_temp.t('a stolen key can''t flood', format('select count(public.pw_pay(%L, ''€'' || g, ''Y'')) from generate_series(1, 100) g', :'k2'), 'ERR Too many purchases in one hour');
insert into wealth.pays (user_id, amount, shop, at) select '00000000-0000-0000-0000-00000000000a', '€' || g, 'Old', now() - interval '3 hours' from generate_series(1, 300) g;
select pg_temp.t('nor fill the database', format('select public.pw_pay(%L, ''€2'', ''Z'')', :'k2'), 'ERR Too many purchases are waiting%');
delete from wealth_admin.invites where email = 'bea@x.it';
select pg_temp.t('someone blocked can''t send either', format('select public.pw_pay(%L, ''€1'', ''X'')', :'kb'), 'ERR This key%');
select pg_temp.be('00000000-0000-0000-0000-00000000000a','gabrielschmal@gmail.com');
select pg_temp.t('off removes the key and what was waiting', 'select (public.pw_pay_off() is not null)::text', '%');
select pg_temp.t('nothing stays', 'select (select count(*) from wealth.pays where user_id = auth.uid()) || ''/'' || (select count(*) from wealth.pay_keys where user_id = auth.uid())', '0/0');
delete from auth.users where id = '00000000-0000-0000-0000-00000000000b';
select pg_temp.t('deleting an account takes its key', 'select count(*) from wealth.pay_keys', '0');
