-- Phoenix Wealth v2.3 · database script 003 · letter notifications (applied 20 Dec 2026)
-- Keys live in Supabase Vault; their values are never written in this repository.
--   pw_vapid_public / pw_vapid_private : the notification key pair (public half is in web/index.html)
--   pw_cron_key                        : shared secret between pg_cron and the sender function
create extension if not exists pg_net;
-- vault.create_secret('<public>', 'pw_vapid_public'); vault.create_secret('<private>', 'pw_vapid_private');
-- vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'pw_cron_key');

create or replace function public.pw_push_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'vapid_public',  (select decrypted_secret from vault.decrypted_secrets where name = 'pw_vapid_public'),
    'vapid_private', (select decrypted_secret from vault.decrypted_secrets where name = 'pw_vapid_private'),
    'cron_key',      (select decrypted_secret from vault.decrypted_secrets where name = 'pw_cron_key'));
$$;
revoke all on function public.pw_push_config() from public, anon, authenticated;
grant execute on function public.pw_push_config() to service_role;

-- Times are UTC: 06:30 is 07:30 in Milan in winter, 08:30 in summer.
select cron.schedule('wealth-letter-weekly',    '30 6 * * 1',          $c$select net.http_post(url := 'https://jbhhgxgkypjotyaqehzu.supabase.co/functions/v1/wealth-letters-push', body := '{"kind":"weekly"}'::jsonb,    headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select decrypted_secret from vault.decrypted_secrets where name='pw_cron_key')))$c$);
select cron.schedule('wealth-letter-monthly',   '35 6 1 * *',          $c$select net.http_post(url := 'https://jbhhgxgkypjotyaqehzu.supabase.co/functions/v1/wealth-letters-push', body := '{"kind":"monthly"}'::jsonb,   headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select decrypted_secret from vault.decrypted_secrets where name='pw_cron_key')))$c$);
select cron.schedule('wealth-letter-quarterly', '40 6 1 1,4,7,10 *',   $c$select net.http_post(url := 'https://jbhhgxgkypjotyaqehzu.supabase.co/functions/v1/wealth-letters-push', body := '{"kind":"quarterly"}'::jsonb, headers := jsonb_build_object('Content-Type','application/json','x-cron-key',(select decrypted_secret from vault.decrypted_secrets where name='pw_cron_key')))$c$);
