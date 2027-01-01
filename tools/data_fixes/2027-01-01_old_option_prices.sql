-- 1 Jan 2027: option trades that were opened or settled on an option file that had stopped updating (24 Nov to 10 Dec 2026). Nothing is deleted:
-- the old status and result stay in result.before, and a full copy goes to mme_ft_state.
begin;
insert into mme_ft_state (k, v, updated_at) select 'old_price_before_2027_01_01', jsonb_agg(jsonb_build_object('id',id,'status',status,'result',result) order by id), now() from ic_forward where id in (6,26,31,34,35,45,46,55,61,62,63,68,70,72,82,86,90,94,104,105,106,107,108,109,111,112,114,118,119,122,125,130,133,137,140,144,148,153,154,158,162,165,167,170,178,181,182,183,184,185,194,200,205,206,207,211,213,217,218,226,227,228,230,233,239,242,243,259,260,261,264,266,267,268,269,270,271,274,276,277,278,279,291,292,294,296,298,299,303,309,311,313,314,316,318,323,324,338,354,359,364,370,373)
  on conflict (k) do nothing;
-- 75 trades whose entry or planned exit used an old price: out of every score
update ic_forward set result = jsonb_build_object('void', jsonb_build_object('reason','old option price','on','2027-01-01','entry',id in (354,359,364,370,373)), 'before', result || jsonb_build_object('status',status)), status = 'void'
  where id in (45,55,61,62,63,82,86,104,105,106,107,109,111,112,114,118,119,122,133,137,153,158,162,165,167,170,178,181,182,183,184,185,194,200,205,206,211,217,218,226,227,228,230,239,242,243,259,261,264,268,269,270,271,274,276,277,278,279,291,292,303,309,311,313,314,316,318,323,324,338,354,359,364,370,373) and status in ('open','closed');
-- 28 trades that stay, but lose the results of other exit days that fell on an old price
with f(id, bad) as (values (6,array['18']::text[]),(26,array['18']::text[]),(31,array['10','18']::text[]),(34,array['18']::text[]),(35,array['25']::text[]),(46,array['18']::text[]),(68,array['10','18']::text[]),(70,array['10','18']::text[]),(72,array['10']::text[]),(90,array['10','18']::text[]),(94,array['25']::text[]),(108,array['25']::text[]),(125,array['25']::text[]),(130,array['18']::text[]),(140,array['25']::text[]),(144,array['18']::text[]),(148,array['18']::text[]),(154,array['25']::text[]),(207,array['25']::text[]),(213,array['10','18']::text[]),(233,array['25']::text[]),(260,array['10']::text[]),(266,array['10','18']::text[]),(267,array['10']::text[]),(294,array['10']::text[]),(296,array['10']::text[]),(298,array['10','18']::text[]),(299,array['10','18']::text[]))
update ic_forward t set result = (select jsonb_object_agg(k, case when jsonb_typeof(x)='object' then x - f.bad else x end) from jsonb_each(t.result - f.bad) e(k,x))
    || jsonb_build_object('old_price', (select jsonb_object_agg(k,x) from jsonb_each(t.result) e(k,x) where k = any(f.bad)))
  from f where t.id = f.id and not t.result ? 'old_price';
commit;
