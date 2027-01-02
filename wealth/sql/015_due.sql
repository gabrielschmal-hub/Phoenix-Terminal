-- On the morning a scheduled payment is due, the people in that budget hear about it. Gabriel, 2 January 2027: his rent had been added without a word.
-- Their own switch per device. On for everyone who turned notifications on, because a payment that adds itself should say so.
alter table wealth.push_subs add column if not exists due boolean not null default true;
create or replace function public.pw_push_due_set(p_endpoint text, p_on boolean) returns void language sql security definer set search_path = '' as $$
  update wealth.push_subs set due = coalesce(p_on, true) where endpoint = p_endpoint and user_id = auth.uid() $$;
revoke all on function public.pw_push_due_set(text, boolean) from public, anon; grant execute on function public.pw_push_due_set(text, boolean) to authenticated;

-- For the function that sends it only: each device with the scheduled payments of its owner's budgets, and nothing else from those budgets.
-- Which of them fall on today is worked out by the sender (due.ts).
create or replace function public.pw_push_due() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'user_id', s.user_id, 'quiet', s.quiet, 'lang', s.lang, 'ref', d.plan_id, 'currency', coalesce(d.body -> 'settings' ->> 'currency', 'EUR'),
      'list', (select jsonb_agg(jsonb_build_object('name', left(x ->> 'name', 60), 'amount', x -> 'amount', 'freq', x ->> 'freq', 'start', x ->> 'start', 'end', x ->> 'end', 'auto', coalesce(x ->> 'auto', '') = 'true', 'ask', coalesce(x ->> 'ask', '') = 'true')) from jsonb_array_elements(d.body -> 'scheduled') x))), '[]'::jsonb)
  from wealth.push_subs s join auth.users u on u.id = s.user_id join wealth.plan_members m on m.user_id = s.user_id join wealth.docs d on d.plan_id = m.plan_id and d.doc_id = 'meta'
  where s.due and case when jsonb_typeof(d.body -> 'scheduled') = 'array' then jsonb_array_length(d.body -> 'scheduled') > 0 else false end and exists (select 1 from wealth_admin.invites i where i.email = lower(u.email)) $$;
revoke all on function public.pw_push_due() from public, anon, authenticated; grant execute on function public.pw_push_due() to service_role;

-- 06:20 UTC: 07:20 in Milan in winter, 08:20 in summer. Before the letters.
select cron.schedule('wealth-due', '20 6 * * *', $c$select net.http_post(url := 'https://jbhhgxgkypjotyaqehzu.supabase.co/functions/v1/wealth-letters-push', body := '{"kind":"due"}'::jsonb, headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select decrypted_secret from vault.decrypted_secrets where name='pw_cron_key')))$c$);
