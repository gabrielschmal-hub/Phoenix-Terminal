-- Table permissions for the terminal's own tables.
-- New Supabase projects no longer open new tables to the API by default, so each grant is explicit.
-- Row-level rules (the policies in the earlier migrations) still decide which rows anyone sees.

-- the bridge and the daily comparison use the service key
grant select, insert, update, delete on table
  public.terminal_kv, public.ibkr_requests, public.order_controls, public.order_requests, public.order_log, public.parity_log
  to service_role;
grant usage, select on all sequences in schema public to service_role;

-- signed-in people: their own saved items (kv_own policy) and read-only views of orders and the comparison
grant select, insert, update, delete on table public.terminal_kv to authenticated;
grant select on table public.order_controls, public.order_requests, public.order_log, public.parity_log to authenticated;

-- nothing for anon; ibkr_requests is reached only through the ibkr_* functions
revoke all on table public.terminal_kv, public.ibkr_requests, public.order_controls, public.order_requests, public.order_log, public.parity_log from anon;
revoke all on table public.ibkr_requests from authenticated;
