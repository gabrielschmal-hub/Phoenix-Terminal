-- 2 Jan 2027 (Gabriel: "when i click bought it it shows in my portfolio page either Gabriel or Aldemar based on the profile" and "allow me to
-- eventually change the entry price and sl based on the real price. Just a simple entry: x then for exit: y").
-- The Orders card of Mission Control writes what somebody really paid into trade_book, the table behind the portfolio page and the briefs.
-- It records trades, it never sends one: nothing here talks to a broker. Who is signed in decides the account. A person can only add and change
-- their own rows, and only the rows made here (id sig_...), never the older trades in the book.

create or replace function public.px_my_account() returns text language sql stable security definer set search_path = public as $$
  select case a.profile when 'G' then 'gabriel' when 'A' then 'aldemar' end from allowed_users a where a.email = px_jwt_email() limit 1 $$;
revoke all on function public.px_my_account() from public, anon;
grant execute on function public.px_my_account() to authenticated;

-- a number somebody typed: null when it is missing, an error when it cannot be a price or a number of shares
create or replace function public.px_num(v text, what text, lo numeric, hi numeric) returns numeric language plpgsql immutable as $$
declare n numeric;
begin
  if v is null or btrim(v) = '' then return null; end if;
  if v !~ '^[0-9]{1,9}([.][0-9]{1,6})?$' then raise exception '% is not a number', what using errcode = '22023'; end if;
  n := v::numeric; if n <= lo or n > hi then raise exception '% can''t be %', what, v using errcode = '22023'; end if;
  return n;
end $$;
revoke all on function public.px_num(text, text, numeric, numeric) from public, anon;

/* p: {act: buy | edit | sell | reopen | undo, key: "mme:412" (the test and its trade), ...}
     buy     ticker, entry, stop, qty, and target, setup, note, sig (the stop of the test at that moment)
     edit    any of entry, stop, qty, sig
     sell    exit, reason (also changes an exit that was typed wrong)
     reopen  the sale did not happen;  undo: the buy did not happen
   answer: the row as it stands now */
create or replace function public.px_my_trade(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare acct text := px_my_account(); act text := p->>'act'; k text := p->>'key'; rid text; r trade_book; b jsonb; e numeric; s numeric; q numeric; x numeric; was numeric;
  d text := to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD');
begin
  perform px_require_allowed();
  if acct is null then raise exception 'this e-mail has no portfolio' using errcode = '42501'; end if;
  if coalesce(k, '') !~ '^(mme|s5|wsp):[0-9]{1,12}$' then raise exception 'unknown trade' using errcode = '22023'; end if;
  rid := 'sig_' || acct || '_' || replace(k, ':', '_');
  e := px_num(p->>'entry', 'The entry price', 0, 1000000); s := px_num(p->>'stop', 'The stop loss', 0, 1000000); q := px_num(p->>'qty', 'The number of shares', 0, 1000000); x := px_num(p->>'exit', 'The exit price', 0, 1000000);
  select * into r from trade_book where id = rid and account = acct for update;

  if act = 'buy' then
    if r.id is not null and not r.deleted then raise exception 'this trade is already in your portfolio' using errcode = '23505'; end if;
    if e is null or s is null or q is null then raise exception 'entry, stop loss and shares are needed' using errcode = '22023'; end if;
    if s >= e then raise exception 'the stop loss has to be under the entry price' using errcode = '22023'; end if;
    if upper(coalesce(p->>'ticker', '')) !~ '^[A-Z]{1,6}([.-][A-Z]{1,2})?$' then raise exception 'unknown ticker' using errcode = '22023'; end if;
    b := jsonb_build_object('id', rid, 'qty', q, 'name', '', 'entry', e, 'setup', case split_part(k, ':', 1) when 'mme' then 'MME' when 's5' then 'S5' else 'WSP' end, 'status', 'open',
      'target', px_num(p->>'target', 'The target', 0, 1000000), 'thesis', left(coalesce(p->>'note', ''), 300), 'ticker', upper(p->>'ticker'), 'account', acct, 'industry', '', 'exit_date', null, 'plan_date', d,
      'entry_date', d, 'exit_notes', '', 'exit_price', null, 'exit_reason', '', 'trade_score', null, 'invest_score', null, 'current_stop', s, 'initial_stop', s,
      'account_size', coalesce((select (t.body->>'account_size')::numeric from trade_book t where t.account = acct and t.body->>'account_size' ~ '^[0-9.]+$' order by t.ord limit 1), 2000),
      'stop_history', jsonb_build_array(jsonb_build_object('date', d, 'note', 'initial', 'stop', s)), 'signal', k, 'signal_stop', coalesce(px_num(p->>'sig', 'The stop of the test', 0, 1000000), s));
    insert into trade_book (id, account, status, ticker, ord, body, updated_by, deleted)
      values (rid, acct, 'open', b->>'ticker', (select coalesce(max(ord), 0) + 1 from trade_book), b, acct, false)
      on conflict (id) do update set status = 'open', ticker = excluded.ticker, body = excluded.body, updated_at = now(), updated_by = excluded.updated_by, deleted = false;
  else
    if r.id is null or r.deleted then raise exception 'this trade is not in your portfolio' using errcode = 'P0002'; end if;
    b := r.body;
    if act = 'edit' then
      if r.status <> 'open' then raise exception 'this trade is already sold' using errcode = '22023'; end if;
      was := (b->>'current_stop')::numeric;
      if e is not null then b := b || jsonb_build_object('entry', e); end if;
      if q is not null then b := b || jsonb_build_object('qty', q); end if;
      if p ? 'sig' then b := b || jsonb_build_object('signal_stop', px_num(p->>'sig', 'The stop of the test', 0, 1000000)); end if;
      if s is not null and s is distinct from was then
        -- a stop corrected on the first day, or a wrong first stop, is the initial one; later it is a move, and the risk at the start stays what it was
        if (p->>'fix') = 'true' then b := b || jsonb_build_object('current_stop', s, 'initial_stop', s, 'stop_history', jsonb_build_array(jsonb_build_object('date', b->>'entry_date', 'note', 'initial', 'stop', s)));
        else b := b || jsonb_build_object('current_stop', s, 'stop_history', coalesce(b->'stop_history', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('date', d, 'note', 'moved', 'stop', s))); end if;
      end if;
    elsif act = 'sell' then
      if x is null then raise exception 'the exit price is needed' using errcode = '22023'; end if;
      b := b || jsonb_build_object('status', 'closed', 'exit_price', x, 'exit_reason', left(coalesce(p->>'reason', ''), 200), 'exit_date', case when r.status = 'closed' then coalesce(b->>'exit_date', d) else d end);
    elsif act = 'reopen' then b := b || jsonb_build_object('status', 'open', 'exit_price', null, 'exit_date', null, 'exit_reason', '');
    elsif act = 'undo' then null;
    else raise exception 'unknown action' using errcode = '22023'; end if;
    update trade_book set status = b->>'status', body = b, updated_at = now(), updated_by = acct, deleted = (act = 'undo') where id = rid and account = acct;
  end if;
  select * into r from trade_book where id = rid;
  return jsonb_build_object('id', r.id, 'account', r.account, 'status', r.status, 'ticker', r.ticker, 'body', r.body, 'deleted', r.deleted, 'updated_at', r.updated_at);
end $$;
revoke all on function public.px_my_trade(jsonb) from public, anon;
grant execute on function public.px_my_trade(jsonb) to authenticated;
