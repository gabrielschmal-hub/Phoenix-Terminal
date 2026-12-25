-- The language of each device, so letter notifications come in the language of the app. Older copies of the app don't send it and stay in English.
alter table wealth.push_subs add column if not exists lang text not null default 'en';
do $$ begin alter table wealth.push_subs add constraint push_subs_lang check (lang in ('en', 'it', 'pt')); exception when duplicate_object then null; end $$;

drop function if exists public.pw_push_prefs(text, boolean, boolean, boolean, boolean);
create or replace function public.pw_push_prefs(p_endpoint text, p_weekly boolean, p_monthly boolean, p_quarterly boolean, p_quiet boolean default false, p_lang text default null) returns void
language sql security definer set search_path = '' as $$
  update wealth.push_subs set weekly = p_weekly, monthly = p_monthly, quarterly = p_quarterly, quiet = p_quiet, lang = case when p_lang in ('en', 'it', 'pt') then p_lang else lang end where endpoint = p_endpoint and user_id = auth.uid() $$;
revoke all on function public.pw_push_prefs(text, boolean, boolean, boolean, boolean, text) from public, anon;
grant execute on function public.pw_push_prefs(text, boolean, boolean, boolean, boolean, text) to authenticated;

drop function if exists public.pw_push_targets(text);
create function public.pw_push_targets(p_kind text) returns table (endpoint text, p256dh text, auth text, user_id uuid, quiet boolean, lang text) language sql stable security definer set search_path = '' as $$
  select s.endpoint, s.p256dh, s.auth, s.user_id, s.quiet, s.lang from wealth.push_subs s join auth.users u on u.id = s.user_id
  where exists (select 1 from wealth_admin.invites i where i.email = lower(u.email))
    and ((p_kind = 'weekly' and s.weekly) or (p_kind = 'monthly' and s.monthly) or (p_kind = 'quarterly' and s.quarterly) or (p_kind in ('access', 'backup', 'message') and exists (select 1 from wealth_admin.admins a where a.user_id = s.user_id))) $$;
revoke all on function public.pw_push_targets(text) from public, anon, authenticated;
grant execute on function public.pw_push_targets(text) to service_role;
