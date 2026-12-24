-- Phoenix · database script 011 · re-runnable
-- The app is called Phoenix, not Phoenix Wealth (Gabriel, 24 Dec 2026). The sentences people read sit inside the functions, so each function
-- that still says the old name is written again with the new one. Nothing else about it changes: same arguments, same rights, same owner.
-- The names of schemas, tables and functions stay as they are.
do $$
declare f record;
begin
  for f in select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'wealth', 'wealth_admin', 'wealth_backup') and p.prokind = 'f' and p.prosrc like '%Phoenix Wealth%' and (n.nspname <> 'public' or p.proname like 'pw\_%') loop
    execute replace(f.def, 'Phoenix Wealth', 'Phoenix');
  end loop;
end $$;
