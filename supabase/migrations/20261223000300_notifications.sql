-- 23 Dec 2026 · Notifications people can choose, price alerts that work with Terminal closed, and stopped trades that say so.
-- Safe to run twice. Read-only towards the market: nothing here places or changes an order.

-- 1. every message gets a topic; each person picks the topics they want ------------------------------------------------
alter table public.push_outbox add column if not exists topic text;

create or replace function public.px_push_topic(p_source text, p_title text) returns text
language sql immutable as $$
  select case
    when p_source in ('test','selftest') then 'always'
    when p_source = 'price_alert' then 'prices'
    when p_source = 'data_health' then 'data'
    when p_source = 'mme_hourly' and p_title ~* '· close' then 'summary'
    when p_source = 'mme_hourly' then 'hourly'
    when p_title ~* 'no trade|no new order|nothing' or p_title = 'MME test' then 'summary'
    else 'trades' end;
$$;

create or replace function public.px_push_set_topic() returns trigger language plpgsql set search_path = public as $$
begin new.topic := coalesce(new.topic, px_push_topic(new.source, new.title)); return new; end $$;
drop trigger if exists push_outbox_topic on public.push_outbox;
create trigger push_outbox_topic before insert on public.push_outbox for each row execute function public.px_push_set_topic();

create table if not exists public.push_prefs (
  email text primary key, prefs jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now());
alter table public.push_prefs enable row level security;
revoke all on public.push_prefs from anon, authenticated;

-- defaults live here only: orders, fills and stops, own price alerts and data problems on; hourly lines and daily summaries off
create or replace function public.px_push_defaults() returns jsonb language sql immutable as $$
  select '{"trades":true,"prices":true,"data":true,"summary":false,"hourly":false}'::jsonb $$;

create or replace function public.px_push_prefs(p jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me text := px_jwt_email(); clean jsonb;
begin
  perform px_require_allowed();
  if p is not null then
    select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into clean from jsonb_each(p)
      where key in (select jsonb_object_keys(px_push_defaults())) and jsonb_typeof(value) = 'boolean';
    insert into push_prefs(email, prefs) values (me, clean)
      on conflict (email) do update set prefs = push_prefs.prefs || excluded.prefs, updated_at = now();
  end if;
  return px_push_defaults() || coalesce((select prefs from push_prefs where email = me), '{}'::jsonb);
end $$;
revoke all on function public.px_push_prefs(jsonb) from public, anon;
grant execute on function public.px_push_prefs(jsonb) to authenticated;

-- 2. price alerts, checked every minute here instead of only in an open page ---------------------------------------------
create table if not exists public.price_alert_hits (
  email text not null, id text not null, sym text not null, dir text not null, level numeric not null,
  px numeric not null, quote_ts timestamptz, at timestamptz not null default now(), primary key (email, id));
alter table public.price_alert_hits enable row level security;
revoke all on public.price_alert_hits from anon, authenticated;

-- The alerts are the ones people save with their lists (terminal_kv, .../watchlists, "alerts"). A price counts only if it
-- was traded after the alert was made and within the last four hours, so an old quote can never set one off.
create or replace function public.px_price_alerts() returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; f text := 'FM999,999,990.00';
begin
  for r in
    with a as (
      select k.email, x->>'id' id, upper(x->>'sym') sym, x->>'dir' dir, (x->>'px')::numeric level, (x->>'made')::timestamptz made,
             row_number() over (partition by k.email order by x->>'made' desc) rn
      from terminal_kv k join allowed_users u on u.email = k.email,
           jsonb_array_elements(case when jsonb_typeof(k.data->'alerts') = 'array' then k.data->'alerts' else '[]'::jsonb end) x
      where k.path ~ '^data/users/[^/]+/watchlists$' and x->>'on' = 'true' and x->>'dir' in ('above','below')
        and x->>'id' ~ '^[a-z0-9]{4,40}$' and x->>'sym' ~ '^[A-Za-z.]{1,8}$' and x->>'px' ~ '^[0-9]{1,8}(\.[0-9]{1,6})?$'
        and x->>'made' ~ '^20[0-9]{2}-[01][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9](\.[0-9]+)?Z$')
    select a.*, p.last, p.quote_ts from a
    cross join lateral (select z.last, z.ts quote_ts from px_latest(array[a.sym]) z) p
    where a.rn <= 50 and p.quote_ts > a.made and p.quote_ts > now() - interval '4 hours'
      and ((a.dir = 'above' and p.last >= a.level) or (a.dir = 'below' and p.last <= a.level))
      and not exists (select 1 from price_alert_hits h where h.email = a.email and h.id = a.id)
  loop
    insert into price_alert_hits(email, id, sym, dir, level, px, quote_ts)
      values (r.email, r.id, r.sym, r.dir, r.level, r.last, r.quote_ts) on conflict do nothing;
    if found then
      n := n + 1;
      insert into push_outbox(title, body, url, tag, source, target_email)
      values (format('%s is %s %s', r.sym, r.dir, to_char(r.level, f)),
              format('Now %s. Your price alert was reached at %s in New York.', to_char(r.last, f), to_char(r.quote_ts at time zone 'America/New_York', 'HH24:MI')),
              '/#stock-' || lower(r.sym), 'pxa-' || r.id, 'price_alert', r.email);
    end if;
  end loop;
  delete from price_alert_hits where at < now() - interval '90 days';
  return n;
end $$;
revoke all on function public.px_price_alerts() from public, anon, authenticated;

create or replace function public.px_alert_hits() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform px_require_allowed();
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'sym', sym, 'dir', dir, 'level', level, 'px', px, 'at', at) order by at desc)
                   from price_alert_hits where email = px_jwt_email()), '[]'::jsonb);
end $$;
revoke all on function public.px_alert_hits() from public, anon;
grant execute on function public.px_alert_hits() to authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'px-price-alerts';
select cron.schedule('px-price-alerts', '* 7-23 * * 1-5', 'select public.px_price_alerts()');

-- 3. a trade whose stop was touched today is called stopped, not open -----------------------------------------------------
-- the newest price of each name from either lane (every minute for the ~1,150 biggest, every 5 for Phoenix's own list)
create or replace function public.px_latest(p text[]) returns table (ticker text, last numeric, ts timestamptz)
language sql stable security definer set search_path = public as $$
  select distinct on (t) t, z.last, z.ts from (
    select l.ticker t, l.last, coalesce(l.quote_ts, l.updated_at) ts from prices_live l where l.ticker = any(p) union all
    select a, u.last, u.quote_ts from unnest(p) a join prices_universe u on u.ticker = regexp_replace(a, '^([A-Z]+)\.([ABC])$', '\1-\2')) z
  where z.last > 0 and z.ts is not null order by t, z.ts desc $$;
revoke all on function public.px_latest(text[]) from public, anon, authenticated;

create or replace function public.px_mme_live_watch(p_test boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare
  et timestamp := now() at time zone 'America/New_York';
  d_et date := (now() at time zone 'America/New_York')::date;
  lines text[] := '{}'; fills text[] := '{}'; stops text[] := '{}'; r record; ttl text;
begin
  -- p_test: skips the market-hours gate and sends to no device (a dry check of the logic)
  if not p_test and (extract(isodow from et) > 5 or et::time < time '09:30' or et::time > time '16:05') then return 0; end if;
  for r in
    with px as (select ticker, last from px_latest(array(select distinct x.ticker from mme_ft_trades x where x.status in ('open','pending'))) where ts > now() - interval '15 minutes'),
    c as (
      select t.ticker, (t.entry->>'limit')::numeric lim, min(t.stop) stop, string_agg(distinct t.arm, ' ' order by t.arm) arms, p.last
      from mme_ft_trades t join px p on p.ticker = t.ticker
      where t.status = 'pending' and not t.dry and t.d_open = d_et and t.entry ? 'limit' and p.last <= (t.entry->>'limit')::numeric
      group by t.ticker, (t.entry->>'limit')::numeric, p.last)
    select * from c
  loop
    insert into mme_live_alerts(d, ticker, kind, px) values (d_et, r.ticker, 'fill', r.last) on conflict do nothing;
    if found then
      fills := fills || r.ticker;
      lines := lines || format('%s · %s reached the %s limit: likely filled · stop %s · arms %s',
                               r.ticker, round(r.last, 2), round(r.lim, 2), round(r.stop, 2), r.arms);
    end if;
  end loop;
  for r in
    with px as (select ticker, last from px_latest(array(select distinct x.ticker from mme_ft_trades x where x.status in ('open','pending'))) where ts > now() - interval '15 minutes')
    select t.ticker, max(t.stop) stop, string_agg(distinct t.arm, ' ' order by t.arm) arms, p.last,
           avg((p.last - t.fill) / nullif(t.fill - coalesce((t.entry->>'stop0')::numeric, t.stop), 0)) rr
    from mme_ft_trades t join px p on p.ticker = t.ticker
    where t.status = 'open' and not t.dry and t.arm <> 'X' and p.last <= t.stop
    group by t.ticker, p.last
  loop
    insert into mme_live_alerts(d, ticker, kind, px) values (d_et, r.ticker, 'stop', r.last) on conflict do nothing;
    if found then
      stops := stops || r.ticker;
      lines := lines || format('%s stopped · %s went through the %s stop%s · arms %s', r.ticker, round(r.last, 2), round(r.stop, 2),
                               case when r.rr is not null then ' · about ' || case when r.rr >= 0 then '+' else '−' end || round(abs(r.rr), 2) || 'R' else '' end, r.arms);
    end if;
  end loop;
  if array_length(lines, 1) is null then return 0; end if;
  ttl := 'MME test · ' || concat_ws(', ',
           case when array_length(stops, 1) > 0 then array_to_string(stops, ', ') || ' stopped' end,
           case when array_length(fills, 1) > 0 then array_to_string(fills, ', ') || ' filled' end);
  insert into push_outbox(title, body, url, tag, source, target_endpoint)
  values (ttl, array_to_string(lines, E'\n') || E'\nExact result at the 06:00 review.', '/?pane=mmetest#mission',
          'mme-live-' || to_char(now(), 'HH24MI'), case when p_test then 'selftest' else 'mme_live' end,
          case when p_test then 'https://nowhere.invalid/test' end);
  return array_length(lines, 1);
end $$;

create or replace function public.px_mme_hourly(p_test boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare
  et timestamp := now() at time zone 'America/New_York';
  d_et date := (now() at time zone 'America/New_York')::date;
  closed date[] := array['2026-11-26','2026-12-25','2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31',
                         '2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24']::date[];
  is_close boolean := et::time between time '16:00' and time '16:15';
  lines text[] := '{}'; r record; tot numeric := 0; n_open int := 0; n_pend int := 0; n_stop int := 0; ttl text;
begin
  if not p_test and (extract(isodow from et) > 5 or d_et = any(closed)
                     or not (et::time between time '10:30' and time '15:45' or is_close)) then return 0; end if;
  for r in
    with px as (select ticker, last from px_latest(array(select distinct x.ticker from mme_ft_trades x where x.status in ('open','pending')))),
    o as (
      select t.ticker, p.last,
             avg(t.fill) fill, min(coalesce((t.entry->>'stop0')::numeric, t.stop)) stop0, max(t.stop) stop,
             sum(case when t.acct = 2000 then t.qty * (p.last - t.fill) else 0 end) usd2k,
             string_agg(distinct t.arm, ' ' order by t.arm) arms
      from mme_ft_trades t join px p on p.ticker = t.ticker
      where t.status = 'open' and not t.dry
        and not (t.arm <> 'X' and exists (select 1 from mme_live_alerts a where a.ticker = t.ticker and a.d = d_et and a.kind = 'stop' and a.px <= t.stop))
      group by t.ticker, p.last)
    select *, (last - fill) / nullif(fill - stop0, 0) rr, (last / stop - 1) * 100 to_stop from o order by usd2k desc
  loop
    n_open := n_open + 1; tot := tot + coalesce(r.usd2k, 0);
    lines := lines || format('%s %s · %s%sR · %s$%s on $2k · stop %s (%s%% away) · arms %s',
      r.ticker, round(r.last, 2), case when r.rr >= 0 then '+' else '' end, round(r.rr, 2),
      case when r.usd2k >= 0 then '+' else '−' end, round(abs(r.usd2k), 2), round(r.stop, 2), round(r.to_stop, 1), r.arms);
  end loop;
  for r in
    select t.ticker, p.last, (t.entry->>'limit')::numeric lim, string_agg(distinct t.arm, ' ' order by t.arm) arms
    from mme_ft_trades t join px_latest(array(select distinct x.ticker from mme_ft_trades x where x.status = 'pending')) p on p.ticker = t.ticker
    where t.status = 'pending' and not t.dry and t.d_open = d_et
    group by t.ticker, p.last, (t.entry->>'limit')::numeric
  loop
    n_pend := n_pend + 1;
    lines := lines || format('%s limit %s · now %s (%s%% above) · arms %s', r.ticker, round(r.lim, 2), round(r.last, 2),
      round((r.last / r.lim - 1) * 100, 2), r.arms);
  end loop;
  -- stopped today: a line of its own, out of the open count and out of the open result. With nothing else going on it is
  -- repeated only in the message at the close (the stop itself was already sent when it happened).
  for r in
    select t.ticker, max(t.stop) stop, min(a.at) at, string_agg(distinct t.arm, ' ' order by t.arm) arms,
           avg((least(t.stop, a.px) - t.fill) / nullif(t.fill - coalesce((t.entry->>'stop0')::numeric, t.stop), 0)) rr,
           sum(case when t.acct = 2000 then t.qty * (least(t.stop, a.px) - t.fill) else 0 end) usd2k
    from mme_ft_trades t join mme_live_alerts a on a.ticker = t.ticker and a.d = d_et and a.kind = 'stop' and a.px <= t.stop
    where t.status = 'open' and not t.dry and t.arm <> 'X' group by t.ticker order by min(a.at)
  loop
    n_stop := n_stop + 1;
    lines := lines || format('%s stopped at %s ET · stop %s · about %s%sR, %s$%s on $2k · arms %s', r.ticker,
      to_char(r.at at time zone 'America/New_York', 'HH24:MI'), round(r.stop, 2), case when r.rr >= 0 then '+' else '−' end, round(abs(r.rr), 2),
      case when r.usd2k >= 0 then '+' else '−' end, round(abs(r.usd2k), 2), r.arms);
  end loop;
  if array_length(lines, 1) is null or (n_open = 0 and n_pend = 0 and not is_close and not p_test) then return 0; end if;
  ttl := 'MME test · ' || case when is_close then 'close' else to_char(et, 'HH24:MI') || ' ET' end
         || case when n_open > 0 then ' · ' || n_open || ' open, ' || case when tot >= 0 then '+' else '−' end || '$' || round(abs(tot), 2) || ' on $2k' else '' end
         || case when n_stop > 0 then ' · ' || n_stop || ' stopped' else '' end
         || case when n_pend > 0 then ' · ' || n_pend || ' working order' || case when n_pend > 1 then 's' else '' end else '' end;
  insert into push_outbox(title, body, url, tag, source, target_endpoint)
  values (ttl, array_to_string(lines, E'\n'), '/?pane=mmetest#mission', 'mme-hourly-' || to_char(et, 'HH24MI'), case when p_test then 'selftest' else 'mme_hourly' end,
          case when p_test then 'https://nowhere.invalid/test' end);
  return array_length(lines, 1);
end $$;

-- the stop watch now looks every minute (was every five)
select cron.unschedule(jobid) from cron.job where jobname = 'phoenix-mme-live';
select cron.schedule('phoenix-mme-live', '* 13-21 * * 1-5', 'select public.px_mme_live_watch()');

-- turning notifications off deletes the device's address (it was only marked inactive), as the privacy notice says
create or replace function public.px_push_unsubscribe(p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform px_require_allowed();
  delete from push_subs where endpoint = p_endpoint and (email = px_jwt_email() or email is null);
end $$;
delete from public.push_subs where not active;
