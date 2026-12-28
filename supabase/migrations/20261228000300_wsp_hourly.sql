-- 28 Dec 2026 · WSP v1.3: new entries are checked every hour of the US session (a step of mme-test.yaml -> trading/wsp_ft.py check).
-- "arm" keeps two books apart: hourly = v1.3, the test itself; close = v1.2, which buys at the closing price, as the comparison.
-- Safe to re-run.
alter table public.wsp_trades add column if not exists arm text not null default 'close';
alter table public.wsp_trades drop constraint if exists wsp_trades_ticker_d_open_dry_key;
create unique index if not exists wsp_trades_one on public.wsp_trades (arm, ticker, d_open, dry);

-- signed-in people may read today's checks; the rest of wsp_state (share counts, tomorrow's list, raw bars) stays with the jobs
grant select on public.wsp_state to authenticated;
drop policy if exists wsp_state_today on public.wsp_state; create policy wsp_state_today on public.wsp_state for select to authenticated using (k = 'today' and public.px_is_allowed());

-- the hourly check asks for today's 5-minute bars: the request is stored, then the wsp_bars function reads them from Yahoo
create or replace function public.px_wsp_pull(p_id text, p_tickers text[]) returns void language plpgsql security definer set search_path = public as $f$
begin
  insert into wsp_state (k, v, updated_at) values ('pull', jsonb_build_object('id', p_id, 'tickers', to_jsonb(p_tickers[1:80])), now())
    on conflict (k) do update set v = excluded.v, updated_at = now();
  perform px_call_fn('wsp_bars', '{}'::jsonb);
end $f$;
revoke execute on function public.px_wsp_pull(text, text[]) from public, anon, authenticated;
grant execute on function public.px_wsp_pull(text, text[]) to service_role;
