/* Phoenix Terminal — px-core.js
   ONE BRAIN: every number the terminal shows comes through this file.
   - One store: PXCore.get(view, ticker) fetches, validates, caches and records health.
   - Two interchangeable adapters with identical outputs:
       "mcp"     — inside claude.ai: fixed read-only SQL through the Supabase connector.
       "phoenix" — inside the Phoenix app / repo: Phoenix's own getJSON(name) and supaRows(path).
     The UI never knows which adapter served it, so moving into the Phoenix repo is an adapter switch.
   - Contracts: each view declares required fields and how old its data may be. Every fetch is checked.
   - Cross-checks: the UI registers checks that compare sources (IBKR vs Phoenix, map vs test, etc.).
   Read-only by construction: there is no write path in this file. */
(function(){
"use strict";
const MME26 = ["AAPL","ALAB","AMD","AMZN","ARM","AVGO","CRWD","DELL","GOOG","HOOD","IBIT","IBM","INTC","LRCX","META","MRVL","MSFT","MU","NVDA","ORCL","PLTR","QCOM","SNDK","SNOW","SOFI","TSLA"];
const IDX3 = ["SPX","SPY","QQQ"];   /* index rows in the MME map: dealer levels from all expiries */
const okTk = tk => /^[A-Z]{1,6}(\.[A-Z]{1,2})?$/.test(tk||"");
const snap = n => `(select payload from snapshots where name='${n}' order by created_at desc limit 1)`;
const snapAt = n => `(select created_at from snapshots where name='${n}' order by created_at desc limit 1)`;
const arr = a => "array[" + a.map(x=>`'${x}'`).join(",") + "]";

/* screener row fields: [short key, json path on a stocks.json row] — the SQL and the JS transform share this list */
const SCR_F = [["t","->>'ticker'"],["n","->>'name'"],["ind","->>'industry'"],["mk","->>'mk'"],["lab","->>'label'"],["rank","->'rank'"],["ts","->'trade_score'"],["is","->'invest_score'"],["opp","->'opp_score'"],["fs","->'fund_score'"],
  ["g","->'gates_passed'"],["miss","->'missing_gate'"],["bo","->'breakout'"],["pass","->'passer'"],["vol","->>'vol_state'"],["surge","->'surge'"],["last","->'levels'->'last'"],["atr","->'levels'->'atr_pct'"],
  ["sup","->'levels'->'support'"],["res","->'levels'->'resistance'"],["ma50","->'levels'->'ma50'"],["hi","->'pos_vs_high'"],["mcap","->'mcap_B'"],["d1","->'daily_pct'"],["im3","->'industry_mom_3m'"]];
const IC_F = ["ticker","label","structure","bias","group","dte","expiry","expiry_type","tier","credit","width","max_loss_1","max_profit_1","ev_pct","ev_cons_pct","ev_1","pop_exit","pop_cons","best_exit_dte","exit_date",
  "iv30","hv","fc30","iv_atm","next_earnings","legs","be_low","be_high","why","chart_why","put_wall","call_wall","flip","spot","credit_to_width"];
/* the tests on the Tests page whose profit per day is sent along, for the line on their card (1 Jan 2027) */
const PTH_ROLES = ["condor_v1","condor_v2","condor_v3","earn_fly","coach","proposed"];
const IC_T = ["id","opened","ticker","expiry","role","structure","status","closed","credit","max_loss_1","label","bias","ev_pct","dte","l_date","l_dte","l_spot","l_pnl","x10","x18","x25","hits","legs","exits","be","tp","slf","res","out","se","eq","pth"];
const unpack = (a, cols) => (a||[]).map(r => { const o={}; cols.forEach((c,i)=>o[c]=r[i]===undefined?null:r[i]); return o; });
const getPath = (o, path) => { let v=o; for(const m of path.matchAll(/->>?'([^']+)'/g)){ if(v==null) return null; v=v[m[1]]; } return v==null?null:v; };

/* ---------- shared transforms (used by the phoenix adapter; the SQL does the same work server-side) ---------- */
const T = {
  /* Big money: raw rows -> clean moves. Two funds (Duquesne, Baupost) file 13F values in thousands: a fund most of whose
     holdings are priced about 1,000 times under the market is scaled back up. Google is always GOOG. */
  bigMoves(o){ const G=t=>({GOOGL:"GOOG",BK:"BNY"})[t]||t, gone={}, px=o.px||{}, near=x=>x>.2&&x<5, cnt={}, num=v=>v==null?null:+v;
    const lo=a=>{ const m=String(a||"").replace(/[$,\s]/g,"").match(/^(\d+)-(\d+)/); return m?[+m[1]-1,+m[2]]:null; };
    const pol=(o.pol||[]).map(a=>{ const r=lo(a[6]); return r&&{tk:G(a[0]),who:a[1],ch:a[2],side:/sale|sell/i.test(a[3])?"sell":/buy|purchase/i.test(a[3])?"buy":null,date:a[4],filed:a[5]||a[4],amt:a[6],lo:r[0],hi:r[1],opt:/option/i.test(a[7]||"")}; }).filter(x=>x&&x.side&&x.lo>=50000);
    const F=(o.funds||[]).map(a=>({tk:G(a[0]),raw:a[0],who:a[1],act:a[2],sh:num(a[3]),d:num(a[4]),v:num(a[5]),pv:num(a[6])}));
    for(const f of F){ const n=f.act==="EXIT"?Math.abs(f.d||0):f.sh, v=f.act==="EXIT"?(f.pv??f.v):f.v, p=+px[f.raw]; if(!(n>0&&v>0&&p>0)) continue; const c=cnt[f.who]=cnt[f.who]||[0,0], u=v/n/p; c[0]++; if(near(u*1000)) c[1]++; }
    const mul={}; for(const w in cnt) if(cnt[w][0]>=3&&cnt[w][1]>cnt[w][0]/2) mul[w]=1000;
    const funds=[]; for(const f of F){ if(f.act==="HOLD") continue; const k=mul[f.who]||1, d=Math.abs(f.d||0); let usd=null;
      if(f.act==="NEW") usd=f.v*k; else if(f.act==="EXIT") usd=(f.pv??f.v??0)*k; else if(f.sh>0) usd=f.v/f.sh*d*k;
      if(!(usd>=50000)) continue; funds.push({tk:f.tk,who:f.who,act:f.act,side:/NEW|ADD/.test(f.act)?"buy":"sell",usd}); }
    for(const t in o.gone||{}) if(G(t)===t) gone[t]=o.gone[t];
    return {polAsof:o.pol_asof,q:o.q,fAsof:o.f_asof,pol,funds,mul,gone}; },
  mmeList(m){ const rows=[]; for(const g of Object.values((m&&m.groups)||{})) for(const x of (g||[])) if(x&&MME26.includes(x.ticker)){ const {profile,...r}=x; rows.push(r); } return {d:m&&m.date, asof:m&&m.asof, src:m&&m.source, rows}; },
  idxList(m){ const rows=[]; for(const g of Object.values((m&&m.groups)||{})) for(const x of (g||[])) if(x&&IDX3.includes(x.ticker)){ const {profile,...r}=x; rows.push(r); } return {d:m&&m.date, asof:m&&m.asof, rows}; },
  lvList(m){ const all=[...Object.values((m&&m.groups)||{}).flat(),...Object.values((m&&m.etf_rows)||{})], rows=[]; for(const x of all) if(x&&!MME26.includes(x.ticker)&&!IDX3.includes(x.ticker)){ const o={}; for(const k of LV_F) o[k]=x[k]==null?null:x[k]; rows.push(o); } return {d:m&&m.date, asof:m&&m.asof, rows}; },
  mmeOne(m,tk){ let profile=((m&&m.etf_rows&&m.etf_rows[tk])||{}).profile||null; for(const g of Object.values((m&&m.groups)||{})) for(const x of (g||[])) if(x&&x.ticker===tk) profile=x.profile||null; return {profile, note:(m&&m.notes&&m.notes[tk])||null}; },
  smart(ins,pol,inst,tk){ const trades=[]; for(const m of Object.values((pol&&pol.members)||{})) for(const t of (m.trades||[])) if(t.ticker===tk) trades.push(t);
    return {insiders:(ins&&ins.tickers&&ins.tickers[tk]&&ins.tickers[tk].rows)||[], politicians:trades, funds:(inst&&inst.tickers&&inst.tickers[tk])||[], asof:{ins:ins&&ins.asof, pol:pol&&pol.asof, inst:inst&&inst.asof}}; },
  trimBars(md,n){ const out={}; for(const [k,v] of Object.entries((md&&md.instruments)||{})) out[k]={asof:v.asof, bars:(v.bars||[]).slice(-n)}; return {asof:md&&md.asof, order:md&&md.order, instruments:out}; },
  screener(s){ const rows=((s&&s.stocks)||[]).map(x=>{ const o={}; for(const [k,p] of SCR_F) o[k]=getPath(x,p); return o; });
    return {meta:s&&s.meta, asof:s&&s.asof, at:s&&s.asof, rows, tr:((s&&s.trade_ranked)||[]).map(x=>x.ticker), ir:((s&&s.invest_ranked)||[]).map(x=>x.ticker)}; },
  icScreen(s){ return {asof:s&&s.asof, at:s&&s.asof, counts:s&&s.counts, exits:s&&s.rules&&s.rules.exits, picks:((s&&s.picks)||[]).map(x=>{ const o={}; for(const k of IC_F) o[k]=x[k]==null?null:x[k]; return o; }), prop:((s&&s.proposed)||[]).map(x=>x.ticker)}; },
  pth(mk,d,v){ const A=(Array.isArray(mk)?mk:[]).filter(x=>x&&x[v]!=null).map(x=>[Math.round((Date.parse(x[d])-Date.UTC(2026,0,1))/864e5),Math.round(+x[v])]); return A.length?A:null; },
  icTrades(rows){ return (rows||[]).map(r=>{ const m=r.model||{}, mk=r.marks||[], L=mk.length?mk[mk.length-1]:{}, R=(r.result&&typeof r.result==="object")?r.result:{}, hits={};
    for(const [k,v] of Object.entries(R)) if(v&&typeof v==="object"&&v.kind&&v.stopped&&typeof v.stopped==="object") hits[k]=v.stopped.date;
    return {id:r.id,opened:r.opened,ticker:r.ticker,expiry:r.expiry,role:r.role,structure:r.structure,status:r.status,closed:r.closed,credit:r.credit,max_loss_1:r.max_loss_1,label:m.label,bias:m.bias,ev_pct:m.ev_pct,dte:m.dte_entry,
      l_date:L.date||null,l_dte:L.dte??null,l_spot:L.spot??null,l_pnl:L.pnl_1??null,x10:R["10"]??null,x18:R["18"]??null,x25:R["25"]??null,hits:Object.keys(hits).length?hits:null,
      legs:r.legs||null,exits:m.exits||null,be:m.best_exit_dte??null,tp:m.take_profit??null,slf:m.stop_loss_frac??null,res:Object.fromEntries(Object.entries(R).filter(([k,v])=>typeof v==="number")),out:[(R.exit||{}).date||null,(R.exit||{}).reason||null],se:r.spot_entry??null,eq:r.status==="open"?r.entry_quotes||null:null,
      pth:PTH_ROLES.includes(r.role)?T.pth(mk.filter(x=>!x.post_exit),"date","pnl_1"):null}; }); },
  tapeAgg(rows){ const by={}; for(const r of rows||[]){ const d=new Date(r.ts).toLocaleDateString("en-CA",{timeZone:"America/New_York"}), k=r.ticker+"|"+d, v=+r.last; const b=by[k]||(by[k]={ticker:r.ticker,d,lo:v,hi:v,last:v,last_ts:r.ts}); b.lo=Math.min(b.lo,v); b.hi=Math.max(b.hi,v); if(r.ts>b.last_ts){ b.last=v; b.last_ts=r.ts; } } return Object.values(by).sort((a,b)=>(a.ticker+a.d).localeCompare(b.ticker+b.d)); }
};

/* ---------- views: one contract, two ways to fetch ---------- */
const LV_F = ["ticker","spot","support","flip","resist","em","net_gex_B","regime","status","asof","chain_src","support_tiered","resist_tiered","flip_side","contracts","thin"];
const LOW = new Set(["comove","street","heatmap","screener","triggers","signals","opt_screen","opt_test","returns","monthly","inbox","research"]);
/* views that change at most a few times a day can be kept in this browser for a while (minutes) */
const CACHE_MIN = {comove:240,cap:60,fin_sec:240,ins_sec:60,gex_idx:20,big_moves:120,etf_top:720,sectors:30,sector_weeks:30,sector_flows:60,vol:240,macro_series:240,news:30,earnings:240,fred:240,street:120,heatmap:20,my_opts:15,opt_one:15,mme_list:20,mme_one:20,levels:20,fin:240,smart:120,markets:20,brief:20,research:240,comm:60,pf_engine:20,screener:30,opt_screen:30,scr_one:30,opt_test:15,returns:240,monthly:240};
const VIEWS = {
  trades:   { maxAgeH:null, req:[], sql:()=>"select id, arm, acct, ticker, d_open, status, dry, entry, qty, fill, stop, stop_hist, exits, pnl, r, d_close, exit_reason, updated_at, (select jsonb_agg(jsonb_build_array((m->>'d')::date-date '2026-01-01',round((m->>'open_pnl')::numeric)) order by m->>'d') from jsonb_array_elements(case when jsonb_typeof(marks)='array' then marks else '[]'::jsonb end) m where jsonb_typeof(m->'open_pnl')='number') pth from mme_ft_trades order by d_open desc, id desc limit 300",
              phx:async A=>(await A.rows("/rest/v1/mme_ft_trades?select=id,arm,acct,ticker,d_open,status,dry,entry,qty,fill,stop,stop_hist,exits,marks,pnl,r,d_close,exit_reason,updated_at&order=d_open.desc,id.desc&limit=300")).map(({marks,...t})=>({...t,pth:T.pth(marks,"d","open_pnl")})) },
  funnel:   { maxAgeH:80, ageOf:r=>r[0]&&r[0].updated_at, req:[], sql:()=>"select d, kind, data, updated_at from mme_ft_days where kind='decide' or kind like 'check_%' order by d desc, updated_at desc limit 1",
              phx:A=>A.rows("/rest/v1/mme_ft_days?select=d,kind,data,updated_at&or=(kind.eq.decide,kind.like.check_*)&order=d.desc,updated_at.desc&limit=1") },
  /* the WSP forward test (28 Dec 2026): trades, the latest evening, and one line a day for the curve */
  wsp:      { maxAgeH:null, one:true, sql:()=>"select (select jsonb_agg(to_jsonb(t) - 'stop_hist' order by d_open desc, id desc) from wsp_trades t where status <> 'cancelled') trades, (select data from wsp_days order by d desc limit 1) as day, (select jsonb_agg(jsonb_build_array(d, light, dry, data->'equity', data->'spy', data#>'{close,equity}') order by d) from wsp_days) days, (select v from wsp_state where k = 'today') today, (select jsonb_object_agg(ticker, px) from wsp_live_alerts where d > coalesce((select max(d) from wsp_days), '2000-01-01')) stopped, (select max(updated_at) from wsp_days) at",
              phx:async A=>{ const [t,d,s,z]=await Promise.all([A.rows("/rest/v1/wsp_trades?select=*&status=neq.cancelled&order=d_open.desc,id.desc"),A.rows("/rest/v1/wsp_days?select=d,light,dry,data,updated_at&order=d.asc"),A.rows("/rest/v1/wsp_state?select=v&k=eq.today"),A.rows("/rest/v1/wsp_live_alerts?select=d,ticker,px&order=d.desc&limit=40")]); const l=d[d.length-1];
                return [{trades:t,day:l?l.data:null,days:d.map(x=>[x.d,x.light,x.dry,x.data.equity,x.data.spy,(x.data.close||{}).equity]),today:s[0]?s[0].v:null,stopped:Object.fromEntries(z.filter(x=>!l||x.d>l.d).map(x=>[x.ticker,x.px])),at:l?l.updated_at:null}]; } },
  alerts:   { maxAgeH:null, sql:()=>"select d, ticker, kind, px, at from mme_live_alerts order by at desc limit 100", phx:A=>A.rows("/rest/v1/mme_live_alerts?select=d,ticker,kind,px,at&order=at.desc&limit=100") },
  tape:     { maxAgeH:null, sql:()=>"select p.ticker, (p.ts at time zone 'America/New_York')::date d, min(p.last) lo, max(p.last) hi, (array_agg(p.last order by p.ts desc))[1] last, max(p.ts) last_ts from prices_intraday p where p.ticker in (select ticker from mme_ft_trades where status='open') and p.ts >= (select coalesce(min(d_open),current_date) from mme_ft_trades where status='open') group by 1,2 order by 1,2",
              phx:async A=>{ const open=await A.rows("/rest/v1/mme_ft_trades?select=ticker,d_open&status=eq.open"); if(!open.length) return []; const tks=[...new Set(open.map(o=>o.ticker))].filter(okTk), d0=open.map(o=>o.d_open).sort()[0];
                return T.tapeAgg(await A.rows(`/rest/v1/prices_intraday?select=ticker,ts,last&ticker=in.(${tks.join(",")})&ts=gte.${d0}&order=ts.asc&limit=20000`)); } },
  mme_list: { maxAgeH:80, one:true, ageOf:r=>r[0]&&r[0].at, req:["rows"], sql:()=>`with m as (select ${snap("mme_map.json")} p) select p->>'date' d, p->>'asof' asof, p->>'source' src, ${snapAt("mme_map.json")} at, (select jsonb_agg(x - 'profile') from jsonb_each(p->'groups') g, jsonb_array_elements(g.value) x where x->>'ticker' = any(${arr(MME26)})) rows from m`,
              phx:async A=>[T.mmeList(await A.json("mme_map"))] },
  gex_idx:  { maxAgeH:80, one:true, ageOf:r=>r[0]&&r[0].at, req:["rows"], sql:()=>`with m as (select ${snap("mme_map.json")} p) select p->>'date' d, p->>'asof' asof, ${snapAt("mme_map.json")} at, (select jsonb_agg(x - 'profile') from jsonb_each(p->'groups') g, jsonb_array_elements(g.value) x where x->>'ticker' = any(${arr(IDX3)})) rows from m`,
              phx:async A=>[T.idxList(await A.json("mme_map"))] },
  /* dealer levels of every other stock and ETF on the morning map: same method as the 26, not only the MME names (23 Dec 2026) */
  levels:   { maxAgeH:80, one:true, ageOf:r=>r[0]&&r[0].at, req:["rows"], sql:()=>`with m as (select ${snap("mme_map.json")} p), x as (select x from m, jsonb_each(p->'groups') g, jsonb_array_elements(g.value) x union all select e.value from m, jsonb_each(p->'etf_rows') e) select p->>'date' d, p->>'asof' asof, ${snapAt("mme_map.json")} at, (select jsonb_agg(jsonb_build_object(${LV_F.map(k=>`'${k}',x->'${k}'`).join(",")})) from x where x->>'ticker' <> all(${arr([...MME26,...IDX3])})) rows from m`,
              phx:async A=>[T.lvList(await A.json("mme_map"))] },
  mme_one:  { tk:true, sql:tk=>`with m as (select ${snap("mme_map.json")} p) select coalesce((select x->'profile' from m, jsonb_each(m.p->'groups') g, jsonb_array_elements(g.value) x where x->>'ticker'='${tk}' limit 1),(select p->'etf_rows'->'${tk}'->'profile' from m)) profile, (select p->'notes'->'${tk}' from m) note`,
              phx:async(A,tk)=>[T.mmeOne(await A.json("mme_map"),tk)] },
  vol:      { tk:true, sql:tk=>`select d, spot, iv30, hv30, (select min(iv30) from ic_vol_history where ticker='${tk}' and d > current_date - 365) iv_lo, (select max(iv30) from ic_vol_history where ticker='${tk}' and d > current_date - 365) iv_hi, (select min(d) from ic_vol_history where ticker='${tk}' and d > current_date - 365) since from ic_vol_history where ticker='${tk}' and iv30 is not null order by d desc limit 1`,
              phx:async(A,tk)=>{ const r=await A.rows(`/rest/v1/ic_vol_history?select=d,spot,iv30,hv30&ticker=eq.${tk}&order=d.desc&limit=260`); const v=r.filter(x=>x.iv30!=null); if(!v.length) return []; const iv=v.map(x=>+x.iv30); return [{...v[0],iv_lo:Math.min(...iv),iv_hi:Math.max(...iv),since:v[v.length-1].d}]; } },
  /* 17 Dec 2026: SEC data for the whole US universe (edge function sec_data). Terminal database only: no phx adapter,
     so the claude.ai copy (which reads Phoenix's database) never asks for them. Used when Phoenix's own snapshot has nothing. */
  fin_sec:  { tk:true, sql:tk=>`select f from sec_fin where ticker='${tk}'` },
  /* 2 Jan 2027: the market cap of the morning run, [cap $B, the close it was worked out at, its date, the export's cap, how]. Every share class, and right after
     a split or a spin-off, which shares x price from a filing is not (Visa: $204B instead of $820B) */
  cap:      { tk:true, sql:tk=>`select coalesce(c->'${tk}', c->replace('${tk}','.','-')) c from (select ${snap("market_caps.json")}->'caps' c) x`,
              phx:async(A,tk)=>{ const c=((await A.json("market_caps"))||{}).caps||{}; return [{c:c[tk]||c[tk.replace(".","-")]||null}]; } },
  /* 2 Jan 2027: daily moves in hundredths of a percent, the last 120 sessions, for "separate bets" on the Tests page */
  comove:   { tks:true, sql:tks=>`select k t, p->'r'->k m from (select ${snap("moves.json")} p) x, unnest(${arr(tks)}::text[]) k`,
              phx:async(A,tks)=>{ const r=((await A.json("moves"))||{}).r||{}; return tks.map(t=>({t,m:r[t]||null})); } },
  ins_sec:  { tk:true, sql:tk=>`select coalesce((select jsonb_agg(to_jsonb(x) - 'n' - 'ticker' order by x.filed desc, x.date desc) from (select * from sec_insider_tx where ticker='${tk}' and date >= current_date - 180 order by filed desc, date desc limit 80) x),'[]'::jsonb) rows, (select max(filed) from sec_insider_tx where ticker='${tk}') last_filed` },
  fin:      { tk:true, sql:tk=>`select ${snap("fin_bundle.json")}->'tickers'->'${tk}' f`, phx:async(A,tk)=>{ const b=await A.json("fin_bundle"); return [{f:(b&&b.tickers&&b.tickers[tk])||null}]; } },
  smart:    { tk:true, sql:tk=>`select ${snap("insider_trades.json")}->'tickers'->'${tk}'->'rows' insiders, (select jsonb_agg(t) from jsonb_each(${snap("politicians.json")}->'members') m, jsonb_array_elements(m.value->'trades') t where t->>'ticker' in ('${tk}', case '${tk}' when 'GOOG' then 'GOOGL' when 'BNY' then 'BK' end)) politicians, coalesce(${snap("institutional_holdings.json")}->'tickers'->'${tk}', case when '${tk}'='GOOG' then ${snap("institutional_holdings.json")}->'tickers'->'GOOGL' end) funds, jsonb_build_object('ins',${snap("insider_trades.json")}->>'asof','pol',${snap("politicians.json")}->>'asof','inst',${snap("institutional_holdings.json")}->>'asof') asof`,
              phx:async(A,tk)=>{ const [i,p,f]=await Promise.all([A.json("insider_trades"),A.json("politicians"),A.json("institutional_holdings")]); return [T.smart(i,p,f,tk)]; } },
  /* 29 Dec 2026: the eleven sectors with their holdings, weights and the closes returns are measured from (edge function sectors, every evening). Terminal database only */
  sectors:  { maxAgeH:110, one:true, ageOf:r=>r[0]&&r[0].at, req:["p"], sql:()=>"select payload p, updated_at at from sector_etfs where payload is not null order by d desc limit 1" },
  /* the sectors week by week: 16 weeks of trends, moves and reasons (the log itself is kept for good) */
  sector_weeks: { sql:()=>"select w, d, sector t, label l, was p, ret r, mkt m, mv, why, why_d, why_kind k, later from sector_weeks where w >= (select max(w) from sector_weeks) - 105 order by w desc, sector" },
  /* money in and out of all US sector ETFs, and how many stocks of each sector beat the S&P 500 */
  sector_flows: { one:true, sql:()=>"select d, payload p, updated_at at from sector_flows order by d desc limit 1" },
  /* the funds' prices of the latest regular session, every 5 minutes: [minutes since the open, price] */
  /* the last day the exchange really traded, by the exchange's own time of SPY's price: prices are stored on holidays too, so 1 Jan would be a flat line.
     A point a minute from sector_minutes; where there is none (before 4 Jan 2027, or a gap) the 5-minute prices fill in */
  sector_day: { sql:()=>"with d as (select greatest((select max(d) from sector_minutes), (select (ts at time zone 'America/New_York')::date from prices_intraday where ticker='SPY' and ts < coalesce((select ((quote_ts at time zone 'America/New_York')::date + 1)::timestamp at time zone 'America/New_York' from prices_live where ticker='SPY'), now()) and (ts at time zone 'America/New_York')::time between '09:30' and '16:06' order by ts desc limit 1)) d), o as (select ((d + time '09:30') at time zone 'America/New_York') a, d from d), s as (select z.m::int m, x.key k, x.value::numeric v from sector_minutes z join d using (d), jsonb_each_text(z.px) x), f as (select least(390, greatest(0, round(extract(epoch from p.ts - o.a)/60)))::int m, p.ticker k, p.last v from o, prices_intraday p where p.ticker = any(array['SPY','XLK','XLF','XLV','XLY','XLC','XLI','XLP','XLE','XLU','XLRE','XLB']) and p.ts >= o.a and p.ts <= o.a + interval '396 minutes'), q as (select * from s union all select f.* from f where not exists (select 1 from s where s.k = f.k and s.m between f.m - 4 and f.m + 4)) select q.k t, (select d from o) d, jsonb_agg(jsonb_build_array(q.m, q.v) order by q.m) p from q group by q.k" },
  /* 22 Dec 2026: politicians' trades of $50k or more (12 months) and every tracked fund's move in the latest quarter, for Big money */
  big_moves:{ sql:()=>`with ih as materialized (select payload->'tickers' t, payload->>'latest_quarter' q, payload->>'asof' a from snapshots where name='institutional_holdings.json' order by created_at desc limit 1), pp as materialized (select payload->'members' m, payload->>'asof' a from snapshots where name='politicians.json' order by created_at desc limit 1), pol as materialized (select t->>'ticker' tk, t from pp, jsonb_each(pp.m) m, jsonb_array_elements(m.value->'trades') t where t->>'amount' like '$%-%$%' and coalesce(t->>'reported',t->>'date') >= (current_date-370)::text and nullif(regexp_replace(split_part(t->>'amount','-',1),'[^0-9]','','g'),'')::numeric >= 50000), fu as materialized (select e.key tk, f from ih, jsonb_each(ih.t) e, jsonb_array_elements(e.value) f where f->>'quarter'=ih.q), px as (select k.tk, coalesce(l.last,u.last) last from (select tk from pol union select tk from fu) k left join prices_live l on l.ticker=k.tk left join prices_universe u on u.ticker=k.tk) select (select a from pp) pol_asof, (select q from ih) q, (select a from ih) f_asof, (select jsonb_agg(jsonb_build_array(tk,t->>'member',t->>'chamber',t->>'side',t->>'date',t->>'reported',t->>'amount',t->>'asset_type')) from pol) pol, (select jsonb_agg(jsonb_build_array(tk,f->>'manager',f->>'action',f->'shares',f->'shares_delta',f->'value_usd',f->'prior_value_usd')) from fu) funds, (select jsonb_object_agg(tk,last) from px where last is not null) px, (select jsonb_object_agg(r.ticker,r.last_quote) from retired_tickers r where r.ticker in (select tk from px where last is null)) gone`,
              post:r=>r.map(T.bigMoves) },
  book:     { sql:()=>"select id, account, status, ticker, body, updated_at from trade_book where coalesce(deleted,false)=false order by ord", phx:A=>A.rows("/rest/v1/trade_book?select=id,account,status,ticker,body,updated_at&deleted=is.false&order=ord") },
  comm:     { sql:()=>"select account, asof, headline, body, created_at from portfolio_commentary order by created_at desc limit 20", phx:A=>A.rows("/rest/v1/portfolio_commentary?select=account,asof,headline,body,created_at&order=created_at.desc&limit=20") },
  markets:  { maxAgeH:80, ageOf:r=>r[0]&&r[0].at, req:["macro_daily","macro","sectors"], sql:()=>`with md as (select ${snap("macro_daily.json")} p) select (select jsonb_build_object('asof',p->'asof','order',p->'order','instruments',(select jsonb_object_agg(k, jsonb_build_object('asof',v->'asof','bars',(select jsonb_agg(b order by b->>'date') from (select b from jsonb_array_elements(v->'bars') b order by b->>'date' desc limit 90) z))) from jsonb_each(p->'instruments') e(k,v))) from md) macro_daily, ${snap("macro.json")} macro, ${snap("dayscore.json")} dayscore, ${snap("vix_term.json")} vix, (select jsonb_build_object('asof',p->'asof','sectors',(select jsonb_agg(s - 'series') from jsonb_array_elements(p->'sectors') s)) from (select ${snap("sector_perf.json")} p) z) sectors, ${snap("sector.json")} spdr, ${snapAt("macro.json")} at`,
              phx:async A=>{ const [md,m,ds,v,sp,sd]=await Promise.all(["macro_daily","macro","dayscore","vix_term","sector_perf","sector"].map(n=>A.json(n))); return [{macro_daily:T.trimBars(md,90),macro:m,dayscore:ds,vix:v,sectors:{asof:sp&&sp.asof,sectors:((sp&&sp.sectors)||[]).map(({series,...s})=>s)},spdr:sd,at:m&&m.asof}]; } },
  /* v33 economy: Phoenix's daily macro series (CPI y/y, 2Y, 10Y, real 10Y, HY, dollar, oil). On the website it is a static file published at build time from outputs/. */
  macro_series:{ maxAgeH:96, ageOf:r=>r[0]&&r[0].asof, req:["series"], file:"/macro/macro_series.json", sql:()=>`select ${snap("macro_series.json")} p`,
              post:raw=>{ const p=(raw[0]&&raw[0].p)||{}; return [{asof:p.asof,series:p.series||[]}]; },
              phx:async A=>{ const p=await A.json("macro_series")||{}; return [{asof:p.asof,series:p.series||[]}]; } },
  /* v34 news per ticker (Phoenix news.json, Finnhub headlines), next earnings dates, and FRED (website only, fetched at build time) */
  news:     { tk:true, maxAgeH:96, ageOf:r=>r[0]&&r[0].asof, file:tk=>"/news/"+encodeURIComponent(tk)+".json", sql:tk=>`select ${snap("news.json")}->'asof' asof, ${snap("news.json")}->'names'->'${tk}' items`,
              post:raw=>{ const x=raw[0]||{}, p=x.p; if(p) return [{asof:p.asof,items:p.items||[]}]; return [{asof:x.asof,items:(x.items||[]).filter(i=>i&&i.h&&/^https:\/\//.test(i.url||"")).slice(0,12)}]; },
              phx:async(A,tk)=>{ const n=await A.json("news")||{}; return [{asof:n.asof,items:((n.names||{})[tk]||[]).slice(0,12)}]; } },
  earnings: { maxAgeH:96, ageOf:r=>r[0]&&r[0].asof, file:"/macro/earnings.json", sql:()=>`select ${snap("earnings_state.json")}->'calendar_asof' asof, ${snap("earnings_state.json")}->'next_dates' next_dates, ${snap("earnings_state.json")}->'next_hour' next_hour`,
              post:raw=>{ const x=raw[0]||{}, p=x.p||x; return [{asof:p.asof,next_dates:p.next_dates||{},next_hour:p.next_hour||{}}]; },
              phx:async A=>{ const e=await A.json("earnings_state")||{}; return [{asof:e.calendar_asof,next_dates:e.next_dates||{},next_hour:e.next_hour||{}}]; } },
  fred:     { maxAgeH:24*40, ageOf:r=>r[0]&&r[0].asof, file:"/macro/fred.json", sql:()=>`select null::jsonb p`,
              post:raw=>{ const p=(raw[0]&&raw[0].p)||{}; return [{asof:p.asof,series:p.series||{}}]; }, phx:async()=>[{asof:null,series:{}}] },
  brief:    { maxAgeH:80, ageOf:r=>r[0]&&r[0].at, req:["auto"], sql:()=>`select ${snap("auto_brief.json")} auto, ${snap("wire.json")}->'accounts' wire, ${snap("calendar.json")}->'events' cal, ${snapAt("auto_brief.json")} at`,
              phx:async A=>{ const [a,w,c]=await Promise.all([A.json("auto_brief"),A.json("wire"),A.json("calendar")]); return [{auto:a,wire:w&&w.accounts,cal:(c&&c.events)||[],at:a&&a.asof}]; } },
  research: { sql:()=>`select ${snap("research_index.json")}->'reports' reports, ${snapAt("research_index.json")} at`, phx:async A=>{ const r=await A.json("research_index"); return [{reports:(r&&r.reports)||[]}]; } },

  /* v6: screener, options screen, options forward test, Phoenix's portfolio engine, returns for correlation */
  screener: { maxAgeH:80, one:true, ageOf:r=>r[0]&&r[0].at, req:["rows","meta"], sql:()=>`with s as (select ${snap("stocks.json")} p) select p->'meta' meta, p->>'asof' asof, ${snapAt("stocks.json")} at,
      (select jsonb_agg(jsonb_build_array(${SCR_F.map(([k,path])=>`x${path}`).join(",")})) from jsonb_array_elements(p->'stocks') x) rows,
      (select jsonb_agg(x->>'ticker') from jsonb_array_elements(p->'trade_ranked') x) tr, (select jsonb_agg(x->>'ticker') from jsonb_array_elements(p->'invest_ranked') x) ir from s`,
              post:r=>r.map(o=>({...o,rows:unpack(o.rows,SCR_F.map(f=>f[0]))})),
              phx:async A=>[T.screener(await A.json("stocks"))] },
  scr_one:  { tk:true, cache:30, sql:tk=>`select x as row from jsonb_array_elements(${snap("stocks.json")}->'stocks') x where x->>'ticker' = '${tk}' limit 1`,
              post:r=>r.map(o=>{ const x=o.row, out={}; if(x) for(const [k,p] of SCR_F) out[k]=getPath(x,p); return {row:x?out:null}; }),
              phx:async(A,tk)=>{ const s=await A.json("stocks"); const x=((s&&s.stocks)||[]).find(r=>r.ticker===tk); const out={}; if(x) for(const [k,p] of SCR_F) out[k]=getPath(x,p); return [{row:x?out:null}]; } },
  opt_one:  { tk:true, sql:tk=>`select (select jsonb_agg(jsonb_build_object('id',id,'opened',opened,'expiry',expiry,'role',role,'structure',structure,'legs',legs,'credit',credit,'max_loss_1',max_loss_1,'label',model->>'label','pnl',marks->-1->'pnl_1','dte',marks->-1->'dte') order by opened desc) from ic_forward where ticker='${tk}' and status='open' and role in ('proposed','mine')) trades,
      (select jsonb_agg(jsonb_build_object('label',x->'label','structure',x->'structure','legs',x->'legs','credit',x->'credit','expiry',x->'expiry','ev_pct',x->'ev_pct','pop_exit',x->'pop_exit','exit_date',x->'exit_date')) from jsonb_array_elements(${snap("ic_screen.json")}->'picks') x where x->>'ticker'='${tk}') picks,
      (select jsonb_agg(x->>'ticker') from jsonb_array_elements(${snap("ic_screen.json")}->'proposed') x) prop`,
              phx:async(A,tk)=>{ const [t,s]=await Promise.all([A.rows(`/rest/v1/ic_forward?select=id,opened,expiry,role,structure,legs,credit,max_loss_1,model,marks&ticker=eq.${tk}&status=eq.open&role=in.(proposed,mine)`),A.json("ic_screen")]);
                return [{trades:t.map(r=>({id:r.id,opened:r.opened,expiry:r.expiry,role:r.role,structure:r.structure,legs:r.legs,credit:r.credit,max_loss_1:r.max_loss_1,label:r.model&&r.model.label,pnl:r.marks&&r.marks.length?r.marks[r.marks.length-1].pnl_1:null})),picks:((s&&s.picks)||[]).filter(x=>x.ticker===tk),prop:((s&&s.proposed)||[]).map(x=>x.ticker)}]; } },
  my_opts:  { sql:()=>`select jsonb_build_object('id',id,'ticker',ticker,'opened',opened,'expiry',expiry,'role',role,'structure',structure,'legs',legs,'credit',credit,'max_loss_1',max_loss_1,'pnl',marks->-1->'pnl_1','mark_date',marks->-1->>'date','dte',marks->-1->'dte') t from ic_forward where status='open' and role='mine' order by opened desc` ,
              post:r=>r.map(x=>x.t||x),
              phx:async A=>(await A.rows("/rest/v1/ic_forward?select=id,ticker,opened,expiry,role,structure,legs,credit,max_loss_1,marks&status=eq.open&role=eq.mine&order=opened.desc")).map(r=>({...r,pnl:r.marks&&r.marks.length?r.marks[r.marks.length-1].pnl_1:null,mark_date:r.marks&&r.marks.length?r.marks[r.marks.length-1].date:null,marks:undefined})) },
  /* 23 Dec 2026: day moves come from the newest price of either lane (every minute for the ~1,150 biggest names), not only
     from the 5-minute list; names that stopped trading are left out */
  heatmap:  { sql:()=>`with lp as materialized (select distinct on (ticker) ticker, chg_pct, quote_ts from (select ticker, chg_pct, quote_ts from prices_live union all select ticker, chg_pct, quote_ts from prices_universe) z order by ticker, quote_ts desc nulls last), s as (select payload p, created_at from snapshots where name='stocks.json' order by created_at desc limit 1), i as (select payload p, created_at from snapshots where name='industry.json' order by created_at desc limit 1)
      select (select created_at from s) at, (select p->>'asof' from s) asof, (select max(quote_ts) from lp) live_at,
      (select jsonb_agg(jsonb_build_array(x->>'ticker',x->'mcap_B',x->>'industry',x->'daily_pct',round(l.chg_pct::numeric,2),l.quote_ts,x->>'name')) from s, jsonb_array_elements(p->'stocks') x left join lp l on l.ticker=x->>'ticker' where not exists (select 1 from retired_tickers d where d.ticker=x->>'ticker')) rows,
      (select jsonb_agg(jsonb_build_array(y->>'industry',y->>'sector',y->'d1',y->'w1',y->'m1',y->'m3',y->'mcap_B')) from i, jsonb_array_elements(p->'industries') y) inds,
      (select p->>'asof' from i) ind_asof,
      (with u as materialized (select payload->'rows' r, payload->>'asof' a, created_at c from snapshots where name='universe_ledger.json' order by created_at desc limit 1),
         u0 as materialized (select s.payload->'rows' r from snapshots s, u where s.name='universe_ledger.json' and s.created_at<u.c and s.payload->>'asof' < u.a order by s.created_at desc limit 1),
         cur as materialized (select e.k, e.v from u, jsonb_each(u.r) e(k,v) where e.v->>'at'='stock' and e.v->>'mk'='US' and coalesce((e.v->>'mc')::numeric,0)>=10 and not exists (select 1 from retired_tickers d where d.ticker=e.k)),
         prv as materialized (select e.k, (e.v->>'last')::numeric l0 from u0, jsonb_each(u0.r) e(k,v) where e.k in (select k from cur))
       select jsonb_agg(jsonb_build_array(c.k,(c.v->>'mc')::numeric,c.v->>'ind',case when p.l0>0 then round((((c.v->>'last')::numeric/p.l0)-1)*100,2) end,round(l.chg_pct::numeric,2),l.quote_ts,c.v->>'nm',c.v->>'sec',c.v->>'st',(c.v->>'pvh')::numeric,(c.v->>'last')::numeric))
         from cur c left join prv p using(k) left join lp l on l.ticker=c.k) urows,
      (select payload->>'asof' from snapshots where name='universe_ledger.json' order by created_at desc limit 1) u_asof`,
              post:r=>r.map(o=>{ const rows=(o.rows||[]).map(a=>({t:a[0],mc:+a[1]||0,ind:a[2],d1p:a[3]==null?null:+a[3],d1:a[4]==null?null:+a[4],qt:a[5],n:a[6]})), have=new Set();
                const U=(o.urows||[]).map(a=>{ have.add(a[0]); return {t:a[0],mc:+a[1]||0,ind:a[2],d1p:a[3]==null?null:+a[3],d1:a[4]==null?null:+a[4],qt:a[5],n:a[6],sec:a[7],st:a[8],pvh:a[9]==null?null:+a[9],last:a[10]==null?null:+a[10]}; });
                return {...o,rows:[...U,...rows.filter(x=>!have.has(x.t))].filter(x=>x.t!=="GOOGL"),urows:undefined,inds:(o.inds||[]).map(a=>({ind:a[0],sec:a[1],d1:+a[2],w1:+a[3],m1:+a[4],m3:+a[5],mc:+a[6]||0}))}; }) },
  /* light refresh of the heat map's day moves: the ~1,150 names priced every minute */
  moves:    { sql:()=>"select jsonb_agg(jsonb_build_array(p.ticker, round(p.chg_pct,2), p.quote_ts)) rows from prices_universe p join universe_meta m using (ticker) where m.tier='top' and p.quote_date >= current_date - 5" },
  street:   { sql:()=>"select id, institution, title, subtype, published, status, storage_path, url, parent_url, words, card->>'summary' summary, fetched_at from street_docs where status in ('fetched','thin','gated') order by published desc nulls last, id desc limit 400" },
  triggers: { sql:()=>"select ticker, trigger, atr_pct, opp_score, rank, asof, updated_at from screener_triggers order by rank nulls last limit 600",
              phx:A=>A.rows("/rest/v1/screener_triggers?select=ticker,trigger,atr_pct,opp_score,rank,asof,updated_at&order=rank.asc.nullslast&limit=600") },
  signals:  { sql:()=>"select ts, ticker, kind, price, trigger, note from signals_intraday where ts > now() - interval '5 days' order by ts desc limit 300",
              phx:A=>A.rows("/rest/v1/signals_intraday?select=ts,ticker,kind,price,trigger,note&order=ts.desc&limit=300") },
  opt_screen:{ maxAgeH:80, one:true, ageOf:r=>r[0]&&r[0].at, req:["picks"], sql:()=>`with s as (select ${snap("ic_screen.json")} p) select p->>'asof' asof, p->'counts' counts, p->'rules'->'exits' exits, ${snapAt("ic_screen.json")} at,
      (select jsonb_agg(jsonb_build_object(${IC_F.map(k=>`'${k}',x->'${k}'`).join(",")})) from jsonb_array_elements(p->'picks') x) picks,
      (select jsonb_agg(x->>'ticker') from jsonb_array_elements(p->'proposed') x) prop from s`,
              phx:async A=>[T.icScreen(await A.json("ic_screen"))] },
  opt_test: { maxAgeH:80, one:true, ageOf:r=>r[0]&&r[0].at, req:["recap"], sql:()=>`select ${snap("ic_recap.json")} recap, ${snapAt("ic_recap.json")} at,
      (select jsonb_agg(jsonb_build_array(id,opened,ticker,expiry,role,structure,status,closed,credit,max_loss_1,model->>'label',model->>'bias',model->'ev_pct',model->'dte_entry',
        marks->-1->>'date',marks->-1->'dte',marks->-1->'spot',marks->-1->'pnl_1',result->'10',result->'18',result->'25',
        (select jsonb_object_agg(k, v->'stopped'->>'date') from jsonb_each(case when jsonb_typeof(result)='object' then result else '{}'::jsonb end) e(k,v) where jsonb_typeof(v)='object' and v ? 'kind' and jsonb_typeof(v->'stopped')='object'),
        legs,model->'exits',model->'best_exit_dte',model->'take_profit',model->'stop_loss_frac',
        (select jsonb_object_agg(k,v) from jsonb_each(case when jsonb_typeof(result)='object' then result else '{}'::jsonb end) e(k,v) where jsonb_typeof(v)='number'),jsonb_build_array(result->'exit'->>'date',result->'exit'->>'reason'),spot_entry,case when status='open' then entry_quotes end,
        case when role in (${PTH_ROLES.map(r=>`'${r}'`).join(",")}) then (select jsonb_agg(jsonb_build_array((m->>'date')::date-date '2026-01-01',round((m->>'pnl_1')::numeric)) order by m->>'date') from jsonb_array_elements(case when jsonb_typeof(marks)='array' then marks else '[]'::jsonb end) m where jsonb_typeof(m->'pnl_1')='number' and m->>'post_exit' is distinct from 'true') end) order by opened desc, id desc) from ic_forward) trades`,
              post:r=>r.map(o=>({...o,trades:unpack(o.trades,IC_T)})),
              phx:async A=>{ const [r,t]=await Promise.all([A.json("ic_recap"),A.rows("/rest/v1/ic_forward?select=id,opened,ticker,expiry,role,structure,status,closed,credit,max_loss_1,legs,model,marks,result,spot_entry,entry_quotes&order=opened.desc,id.desc&limit=3000")]); return [{recap:r,at:r&&r.asof,trades:T.icTrades(t)}]; } },
  pf_engine:{ maxAgeH:80, one:true, ageOf:r=>r[0]&&r[0].at, req:["pp"], sql:()=>`select ${snap("phoenix_portfolios.json")} pp, ${snap("promotions.json")} promo, ${snap("pf_book.json")} pfb, ${snapAt("phoenix_portfolios.json")} at`,
              phx:async A=>{ const [pp,pr,pb]=await Promise.all([A.json("phoenix_portfolios"),A.json("promotions"),A.json("pf_book")]); return [{pp,promo:pr,pfb:pb,at:pp&&pp.asof}]; } },
  inbox:    { sql:()=>"select id, created_at, title, body, url, source from push_outbox order by created_at desc limit 30",
              phx:A=>A.rows("/rest/v1/push_outbox?select=id,created_at,title,body,url,source&order=created_at.desc&limit=30") },
  intra:    { tk:true, sql:tk=>`select extract(epoch from coalesce(quote_ts, ts))*1000 t, last from prices_intraday where ticker='${tk}' and ts > now() - interval '12 days' and last is not null order by ts` },
  etf_top:  { sql:()=>`select k etf, v->'top' top, v->>'name' name from (select payload p from snapshots where name='etf_profiles.json' order by created_at desc limit 1) e, jsonb_each(e.p->'etfs') x(k,v) where k in ('XLB','XLC','XLE','XLF','XLI','XLK','XLP','XLU','XLV','XLY','XLRE')`,
              phx:async A=>{ const r=await A.rows(`/rest/v1/snapshots?select=payload&name=eq.etf_profiles.json&order=created_at.desc&limit=1`); const e=((r[0]||{}).payload||{}).etfs||{}; return ['XLB','XLC','XLE','XLF','XLI','XLK','XLP','XLU','XLV','XLY','XLRE'].filter(k=>e[k]).map(k=>({etf:k,top:e[k].top,name:e[k].name})); } },
  /* 22 Dec 2026: the newer quote wins (by the exchange's own time). prices_universe is refreshed every minute for the top names,
     prices_live every 5 (SPX, DOW and BTC every minute in US hours). quote_ts is read through to_jsonb because Phoenix's own database has no such column: there prices_live wins, as before. */
  /* every: minutes between two updates of that ticker (1 = the biggest US names, 5 = Phoenix's own list and the indexes, 15 = the rest).
     Class shares are asked for as BRK.B and stored as BRK-B in the every-minute table. */
  quotes:   { tks:true, sql:tks=>`select distinct on (ticker) ticker, last, prev_close, chg_pct, coalesce(qt, up) as quote_ts, min(ev) over (partition by ticker) as every from (select ticker, last, prev_close, chg_pct, quote_ts as qt, updated_at as up, 0 as src, case when ticker in ('SPX','DOW','BTC') and extract(isodow from now() at time zone 'America/New_York') < 6 and (now() at time zone 'America/New_York')::time between '09:25' and '16:10' then 1 when updated_at > now() - interval '4 days' then 5 else 99 end as ev from prices_live where ticker = any(${arr(tks)}) union all select a.t, u.last, u.prev_close, u.chg_pct, (to_jsonb(u)->>'quote_ts')::timestamptz, u.updated_at, 1, case when m.tier = 'top' then 1 else 15 end from unnest(${arr(tks)}) a(t) join prices_universe u on u.ticker = regexp_replace(a.t, '^([A-Z]+)\\.([ABC])$', '\\1-\\2') left join universe_meta m on m.ticker = u.ticker) z order by ticker, qt desc nulls last, src`,
              phx:async(A,tks)=>{ const L=tks.join(","); const [a,b]=await Promise.all([A.rows(`/rest/v1/prices_live?select=ticker,last,prev_close,chg_pct,quote_ts&ticker=in.(${L})`),A.rows(`/rest/v1/prices_universe?select=ticker,last,prev_close,chg_pct,updated_at&ticker=in.(${L})`)]); const have=new Set(a.map(x=>x.ticker)); return a.concat(b.filter(x=>!have.has(x.ticker)).map(x=>({...x,quote_ts:x.updated_at}))); } },
  monthly:  { tks:true, sql:tks=>`select ticker, month, ret from prices_history where ticker = any(${arr(tks)}) and month >= (current_date - interval '15 months') order by ticker, month`,
              phx:async(A,tks)=>{ const d=new Date(); d.setMonth(d.getMonth()-15); return A.rows(`/rest/v1/prices_history?select=ticker,month,ret&ticker=in.(${tks.join(",")})&month=gte.${d.toISOString().slice(0,10)}&order=ticker.asc,month.asc`); } },
  returns:  { sql:()=>`select ticker, month, ret from prices_history where month >= (current_date - interval '25 months') and ticker in (select ticker from trade_book where status='open' and coalesce(deleted,false)=false union select unnest(${arr(MME26)})) order by ticker, month`,
              phx:async A=>{ const o=await A.rows("/rest/v1/trade_book?select=ticker&status=eq.open&deleted=is.false"); const tks=[...new Set([...o.map(x=>x.ticker),...MME26])].filter(okTk); const d=new Date(); d.setMonth(d.getMonth()-25);
                return A.rows(`/rest/v1/prices_history?select=ticker,month,ret&ticker=in.(${tks.join(",")})&month=gte.${d.toISOString().slice(0,10)}&order=ticker.asc,month.asc&limit=5000`); } }
};

/* ---------- adapters ---------- */
function parseSb(p){
  if(Array.isArray(p)) return p; if(p&&Array.isArray(p.result)) return p.result;
  const t = typeof p==="string" ? p : (p&&typeof p.result==="string" ? p.result : "");
  const m = t.match(/<untrusted-data-[^>]*>\s*([\s\S]*?)\s*<\/untrusted-data/); const body = m ? m[1] : t;
  const i = body.indexOf("["), j = body.lastIndexOf("]"); if(i<0||j<i) throw {code:"tool_error",message:"Unexpected reply from Supabase"};
  return JSON.parse(body.slice(i, j+1));
}
function mcpAdapter(mcp, server, project){
  return { name:"mcp", async run(view, tk){
    const q = view.sql(tk);
    if(!/^\s*(select|with)\s/i.test(q) || /;|\b(insert|update|delete|drop|alter|create|grant|truncate|copy)\b/i.test(q)) throw {code:"blocked_locally",message:"Query not allowed"};
    const r = await mcp.callTool(server, "execute_sql", {project_id:project, query:q}, {prio:view._prio}); const raw = parseSb(r.payload); return {raw, rows: view.post ? view.post(raw) : raw}; } };
}
/* Standalone (Vercel) mode: the same SQL runs inside the database as terminal_view(name, tk, tks),
   a read-only function that only signed-in people on allowed_users can call. Generated from VIEWS by tools/gen_views_sql.js. */
function restAdapter(url, key, token){
  return { name:"rest", async run(view, tk){
    const t = await token(); if(!t) throw {code:"signed_out",message:"Sign in to read Phoenix"};
    if(view.file){ const r=await fetch(typeof view.file==="function"?view.file(tk):view.file,{cache:"no-cache"}); if(!r.ok) throw {code:"tool_error",message:"HTTP "+r.status}; const raw=[{p:await r.json()}]; return {raw, rows: view.post ? view.post(raw) : raw}; }
    const r = await fetch(url.replace(/\/$/,"")+"/rest/v1/rpc/terminal_view", {method:"POST",
      headers:{apikey:key, Authorization:"Bearer "+t, "Content-Type":"application/json"},
      body:JSON.stringify({p_name:view._name, p_tk:view.tk?tk:null, p_tks:view.tks?tk:null})});
    const txt = await r.text(); let j=null; try{ j=JSON.parse(txt); }catch(e){}
    if(!r.ok) throw {code:r.status===401||r.status===403?"signed_out":"tool_error", message:(j&&(j.message||j.hint))||("HTTP "+r.status)};
    const raw = Array.isArray(j)?j:[]; return {raw, rows: view.post ? view.post(raw) : raw}; } };
}
function phoenixAdapter(getJSON, supaRows){
  const A = { json:n=>getJSON(n).catch(()=>null), rows:p=>supaRows(p) };
  return { name:"phoenix", async run(view, tk){ return {rows: await view.phx(A, tk)}; } };
}
/* ---------- shared copy ----------
   The owner's page (the one that can read Supabase) saves each view's raw result into the artifact's
   database under phx/…; anyone else opening the shared terminal reads that copy. Read-only for them:
   the database rules let only the owner write phx/. */
let mirror = null, sbDown = false, mirLatest = null; const lastW = {};
function mkey(k){ return "phx/"+String(k).replace(/[^A-Za-z0-9_-]/g,"_").slice(0,150); }
async function mirDb(){ if(!mirror) return null; try{ return await mirror.dbP; }catch(e){ return null; } }
async function mirRead(key){ const db=await mirDb(); if(!db) return null;
  const snap=await Promise.race([db.doc(mkey(key)).get(), new Promise((_,j)=>setTimeout(()=>j({code:"timeout"}),10000))]); if(!snap||!snap.exists) return null;
  const d=snap.data()||{}; let j=d.json||""; for(let i=1;i<(d.parts||1);i++){ const p=await db.doc(mkey(key)+"__"+i).get(); j+=p.exists?(p.data().json||""):""; }
  if(d.at&&(!mirLatest||d.at>mirLatest)) mirLatest=d.at; return {raw:JSON.parse(j), at:d.at||null}; }
async function mirWrite(key, raw){ if(!mirror||mirror.noWrite||raw===undefined) return; if(lastW[key]&&Date.now()-lastW[key]<15*60e3) return; lastW[key]=Date.now();
  const db=await mirDb(); if(!db) return; const j=JSON.stringify(raw), CH=500000, n=Math.max(1,Math.ceil(j.length/CH)); if(n>10) return;
  try{ for(let i=n-1;i>=0;i--) await db.doc(i?mkey(key)+"__"+i:mkey(key)).set(i?{json:j.slice(i*CH,(i+1)*CH)}:{json:j.slice(0,CH),parts:n,at:Date.now()}); mirLatest=Date.now(); }
  catch(e){ const m=String((e&&(e.code||e.message))||e); if(/permission|denied|forbidden|rules|unauth/i.test(m)) mirror.noWrite=true; } }

/* ---------- store + health ---------- */
const store = {}, inflight = {}, health = {}, crossChecks = [], listeners = [];
let adapter = null;
function hoursOld(v){ if(!v) return null; const t=Date.parse(String(v).replace(" UTC","Z").replace(" ","T").replace(/([+-]\d\d)$/,"$1:00")); return isFinite(t)?(Date.now()-t)/36e5:null; }
function record(key, status, detail, asof){ health[key]={key,status,detail,asof:asof||null,at:new Date()}; listeners.forEach(f=>{ try{ f(); }catch(e){} }); }
function validate(name, rows){
  const v=VIEWS[name]; if(!Array.isArray(rows)) return {status:"fail",detail:"not a list"};
  const r0=rows[0]||{};
  for(const k of (v.req||[])) if(r0[k]==null||(Array.isArray(r0[k])&&!r0[k].length)) return {status:"fail",detail:`missing ${k}`};
  if(v.maxAgeH&&v.ageOf){ const h=hoursOld(v.ageOf(rows)); if(h==null) return {status:"warn",detail:"no timestamp"}; if(h>v.maxAgeH) return {status:"warn",detail:`${Math.round(h)}h old`,asof:v.ageOf(rows)}; return {status:"ok",detail:`${Math.round(h)}h old`,asof:v.ageOf(rows)}; }
  return {status:"ok",detail:`${rows.length} row${rows.length===1?"":"s"}`};
}
async function get(name, tk, {fresh=false}={}){
  const v=VIEWS[name]; if(!v) throw {code:"blocked_locally",message:"Unknown view "+name};
  if(v.tk&&(!okTk(tk)||!tk)) throw {code:"blocked_locally",message:"Ticker not allowed"};
  if(v.tks){ if(!Array.isArray(tk)||!tk.length||tk.length>80||!tk.every(okTk)) throw {code:"blocked_locally",message:"Ticker list not allowed"}; tk=[...new Set(tk)].sort(); }
  const key = v.tk ? name+":"+tk : v.tks ? name+":"+tk.join(",") : name;
  if(!adapter&&!mirror) throw {code:"no_adapter",message:"No data connection"};
  if(!fresh&&store[key]) return store[key].rows;
  if(inflight[key]) return inflight[key];
  const ttl=CACHE_MIN[name];
  if(!fresh&&ttl){ try{ const c=JSON.parse(localStorage.getItem("pxc:"+key)||"null"); if(c&&Date.now()-c.t<ttl*60000){ store[key]={rows:c.rows,at:new Date(c.t)}; const ck=validate(name,c.rows); if(!v.tk&&!v.tks) record(name,ck.status,ck.detail+" (kept from "+Math.round((Date.now()-c.t)/60000)+" min ago)",ck.asof); return c.rows; } }catch(e){} }
  v._prio = LOW.has(name)?"low":"normal"; v._name = name;
  inflight[key] = (async()=>{
    const fromCopy = async e => { const m = await mirRead(key).catch(()=>null); if(!m) throw (e||{code:"no_copy",message:"Phoenix isn't connected here and no shared copy has been saved yet"});
        const rows = v.post ? v.post(m.raw) : m.raw; store[key]={rows,at:new Date(m.at||Date.now()),copy:true};
        if(!v.tk&&!v.tks) record(name, validate(name,rows).status==="fail"?"fail":"warn", "shared copy saved "+(m.at?new Date(m.at).toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):"earlier")); return rows; };
    if(!adapter||sbDown){ try{ return await fromCopy(); } finally{ delete inflight[key]; } }
    try{ const res = await adapter.run(v, tk), rows = res.rows;
      if(Array.isArray(rows)&&rows.some(r=>r===null||typeof r!=="object")) throw {code:"bad_rows",message:name+" came back as a list of values instead of rows"};      /* shown in Checks, never drawn as data (2 Jan 2027) */
      mirWrite(key, res.raw); if(ttl){ try{ localStorage.setItem("pxc:"+key,JSON.stringify({t:Date.now(),rows})); }catch(e){ try{ for(const k of Object.keys(localStorage)) if(k.startsWith("pxc:")) localStorage.removeItem(k); }catch(x){} } } const c = validate(name, rows); store[key]={rows,at:new Date()}; if(!v.tk&&!v.tks) record(name, c.status, c.detail, c.asof); return rows; }
    catch(e){ if(mirror&&!(e&&e.code==="blocked_locally")){ try{ const rows=await fromCopy(e); if(/not.?connected|not.?granted|not.?found|denied|unauthor|permission|no.?server|unavailable|server/i.test(String((e&&(e.code||e.message))||e))) sbDown=true; return rows; }catch(x){} }
      if(!v.tk&&!v.tks) record(name, "fail", (e&&e.message)||String(e)); throw e; }
    finally{ delete inflight[key]; }
  })();
  return inflight[key];
}
function runCrossChecks(){ for(const c of crossChecks){ try{ const r=c.fn(); if(r) record("x:"+c.id, r.status, r.detail); }catch(e){ record("x:"+c.id,"warn","check failed: "+e.message); } } }

window.PXCore = {
  VIEWS, T, MME26, okTk, parseSb,
  useMcp(mcp, server, project){ adapter = mcpAdapter(mcp, server, project); },
  usePhoenix(getJSON, supaRows){ adapter = phoenixAdapter(getJSON, supaRows); },
  useRest(url, key, token){ adapter = restAdapter(url, key, token); },
  adapterName: () => adapter ? (sbDown ? "copy" : adapter.name) : (mirror ? "copy" : null),
  useMirror(dbPromise){ mirror = {dbP: Promise.resolve(dbPromise)}; },
  mirrorInfo: () => ({on:!!mirror, reading: !adapter||sbDown, writing: !!(mirror&&!mirror.noWrite&&adapter&&!sbDown), latest: mirLatest}),
  get, clear(prefix){ for(const k of Object.keys(store)) if(!prefix||k.startsWith(prefix)) delete store[k]; },
  addCheck(id, label, fn){ crossChecks.push({id,label,fn}); },
  runCrossChecks, record,
  health: () => Object.values(health).sort((a,b)=>a.key.localeCompare(b.key)),
  onHealth(f){ listeners.push(f); }
};
})();
