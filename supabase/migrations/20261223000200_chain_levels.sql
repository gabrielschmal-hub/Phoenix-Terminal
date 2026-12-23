-- Dealer levels worked out on request for stocks that are not on Phoenix's morning map (chain function, levels:true).
-- One result per stock per New York day, so everyone sees the same levels all day and the option source is asked once.
-- Only the chain function reads and writes it (service role); no policy means nobody else can.
create table if not exists public.chain_levels (
  ticker text not null, d date not null, spot numeric, asof text, source text, levels jsonb not null, at timestamptz not null default now(),
  primary key (ticker, d));
alter table public.chain_levels enable row level security;
revoke all on public.chain_levels from anon, authenticated;
