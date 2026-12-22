-- Sending only what changed. The app says which document versions it holds; the answer has only the newer ones,
-- plus the caller's plans and the people in this plan, so one small request replaces three. Safe to run twice.
create or replace function public.pw_sync(p_plan uuid, p_have jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_plans jsonb; v_docs jsonb; v_people jsonb; v_n integer;
begin
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_plans from public.pw_my_plans() x;   -- also refuses anyone not let in
  if wealth._role(p_plan) is null then return jsonb_build_object('plans', v_plans, 'docs', null); end if;
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('doc_id', d.doc_id, 'body', d.body, 'rev', d.rev)) filter (where d.rev::text is distinct from (coalesce(p_have, '{}'::jsonb) ->> d.doc_id)), '[]'::jsonb)
    into v_n, v_docs from wealth.docs d where d.plan_id = p_plan;
  select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) into v_people from public.pw_members(p_plan) m;
  return jsonb_build_object('plans', v_plans, 'n', v_n, 'docs', v_docs, 'members', v_people);
end $$;
revoke all on function public.pw_sync(uuid, jsonb) from public, anon;
grant execute on function public.pw_sync(uuid, jsonb) to authenticated;
