// The history function as deployed, with a pretend Yahoo (its real limits: 30 days of 1m, 60 of 5m, 730 of 1h) and a pretend Supabase behind it.
// Used by history.test.mjs, which tests/test_history.py runs.
import fs from "fs"; import * as Mo from "module";
const DAY=864e5, MIN=6e4; let K0=1; export const W={now:Date.parse("2026-12-28T21:40:00Z"),files:new Map(),state:new Map(),yq:[],split:null,fail:0,cap8:false,late:0};
const RealDate=Date; class FD extends RealDate{ constructor(...a){ a.length?super(...a):super(W.now); } static now(){ return W.now; } }
const nyoff=d=>{ const y=new RealDate(d).getUTCFullYear(), sun=(m,n)=>{ const f=new RealDate(RealDate.UTC(y,m,1)); return RealDate.UTC(y,m,1+((7-f.getUTCDay())%7)+(n-1)*7); }; return d>=sun(2,2)&&d<sun(10,1)?-4:-5; };
const HOL=new Set(["2026-12-25","2026-11-26","2026-01-01","2025-12-25"]);
const iso=t=>new RealDate(t).toISOString().slice(0,10);
// one deterministic price path in minutes, so every interval agrees with every other
function sessions(a,b){ const o=[]; for(let d=Math.floor(a/DAY)*DAY; d<=b; d+=DAY){ const w=new RealDate(d).getUTCDay(); if(!w||w===6||HOL.has(iso(d))) continue; o.push({d,open:d+(9.5-nyoff(d))*36e5}); } return o; }
const px=t=>K0*px0(t), px0=t=>{ const y=(t-RealDate.UTC(2015,0,1))/(365*DAY); return (90+58*y+30*Math.sin(t/(41*DAY))+12*Math.sin(t/(7.3*DAY))+3*Math.sin(t/(.9*DAY))+1.2*Math.sin(t/(37*MIN))+.5*Math.sin(t/(7*MIN)))*(!W.split?1:t>=Date.parse(W.split.d)?1/W.split.r:W.now>Date.parse(W.split.d)+W.late*DAY?1/W.split.r:1); };
function bar(t,len){ const n=Math.min(8,Math.max(2,len)), p=[...Array(n+1)].map((_,i)=>px(t+len*MIN*i/n)); return [p[0],Math.max(...p)*1.0006,Math.min(...p)*.9994,p[n]]; }
export function yahoo(url){ const u=new URL(url), q=u.searchParams, iv=q.get("interval"), a=+q.get("period1")*1000, b=Math.min(+q.get("period2")*1000,W.now), age=W.now-a; W.yq.push(iv+" "+iso(a)+".."+iso(b)); if(W.fail>0){ W.fail--; return {status:429}; }
  const lim={"1m":[30,8.1],"5m":[60,W.cap8?8.1:61],"1h":[730,731]}[iv]; if(lim&&(age>lim[0]*DAY||b-a>lim[1]*DAY)) return {status:422};
  const T=[],O=[],H=[],L=[],C=[],V=[], add=(s,len)=>{ const [o,h,l,c]=bar(s,len); T.push(s/1000); O.push(o); H.push(h); L.push(l); C.push(c); V.push(Math.round(len*9000*(1+Math.sin(s/DAY)*.4))); };
  for(const s of sessions(a,b)){ if(iv==="1d"){ if(s.open<=W.now&&s.open>=a-DAY) add(s.open,390); continue; } const m={"1m":1,"5m":5,"1h":60}[iv]; for(let k=0;k<390;k+=m){ const t=s.open+k*MIN; if(t<a||t>b||t>W.now) continue; add(t,Math.min(m,390-k)); } if(iv!=="1h"&&s.open+390*MIN<=W.now&&s.open+390*MIN<=b&&(W.now-s.open<DAY||iso(s.d).endsWith("-24"))){ const e=s.open+390*MIN, c=+(px(e)*1.0001).toFixed(4); T.push(e/1000); O.push(c); H.push(c); L.push(c); C.push(c); V.push(0); } }
  return {status:200,j:{chart:{result:[{meta:{gmtoffset:-18000,currency:"USD",instrumentType:"EQUITY"},timestamp:T,indicators:{quote:[{open:O,high:H,low:L,close:C,volume:V}]},events:W.split&&W.now>Date.parse(W.split.d)+W.late*DAY?{splits:{x:{date:Date.parse(W.split.d+"T14:30:00Z")/1000,numerator:W.split.r,denominator:1}}}:undefined}]}}}; }
const row=t=>W.state.get(t);
const db={ storage:{from:()=>({download:async f=>W.files.has(f)?{data:new Blob([W.files.get(f)])}:{data:null,error:{message:"none"}}, upload:async(f,b)=>{ W.files.set(f,Buffer.from(b)); return {}; }})},
  from:t=>{ const q={_t:t,select(){return q;},eq(k,v){ q._k=v; if(q._u){ if(row(v)) Object.assign(row(v),q._u); return Promise.resolve({}); } return q;}, async maybeSingle(){ const r=row(q._k); return {data:r?JSON.parse(JSON.stringify(r)):null}; }, async upsert(x){ if(t==="bars_state") W.state.set(x.ticker,{...(row(x.ticker)||{have:{},splits:[]}),...JSON.parse(JSON.stringify(x))}); else W.beat=x; return {}; }, update(x){ q._u=x; return q; }, then(r){ r({count:W.state.size,data:[]}); }}; return q; },
  rpc:async(n,a)=>{ if(n==="px_bars_pick"){ const s=iso(W.now); return {data:[...W.state.values()].filter(x=>!x.done_for||x.done_for<s).slice(0,a.p_n).map(x=>({ticker:x.ticker,session:s}))}; } if(n==="px_bars_fail"){ Object.assign(row(a.p_ticker),{fails:1,err:a.p_err}); } return {data:true}; } };
let src=fs.readFileSync(new URL("../supabase/functions/history/index.ts",import.meta.url),"utf8").replace(/^import .*$/gm,"").replace(/^export /gm,"").replace("Deno.serve(","globalThis.__h=(");
src=Mo.stripTypeScriptTypes(src)+";return {enc,dec,split,merge,parse,show,update,months,live,ySym,known,tidy};";
export const F=new Function("Deno","createClient","Date","fetch",src)({env:{get:()=>"x"}},()=>db,FD,async u=>{ const r=yahoo(u); return {ok:r.status===200,status:r.status,json:async()=>r.j,body:null}; }); export const db_=db;
