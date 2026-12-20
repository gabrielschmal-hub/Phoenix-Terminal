-- Phoenix Wealth v2 · database script 001 · re-runnable
-- New functions are prefixed pw_ so the v1 app's wealth_* functions keep working
-- untouched until v1 is retired. Keep-alive (wealth_ping) is v1's and is reused.
-- Everything lives in its own schema "wealth". The browser never touches tables:
-- it calls the functions at the bottom, and each one checks the invite list and
-- plan membership itself. Row-level security is on with no policies, so a direct
-- table read returns nothing even with a valid sign-in.

create schema if not exists wealth;

-- Who may sign in at all lives in the existing wealth_admin.invites table
-- (e-mail, added_at). The existing auth trigger already refuses sign-ups from
-- anyone not on it, so one list governs both sign-up and every function below.

-- A plan is one budget (YNAB calls it a plan too). One person can own several,
-- and a plan can be shared: e.g. a household plan with two logins.
create table if not exists wealth.plans (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 60),
  currency    text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  created_by  uuid not null,
  created_at  timestamptz not null default now()
);

create table if not exists wealth.plan_members (
  plan_id     uuid not null references wealth.plans(id) on delete cascade,
  user_id     uuid not null,
  role        text not null check (role in ('owner','editor','viewer')),
  added_at    timestamptz not null default now(),
  primary key (plan_id, user_id)
);

-- Invites by e-mail to a plan, claimed automatically at that person's first sign-in.
create table if not exists wealth.plan_invites (
  plan_id     uuid not null references wealth.plans(id) on delete cascade,
  email       text not null check (email = lower(email)),
  role        text not null check (role in ('editor','viewer')),
  invited_by  uuid not null,
  created_at  timestamptz not null default now(),
  primary key (plan_id, email)
);

-- The plan's data, as the proven v1 documents: meta, assign, moves, tx-YYYY-MM.
-- rev is the version number that stops one device overwriting another's edit.
create table if not exists wealth.docs (
  plan_id     uuid not null references wealth.plans(id) on delete cascade,
  doc_id      text not null check (doc_id ~ '^(meta|assign|moves|tx-[0-9]{4}-[0-9]{2})$'),
  body        jsonb not null,
  rev         integer not null default 1,
  updated_at  timestamptz not null default now(),
  updated_by  uuid,
  primary key (plan_id, doc_id)
);

-- Every save and sharing change, for "who changed what, when".
create table if not exists wealth.audit (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid,
  plan_id     uuid,
  action      text not null,
  detail      text
);

alter table wealth.plans          enable row level security;
alter table wealth.plan_members   enable row level security;
alter table wealth.plan_invites   enable row level security;
alter table wealth.docs           enable row level security;
alter table wealth.audit          enable row level security;
revoke all on all tables in schema wealth from anon, authenticated;

-- ---------- helpers ----------
create or replace function wealth._email() returns text
language sql stable set search_path = '' as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create or replace function wealth._allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and exists (select 1 from wealth_admin.invites a where a.email = wealth._email())
$$;

create or replace function wealth._role(p_plan uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from wealth.plan_members m
  where m.plan_id = p_plan and m.user_id = auth.uid() and wealth._allowed()
$$;

-- ---------- public functions (the only way in) ----------

create or replace function public.pw_am_i_allowed() returns boolean
language sql stable security definer set search_path = '' as $$ select wealth._allowed() $$;

-- My plans, after claiming any invites waiting for my e-mail.
create or replace function public.pw_my_plans()
returns table (plan_id uuid, name text, currency text, role text, members integer)
language plpgsql security definer set search_path = '' as $$
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  insert into wealth.plan_members (plan_id, user_id, role)
    select i.plan_id, auth.uid(), i.role from wealth.plan_invites i where i.email = wealth._email()
    on conflict do nothing;
  delete from wealth.plan_invites i where i.email = wealth._email();
  return query
    select p.id, p.name, p.currency, m.role,
           (select count(*)::int from wealth.plan_members x where x.plan_id = p.id)
    from wealth.plans p join wealth.plan_members m on m.plan_id = p.id and m.user_id = auth.uid()
    order by p.created_at;
end $$;

create or replace function public.pw_create_plan(p_name text, p_currency text default 'EUR')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not wealth._allowed() then raise exception 'not on the Phoenix Wealth invite list' using errcode = '42501'; end if;
  insert into wealth.plans (name, currency, created_by) values (trim(p_name), upper(p_currency), auth.uid()) returning id into v;
  insert into wealth.plan_members (plan_id, user_id, role) values (v, auth.uid(), 'owner');
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), v, 'create_plan', p_name);
  return v;
end $$;

-- All documents of one plan.
create or replace function public.pw_load(p_plan uuid)
returns table (doc_id text, body jsonb, rev integer, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if wealth._role(p_plan) is null then raise exception 'no access to this plan' using errcode = '42501'; end if;
  return query select d.doc_id, d.body, d.rev, d.updated_at from wealth.docs d where d.plan_id = p_plan;
end $$;

-- Save one document only if nobody changed it since this device read rev p_rev.
-- Returns {ok:true, rev} or {ok:false, rev, body} so the app can merge and retry.
create or replace function public.pw_save(p_plan uuid, p_doc text, p_body jsonb, p_rev integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r text; cur wealth.docs%rowtype;
begin
  r := wealth._role(p_plan);
  if r is null or r = 'viewer' then raise exception 'no write access to this plan' using errcode = '42501'; end if;
  if octet_length(p_body::text) > 2000000 then raise exception 'document too large'; end if;
  select * into cur from wealth.docs where plan_id = p_plan and doc_id = p_doc for update;
  if not found then
    if coalesce(p_rev, 0) <> 0 then
      return jsonb_build_object('ok', false, 'rev', 0, 'body', null);
    end if;
    insert into wealth.docs (plan_id, doc_id, body, rev, updated_by) values (p_plan, p_doc, p_body, 1, auth.uid());
    insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), p_plan, 'save', p_doc || ' r1');
    return jsonb_build_object('ok', true, 'rev', 1);
  end if;
  if cur.rev <> p_rev then
    return jsonb_build_object('ok', false, 'rev', cur.rev, 'body', cur.body);
  end if;
  update wealth.docs set body = p_body, rev = cur.rev + 1, updated_at = now(), updated_by = auth.uid()
    where plan_id = p_plan and doc_id = p_doc;
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), p_plan, 'save', p_doc || ' r' || (cur.rev + 1));
  return jsonb_build_object('ok', true, 'rev', cur.rev + 1);
end $$;

-- Owner shares a plan by e-mail. The person must also be on the invite list.
create or replace function public.pw_share(p_plan uuid, p_email text, p_role text default 'editor')
returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- coalesce: a non-member's null role must refuse, not slip through
  if coalesce(wealth._role(p_plan), '') <> 'owner' then raise exception 'only the plan owner can share it' using errcode = '42501'; end if;
  if p_role not in ('editor','viewer') then raise exception 'role must be editor or viewer'; end if;
  insert into wealth.plan_invites (plan_id, email, role, invited_by)
    values (p_plan, lower(trim(p_email)), p_role, auth.uid())
    on conflict (plan_id, email) do update set role = excluded.role;
  insert into wealth.audit (user_id, plan_id, action, detail) values (auth.uid(), p_plan, 'share', lower(trim(p_email)) || ' as ' || p_role);
end $$;

revoke all on function public.pw_my_plans(), public.pw_create_plan(text,text),
  public.pw_load(uuid), public.pw_save(uuid,text,jsonb,integer),
  public.pw_share(uuid,text,text) from public, anon;
grant execute on function public.pw_my_plans(), public.pw_create_plan(text,text),
  public.pw_load(uuid), public.pw_save(uuid,text,jsonb,integer),
  public.pw_share(uuid,text,text), public.pw_am_i_allowed() to authenticated;

-- ---------- backups: hourly snapshot of every changed document, kept 30 days ----------
create table if not exists wealth_backup.docs (
  taken_at  timestamptz not null default now(),
  plan_id   uuid not null,
  doc_id    text not null,
  rev       integer not null,
  body      jsonb not null,
  primary key (plan_id, doc_id, rev)
);
alter table wealth_backup.docs enable row level security;
revoke all on wealth_backup.docs from anon, authenticated;

create or replace function wealth_backup.take_v2() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into wealth_backup.docs (plan_id, doc_id, rev, body)
    select d.plan_id, d.doc_id, d.rev, d.body from wealth.docs d
    on conflict (plan_id, doc_id, rev) do nothing;
  get diagnostics n = row_count;
  delete from wealth_backup.docs s
    where s.taken_at < now() - interval '30 days'
      and exists (select 1 from wealth_backup.docs t where t.plan_id = s.plan_id and t.doc_id = s.doc_id and t.rev > s.rev);
  return n;
end $$;
revoke all on function wealth_backup.take_v2() from public, anon, authenticated;

select cron.schedule('wealth-backup-v2', '5 * * * *', 'select wealth_backup.take_v2()');
