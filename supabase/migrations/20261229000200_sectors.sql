-- 29 Dec 2026 · the eleven sectors with holdings, weights and returns, every day (supabase/functions/sectors). Safe to re-run.
create table if not exists public.sector_etfs (d date primary key, payload jsonb, ok boolean not null default false, tries int not null default 0, tried_at timestamptz, updated_at timestamptz);
alter table public.sector_etfs enable row level security; revoke all on public.sector_etfs from anon, authenticated;
grant select, insert, update, delete on public.sector_etfs to service_role;

-- the weekly log, kept for good (nothing prunes it): per sector (and SPY) the trend at the week's end, what it was the week before, the week's move, the two holdings
-- that did most of it, and the reason in the words of the briefs. done = a finished week, never rewritten; later = worked out afterwards from closes, not on the day
create table if not exists public.sector_weeks (w date not null, sector text not null, d date not null, label text not null, was text, ret numeric not null, mkt numeric not null, mv jsonb not null default '[]',
  why text, why_d date, why_kind text, done boolean not null default false, later boolean not null default false, updated_at timestamptz, primary key (w, sector));
-- what the daily and weekly briefs said about a sector: per brief the best sentence for up and for down
create table if not exists public.sector_notes (w date not null, sector text not null, dir int not null, d date not null, kind text not null, txt text not null, score numeric not null default 0, primary key (w, sector, dir, d, kind));
alter table public.sector_weeks enable row level security; revoke all on public.sector_weeks from anon, authenticated; grant select, insert, update, delete on public.sector_weeks to service_role;
alter table public.sector_notes enable row level security; revoke all on public.sector_notes from anon, authenticated; grant select, insert, update, delete on public.sector_notes to service_role;

-- one row per session: money in and out of all US sector ETFs, how many stocks of each sector beat the S&P 500, and every fund's share count (a week later that gives the week)
create table if not exists public.sector_flows (d date primary key, payload jsonb not null, updated_at timestamptz);
alter table public.sector_flows enable row level security; revoke all on public.sector_flows from anon, authenticated; grant select, insert, update, delete on public.sector_flows to service_role;

-- after the close: until the session is stored with all eleven holdings files, at most eight times, 20 minutes apart. Then twice more the next morning: when Phoenix's
-- new industry file is in (before 10:00 in Milan, so the brief has it) and from 07:00 New York time, because State Street publishes a day's holdings overnight.
create or replace function public.px_sectors_tick() returns text language plpgsql security definer set search_path = public as $f$
declare s date := px_last_session(); et timestamp := now() at time zone 'America/New_York'; r sector_etfs; again boolean;
begin
  -- a new brief: read it for reasons (the function stamps the lane when it is done, no outside requests)
  if exists (select 1 from sector_weeks) and (select max(created_at) from snapshots where name = 'wire.json') > coalesce((select ts from heartbeats where lane = 'sector_why'), '-infinity') then perform px_call_fn('sectors', '{"why":true}'::jsonb); end if;
  -- money and breadth: once after the close, when the holdings (which say what belongs where) are in, and once more in the morning, when the funds' new share counts are out
  -- never while New York trades: the returns in the list are live then, and the row is about a close
  if not (extract(isodow from et) < 6 and et::time between time '09:25' and time '16:25') and exists (select 1 from sector_etfs where d = s and payload->'funds'->'XLK' ? 'all') and coalesce((select ts from heartbeats where lane = 'sector_flows'), '-infinity') < now() - interval '25 minutes'
     and (not exists (select 1 from sector_flows where d = s) or et::date > s and et::time between time '07:00' and time '09:25' and exists (select 1 from sector_flows where d = s and updated_at < (et::date + time '07:00') at time zone 'America/New_York'))
    then perform px_call_fn('sectors', jsonb_build_object('flows', true, 'd', s)); end if;
  select * into r from sector_etfs where d = s;
  if r.d is not null and r.tried_at > now() - interval '19 minutes' then return 'waiting'; end if;
  again := et::time < time '09:25' and (et::date > s and et::time >= time '07:00' and r.updated_at < (et::date + time '07:00') at time zone 'America/New_York'
           or exists (select 1 from snapshots where name = 'industry.json' and created_at > r.updated_at));
  if r.d is not null and r.ok and not again then return 'done'; end if;
  if r.d is not null and not r.ok and r.tries >= 8 and r.tried_at > now() - interval '6 hours' then return 'given up for now'; end if;
  insert into sector_etfs (d, tries, tried_at) values (s, 1, now()) on conflict (d) do update set tries = case when sector_etfs.tried_at < now() - interval '6 hours' then 1 else sector_etfs.tries + 1 end, tried_at = now();
  perform px_call_fn('sectors', jsonb_build_object('d', s)); return 'called';
end $f$;
revoke execute on function public.px_sectors_tick() from public, anon, authenticated;
do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname in ('px-sectors', 'px-sectors-prune');
  perform cron.schedule('px-sectors', '*/10 * * * *', 'select public.px_sectors_tick()');
  perform cron.schedule('px-sectors-prune', '45 3 * * *', $c$delete from public.sector_etfs where d < current_date - 40$c$);
end $$;
