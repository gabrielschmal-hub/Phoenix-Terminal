/* Phoenix Terminal: price history for the chart (29 Dec 2026). The server keeps four series per stock (supabase/functions/history: 1d from 2015, 1h, 5m and 1m,
   a day added every evening); the nine time frames are built from them here. window.PXBars:
     TF                       the time frames, in the order of the buttons
     store(call)              call(body) -> Promise of the server's answer. Then:
       .load(sym, tf)         -> Promise<bars>   the newest part, with the live bars of today
       .older(sym, tf)        -> Promise<bool>   one step further back; false when there is nothing older
       .refresh(sym, tf)      -> Promise<bars>   today's bars again
       .bars(sym, tf, patch)  what is loaded, as bars of that time frame. patch(dailyBars) may add the last price first
       .more(sym, tf)         whether older months are waiting */
(function(){
"use strict";
const MIN=6e4, DAY=864e5;
const TF={"1m":{base:"1m",min:1},"5m":{base:"5m",min:5},"15m":{base:"5m",min:15},"30m":{base:"5m",min:30},"1h":{base:"1h",min:60},"4h":{base:"1h",min:240},"1D":{base:"1d"},"1W":{base:"1d",cal:"w"},"1M":{base:"1d",cal:"m"}};
const STEP={"1m":1,"5m":3,"1h":0,"1d":0};                                    // months fetched at a time when the chart is dragged back

function dec(p){ let t=0, pc=0; const s=p.s; return p.t.map((d,i)=>{ t+=d; const o=pc+p.o[i], c=pc+p.c[i], h=Math.max(o,c)+p.h[i], l=Math.min(o,c)-p.l[i]; pc=c; return {t:t*MIN,o:o/s,h:h/s,l:l/s,c:c/s,v:p.v[i]*100}; }); }
/* two sorted runs of bars; where both have the same bar the second one counts */
function merge(a,b){ if(!b.length) return a; if(!a.length) return b; if(b[0].t>a[a.length-1].t) return a.concat(b); if(a[0].t>b[b.length-1].t) return b.concat(a); const m=new Map(a.map(x=>[x.t,x])); for(const x of b) m.set(x.t,x); return [...m.values()].sort((x,y)=>x.t-y.t); }
/* the start of the bar a price belongs to: weeks start on Monday, months on the 1st, and four hours count from the opening bell */
function agg(b,tf){ const T=TF[tf]; if(!T||tf==="1D"||T.min===1||tf==="5m"||tf==="1h") return b; const out=[]; let cur=null, key=null, day=-1, first=0;
  for(const x of b){ let k; if(T.cal==="w"){ const d=Math.floor(x.t/DAY); k=(d-(d+3)%7)*DAY+21*36e5; } else if(T.cal==="m"){ const d=new Date(x.t); k=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1,21); } else if(T.min===240){ const d=Math.floor(x.t/DAY); if(d!==day){ day=d; first=x.t; } k=first+Math.floor((x.t-first)/(240*MIN))*240*MIN; } else k=Math.floor(x.t/(T.min*MIN))*T.min*MIN;
    if(k!==key){ key=k; cur={t:k,o:x.o,h:x.h,l:x.l,c:x.c,v:x.v}; out.push(cur); } else { if(x.h>cur.h) cur.h=x.h; if(x.l<cur.l) cur.l=x.l; cur.c=x.c; cur.v+=x.v; } }
  return out; }

function store(call){ const M=new Map(), key=(s,b)=>s+"|"+b;
  const get=(sym,tf)=>M.get(key(sym,TF[tf].base));
  const take=(e,j)=>{ e.have=j.have||e.have; for(const p of j.packs||[]){ e.b=merge(e.b,dec(p)); if(p.m!=="all") e.got.add(p.m); } if(j.tail) e.b=merge(e.b,dec(j.tail)); e.n++; };
  function load(sym,tf){ const base=TF[tf].base, k=key(sym,base), hit=M.get(k); if(hit){ M.delete(k); M.set(k,hit); return hit.p.then(()=>bars(sym,tf)); }
    const e={b:[],have:[],got:new Set(),n:0,at:Date.now(),wait:null}; e.p=call({symbol:sym,base}).then(j=>{ if(!j||!j.packs||!j.packs.length) throw Object.assign(new Error((j&&j.error)||"no prices"),{code:"no_bars"}); take(e,j); e.at=Date.now(); });
    M.set(k,e); e.p.catch(()=>{ if(M.get(k)===e) M.delete(k); }); while(M.size>14) M.delete(M.keys().next().value); return e.p.then(()=>bars(sym,tf)); }
  const left=e=>e?e.have.filter(m=>!e.got.has(m)&&m!=="all"):[];
  function older(sym,tf){ const e=get(sym,tf); if(!e||e.wait) return e&&e.wait?e.wait:Promise.resolve(false); const L=left(e), want=L.slice(-(STEP[TF[tf].base]*(TF[tf].min>=30?2:1)||1)); if(!L.length) return Promise.resolve(false);
    return e.wait=call({symbol:sym,base:TF[tf].base,months:want}).then(j=>{ take(e,j); for(const m of want) e.got.add(m); return true; }).catch(()=>{ e.err=Date.now(); return false; }).finally(()=>{ e.wait=null; }); }
  function refresh(sym,tf){ const e=get(sym,tf); if(!e) return load(sym,tf); if(Date.now()-e.at<45e3) return Promise.resolve(bars(sym,tf)); e.at=Date.now(); return call({symbol:sym,base:TF[tf].base}).then(j=>{ if(j&&j.packs) take(e,j); return bars(sym,tf); }); }
  function bars(sym,tf,patch){ const e=get(sym,tf); if(!e) return []; const b=patch&&TF[tf].base==="1d"?patch(e.b.slice()):e.b; return tf==="1D"||b!==e.b?agg(b,tf):(e.c&&e.c.tf===tf&&e.c.n===e.n?e.c.v:(e.c={tf,n:e.n,v:agg(b,tf)}).v); }
  return {load,older,refresh,bars,more:(s,tf)=>{ const e=get(s,tf); return !!e&&left(e).length>0&&!(e.err&&Date.now()-e.err<15e3); },busy:(s,tf)=>{ const e=get(s,tf); return !!(e&&e.wait); }}; }

window.PXBars={TF,store,agg,merge,dec};
})();
