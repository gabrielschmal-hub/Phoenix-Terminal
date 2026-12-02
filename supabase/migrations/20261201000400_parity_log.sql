-- Phoenix Terminal: results of the daily parity check against Phoenix (tools/parity_check.py). Read by signed-in people.
create table if not exists public.parity_log (
  id      bigserial primary key,
  d       date not null,
  "check" text not null,
  ok      boolean not null,
  detail  jsonb,
  at      timestamptz not null default now()
);
create index if not exists parity_log_d on public.parity_log (d desc, at desc);
alter table public.parity_log enable row level security;
drop policy if exists parity_read on public.parity_log;
create policy parity_read on public.parity_log for select to authenticated using (public.px_is_allowed());
