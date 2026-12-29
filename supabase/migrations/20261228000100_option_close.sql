-- 28 Dec 2026 (Gabriel: "options data always correct and in"). Option chains read right after the US close, while the closing bid and
-- ask are still published; Yahoo blanks them overnight on trading days, before Phoenix's 06:00 run. Written by the option_close
-- function, read by phoenix.py the next morning. Service role only: no policy means nobody else can read it.
create table if not exists public.option_close (
  d date not null, ticker text not null, prio int not null default 2, status text not null default 'todo',   -- todo, busy, ok, partial, failed
  tries int not null default 0, claimed_at timestamptz, spot numeric, asof timestamptz, source text, n int, quoted int, near numeric, exps int,
  note text, rows jsonb, at timestamptz, primary key (d, ticker));
alter table public.option_close enable row level security;
revoke all on public.option_close from anon, authenticated;
-- new tables here give service_role no read or write by themselves: without this the first night (28 Dec) read all 169 names and saved none
grant select, insert, update on public.option_close to service_role;

-- the session whose close can be read now: today from 16:20 New York time (Yahoo's option quotes run 15 minutes late), else none
create or replace function public.px_option_day() returns date language sql stable set search_path = public as $f$
  select case when extract(isodow from et) <= 5 and et::time >= time '16:20'
     and et::date <> all (array['2026-11-26','2026-12-25','2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31',
                                '2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24']::date[]) then et::date end
  from (select now() at time zone 'America/New_York' et) x $f$;

-- every name Phoenix needs a chain for: open option trades first, then the MME map, then the options screen
create or replace function public.px_option_names() returns table (ticker text, prio int) language sql stable security definer set search_path = public as $f$
  select t, min(p) from (
    select f.ticker t, 0 p from ic_forward f where f.status in ('open','pending')
    union all select x->>'ticker', 1 from (select payload from snapshots where name = 'mme_map.json' order by created_at desc limit 1) m,
                     jsonb_each(m.payload->'groups') g, jsonb_array_elements(g.value) x
    union all select jsonb_array_elements_text(coalesce(m.payload->'missing', '[]'::jsonb)), 1 from (select payload from snapshots where name = 'mme_map.json' order by created_at desc limit 1) m
    union all select jsonb_object_keys(u.payload->'names'), 2 from (select payload from snapshots where name = 'ic_universe.json' order by created_at desc limit 1) u
    union all select jsonb_array_elements_text(coalesce(u.payload->'wanted', '[]'::jsonb)), 2 from (select payload from snapshots where name = 'ic_universe.json' order by created_at desc limit 1) u
    union all select distinct v.ticker, 2 from ic_vol_history v where v.d >= current_date - 7
  ) a where t ~ '^[A-Z]{1,5}([.-][A-Z])?$' and t not in ('SPX','NDX','RUT','VIX') group by t $f$;

-- hand out the next names, each to one caller only. A name gets three tries; the later ones wait 15 minutes.
create or replace function public.px_option_claim(p_n int) returns table (d date, ticker text) language plpgsql security definer set search_path = public as $f$
#variable_conflict use_column
declare day date := px_option_day();
begin
  if day is null then return; end if;
  insert into option_close (d, ticker, prio) select day, n.ticker, n.prio from px_option_names() n on conflict do nothing;
  return query
    update option_close o set status = 'busy', tries = o.tries + 1, claimed_at = now()
    where (o.d, o.ticker) in (
      select c.d, c.ticker from option_close c where c.d = day and c.tries < 3
        and (c.status = 'todo' or (c.status in ('partial','failed') and c.at < now() - interval '15 minutes') or (c.status = 'busy' and c.claimed_at < now() - interval '4 minutes'))
      order by c.tries, c.prio, c.ticker limit greatest(1, least(p_n, 20)) for update skip locked)
    returning o.d, o.ticker;
end $f$;

create or replace function public.px_option_close_summary() returns jsonb language sql stable security definer set search_path = public as $f$
  select jsonb_build_object('d', max(d), 'names', count(*), 'ok', count(*) filter (where status = 'ok'), 'partial', count(*) filter (where status = 'partial'),
    'failed', count(*) filter (where status = 'failed'), 'left', count(*) filter (where status in ('todo','busy')))
  from option_close where d = (select max(d) from option_close) $f$;

-- the clock: every 2 minutes, only while something is left to read (16:20 to 19:30 New York time)
create or replace function public.px_option_close_tick() returns text language plpgsql security definer set search_path = public as $f$
declare day date := px_option_day();
begin
  if day is null or (now() at time zone 'America/New_York')::time > time '19:30' then return 'closed'; end if;
  if exists (select 1 from option_close where d = day) and not exists (select 1 from option_close where d = day and tries < 3
      and (status in ('todo','busy') or (status in ('partial','failed') and at < now() - interval '15 minutes'))) then return 'done'; end if;
  perform px_call_fn('option_close', '{}'::jsonb);
  return 'called';
end $f$;

revoke execute on function public.px_option_day(), public.px_option_names(), public.px_option_claim(int), public.px_option_close_summary(), public.px_option_close_tick() from public, anon, authenticated;
grant execute on function public.px_option_claim(int), public.px_option_close_summary() to service_role;

do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname in ('px-option-close','px-option-close-prune');
  perform cron.schedule('px-option-close', '*/2 20-23 * * 1-5', 'select public.px_option_close_tick()');
  perform cron.schedule('px-option-close-prune', '35 3 * * *', $c$delete from public.option_close where d < current_date - 10$c$);
end $$;
