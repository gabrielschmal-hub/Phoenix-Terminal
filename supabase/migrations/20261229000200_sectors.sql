-- 29 Dec 2026 · the eleven sectors with holdings, weights and returns, every day (supabase/functions/sectors). Safe to re-run.
create table if not exists public.sector_etfs (d date primary key, payload jsonb, ok boolean not null default false, tries int not null default 0, tried_at timestamptz, updated_at timestamptz);
alter table public.sector_etfs enable row level security; revoke all on public.sector_etfs from anon, authenticated;
grant select, insert, update, delete on public.sector_etfs to service_role;

-- after the close: until the session is stored with all eleven holdings files, at most eight times, 20 minutes apart. Then twice more the next morning: when Phoenix's
-- new industry file is in (before 10:00 in Milan, so the brief has it) and from 07:00 New York time, because State Street publishes a day's holdings overnight.
create or replace function public.px_sectors_tick() returns text language plpgsql security definer set search_path = public as $f$
declare s date := px_last_session(); et timestamp := now() at time zone 'America/New_York'; r sector_etfs; again boolean;
begin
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
