/* Phoenix Terminal chart engine — canvas candlesticks, pan/zoom/pinch, crosshair,
   indicators, drawing tools (saved per symbol), Phoenix levels and trade marks.
   No external library. Exposes window.PXChart(container). */
(function(){
"use strict";
const FIB=[0,0.236,0.382,0.5,0.618,0.786,1];
const css=(el,n)=>getComputedStyle(el).getPropertyValue(n).trim()||"#888";
const fmt=(v,d)=>v==null||!isFinite(v)?"--":Number(v).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});

/* ---------- indicators ---------- */
function sma(c,n){const o=new Array(c.length).fill(null);let s=0;for(let i=0;i<c.length;i++){s+=c[i];if(i>=n)s-=c[i-n];if(i>=n-1)o[i]=s/n;}return o;}
function ema(c,n){const o=new Array(c.length).fill(null),k=2/(n+1);let e=null;for(let i=0;i<c.length;i++){if(i===n-1){let s=0;for(let j=0;j<n;j++)s+=c[j];e=s/n;}else if(i>=n)e=c[i]*k+e*(1-k);o[i]=e;}return o;}
function boll(c,n,m){const mid=sma(c,n),up=[],lo=[];for(let i=0;i<c.length;i++){if(mid[i]==null){up.push(null);lo.push(null);continue;}let v=0;for(let j=i-n+1;j<=i;j++)v+=(c[j]-mid[i])**2;const sd=Math.sqrt(v/n);up.push(mid[i]+m*sd);lo.push(mid[i]-m*sd);}return{mid,up,lo};}
function rsi(c,n){const o=new Array(c.length).fill(null);let g=0,l=0;for(let i=1;i<c.length;i++){const d=c[i]-c[i-1];if(i<=n){g+=Math.max(d,0);l+=Math.max(-d,0);if(i===n){g/=n;l/=n;o[i]=l===0?100:100-100/(1+g/l);}}else{g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n;o[i]=l===0?100:100-100/(1+g/l);}}return o;}
function vwap(b){const o=[];let pv=0,v=0,day="";for(const x of b){const d=new Date(x.t).toISOString().slice(0,10);if(d!==day){day=d;pv=0;v=0;}const tp=(x.h+x.l+x.c)/3;pv+=tp*(x.v||0);v+=(x.v||0);o.push(v>0?pv/v:null);}return o;}
function atrWilder(b,n){if(b.length<n+1)return null;let a=0;for(let i=1;i<=n;i++)a+=Math.max(b[i].h-b[i].l,Math.abs(b[i].h-b[i-1].c),Math.abs(b[i].l-b[i-1].c));a/=n;for(let i=n+1;i<b.length;i++){const tr=Math.max(b[i].h-b[i].l,Math.abs(b[i].h-b[i-1].c),Math.abs(b[i].l-b[i-1].c));a=(a*(n-1)+tr)/n;}return a;}

window.PXIndicators={sma,ema,boll,rsi,vwap,atrWilder};

window.PXChart=function(wrap){
  const cv=document.createElement("canvas"); cv.className="pxc"; cv.tabIndex=0; cv.setAttribute("aria-label","Price chart");
  cv.style.cssText="position:absolute;inset:0;width:100%;height:100%;touch-action:none;outline:none;cursor:crosshair";
  wrap.appendChild(cv);
  const ctx=cv.getContext("2d");
  const textBox=document.createElement("input"); textBox.type="text"; textBox.placeholder="Note, then Enter";
  textBox.style.cssText="position:absolute;display:none;z-index:3;width:200px";
  wrap.appendChild(textBox);
  const st={bars:[],sym:"",tf:"",start:0,n:120,tool:"cursor",color:"#D37736",drawings:[],sel:-1,pending:null,hover:null,
    gex:null,
    ind:{vp:true,gexbars:true,sma20:true,sma50:true,sma200:false,ema21:false,bb:false,vwap:false,vol:true,rsi:false,levels:true,trades:true},
    magnet:true,levels:[],marks:[],zones:[],opts:[],cache:{},W:0,H:0,dpr:1,drag:null,pointers:new Map(),pinch:null,onChange:null,yMode:"auto",yLo:0,yHi:1};
  const L={l:6,r:66,t:8,b:22};

  /* ---------- persistence ---------- */
  const key=()=>"pxt_draw_"+st.sym;
  function load(){ try{ st.drawings=JSON.parse(localStorage.getItem(key())||"[]"); }catch(e){ st.drawings=[]; } st.sel=-1; }
  function save(){ try{ localStorage.setItem(key(),JSON.stringify(st.drawings)); }catch(e){} st.onChange&&st.onChange(); }

  /* ---------- geometry ---------- */
  const mainH=()=>st.ind.rsi?Math.round((st.H-L.b)*0.76):st.H-L.b;
  const plotW=()=>st.W-L.l-L.r;
  const bw=()=>plotW()/st.n;
  const xOf=i=>L.l+(i-st.start+0.5)*bw();
  const iOf=x=>st.start+(x-L.l)/bw()-0.5;
  function avgDt(){ const b=st.bars; if(b.length<2) return 864e5; return (b[b.length-1].t-b[0].t)/(b.length-1); }
  function tIdx(t){ const b=st.bars; if(!b.length) return 0; if(t<=b[0].t) return (t-b[0].t)/avgDt(); const n=b.length-1; if(t>=b[n].t) return n+(t-b[n].t)/avgDt();
    let lo=0,hi=n; while(hi-lo>1){ const m=(lo+hi)>>1; b[m].t<=t?lo=m:hi=m; } return lo+(t-b[lo].t)/((b[hi].t-b[lo].t)||1); }
  function iTime(i){ const b=st.bars; if(!b.length) return Date.now(); if(i<=0) return b[0].t+i*avgDt(); const n=b.length-1; if(i>=n) return b[n].t+(i-n)*avgDt();
    const f=Math.floor(i); return b[f].t+(i-f)*(b[f+1].t-b[f].t); }
  function range(){
    if(st.yMode==="manual") return [st.yLo,st.yHi];
    const a=Math.max(0,Math.floor(st.start)),z=Math.min(st.bars.length-1,Math.ceil(st.start+st.n));
    let lo=Infinity,hi=-Infinity; for(let i=a;i<=z;i++){ const x=st.bars[i]; if(!x) continue; lo=Math.min(lo,x.l); hi=Math.max(hi,x.h); }
    if(!isFinite(lo)){ lo=0; hi=1; }
    const lc=st.bars[st.bars.length-1]?.c; if(lc){ const near=[...(st.ind.opts?st.opts.flatMap(o=>[...(o.be||[]),o.lo,o.hi]):[]),...(st.ind.levels?st.levels.map(x=>x.p):[]),...(st.ind.trades?st.marks.filter(m=>m.kind==="line").map(m=>m.p):[])].filter(v=>isFinite(v)&&Math.abs(v/lc-1)<0.15); for(const v of near){ lo=Math.min(lo,v); hi=Math.max(hi,v); } }
    const p=(hi-lo)*0.07||hi*0.02||1; return [lo-p,hi+p];
  }
  let R=[0,1];
  const yOf=p=>L.t+(R[1]-p)/(R[1]-R[0])*(mainH()-L.t);
  const pOf=y=>R[1]-(y-L.t)/(mainH()-L.t)*(R[1]-R[0]);
  const dec=()=>{ const v=R[1]; return v>=1000?1:v>=10?2:3; };

  function snap(i,p){
    if(!st.magnet) return {t:iTime(i),p};
    const k=Math.round(i), b=st.bars[k]; if(!b) return {t:iTime(i),p};
    const cand=[b.o,b.h,b.l,b.c]; let best=p,bd=Infinity; for(const c of cand){ const d=Math.abs(yOf(c)-yOf(p)); if(d<bd){ bd=d; best=c; } }
    return {t:b.t,p:bd<14?best:p};
  }

  /* ---------- drawing ---------- */
  function line(x1,y1,x2,y2,c,w,dash){ ctx.beginPath(); ctx.strokeStyle=c; ctx.lineWidth=w||1; ctx.setLineDash(dash||[]); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); ctx.setLineDash([]); }
  function label(txt,x,y,bg,fg,align){ ctx.font="11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; const w=ctx.measureText(txt).width+8; const lx=align==="right"?x-w:x; ctx.fillStyle=bg; ctx.fillRect(lx,y-8,w,16); ctx.fillStyle=fg; ctx.fillText(txt,lx+4,y+4); }
  function axisTag(p,txt,bg){ const y=yOf(p); if(y<L.t||y>mainH()) return; label(txt||fmt(p,dec()),st.W-L.r+2,y,bg,"#fff"); }
  /* labels that would sit on top of each other are spread apart; one too far from its line is dropped */
  function spread(items,gap,top,bot,maxOff){ items=items.filter(o=>o.y>=top-2&&o.y<=bot+2).map(o=>({...o,y0:o.y})).sort((a,b)=>a.y-b.y||(b.pr||0)-(a.pr||0));
    for(let i=1;i<items.length;i++) if(items[i].y<items[i-1].y+gap) items[i].y=items[i-1].y+gap;
    for(let i=items.length-1;i>=0;i--){ const lim=i===items.length-1?bot:items[i+1].y-gap; if(items[i].y>lim) items[i].y=lim; }
    for(let i=1;i<items.length;i++) if(items[i].y<items[i-1].y+gap) items[i].hide=true;
    return items.filter(o=>!o.hide&&(maxOff==null||Math.abs(o.y-o.y0)<=maxOff)); }

  /* GEX by strike: a panel right of the price axis, on the same price scale as the candles */
  const gexW=()=>st.gex&&st.ind.gexbars&&st.gex.rows&&st.gex.rows.length?Math.round(st.W<600?Math.max(64,st.W*0.17):Math.max(150,Math.min(280,st.W*0.24))):0;
  function gexBins(){ const g=st.gex; if(!g||!g.rows||!g.rows.length) return null;
    const ks=g.rows.map(r=>r.K).sort((a,b)=>a-b), d=ks.slice(1).map((k,i)=>+(k-ks[i]).toFixed(4)).filter(x=>x>0).sort((a,b)=>a-b), stp=d.length?d[Math.floor(d.length/2)]:1;
    const px=Math.abs(yOf(R[0])-yOf(R[0]+stp)), f=px>=9?1:Math.ceil(9/Math.max(px,0.01)); const bin=stp*f;
    const by={}; for(const r of g.rows){ if(r.K<R[0]-bin||r.K>R[1]+bin) continue; const k=Math.round(r.K/bin); const o=by[k]=by[k]||{K:k*bin,c:0,p:0,n:0}; o.c+=r.c; o.p+=r.p; o.n++; }
    return {bin,f,rows:Object.values(by).sort((a,b)=>a.K-b.K)}; }
  function drawGexPanel(C){
    const gw=gexW(); if(!gw) return; const g=st.gex, W=st.W, x0=W-gw, mh=mainH(), net=g.mode!=="gross";
    ctx.fillStyle=C.bg; ctx.fillRect(x0,0,gw,st.H); line(x0+.5,L.t,x0+.5,mh,C.line,1);
    const gb=gexBins(), rows=gb?gb.rows.filter(r=>r.K>=R[0]&&r.K<=R[1]):[]; const val=r=>net?(r.c+r.p):Math.max(r.c,-r.p);
    const mx=Math.max(1e-9,...rows.map(r=>net?Math.abs(r.c+r.p):Math.max(r.c,-r.p)));
    const bh=Math.max(3,Math.min(16,Math.abs(yOf(R[0])-yOf(R[0]+(gb?gb.bin:1)))*0.8));
    const cx=net?x0+gw/2:x0+gw/2, half=gw/2-6;
    ctx.save(); ctx.beginPath(); ctx.rect(x0,L.t,gw,mh-L.t); ctx.clip();
    line(cx,L.t,cx,mh,C.line,1);
    for(const r of rows){ const y=yOf(r.K);
      if(net){ const v=r.c+r.p, len=Math.abs(v)/mx*half; ctx.fillStyle=v>=0?C.up:C.dn; ctx.globalAlpha=.85; ctx.fillRect(v>=0?cx:cx-len,y-bh/2,len,bh); }
      else { const lc=r.c/mx*half, lp=-r.p/mx*half; ctx.globalAlpha=.85; ctx.fillStyle=C.up; ctx.fillRect(cx,y-bh/2,lc,bh); ctx.fillStyle=C.dn; ctx.fillRect(cx-lp,y-bh/2,lp,bh); } }
    ctx.globalAlpha=1;
    if(g.flip!=null&&g.flip>=R[0]&&g.flip<=R[1]){ const y=yOf(g.flip); line(x0,y,W,y,C.gold,1.2,[5,3]); }
    if(g.spot){ const y=yOf(g.spot); line(x0,y,W,y,C.ink,1,[2,3]); }
    // the three biggest strikes get their price
    ctx.font="10.5px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif";
    for(const r of [...rows].sort((a,b)=>val(b)-val(a)).slice(0,3)){ const y=yOf(r.K), v=net?r.c+r.p:r.c+r.p; const t=fmt(r.K,r.K>=100?0:1); const tw=ctx.measureText(t).width; ctx.globalAlpha=.85; ctx.fillStyle=C.bg; ctx.fillRect(x0+2,y-6,tw+6,12); ctx.globalAlpha=1; ctx.fillStyle=v>=0?C.up:C.dn; ctx.fillText(t,x0+5,y+4); }
    ctx.restore();
    // header and footer, on a soft background so bars never run under the text
    ctx.globalAlpha=.88; ctx.fillStyle=C.bg; ctx.fillRect(x0+1,L.t,gw-1,gw<110?18:g.total!=null?44:31); ctx.fillRect(x0+1,mh-18,gw-1,18); ctx.globalAlpha=1;
    ctx.font="600 11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; ctx.fillStyle=C.ink; ctx.fillText(gw<110?"GEX":net?"Net GEX":"GEX  puts | calls",x0+5,L.t+12);
    if(g.regime){ const t=g.regime==="pos"?"+γ":"−γ"; ctx.font="700 12px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; const tw=ctx.measureText(t).width; ctx.fillStyle=g.regime==="pos"?C.up:C.dn; ctx.fillText(t,W-tw-6,L.t+12); }
    ctx.font="10.5px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; ctx.fillStyle=C.fade; if(gw>=110) ctx.fillText((String(g.label||"")+(gb&&gb.f>1?" · rows of "+fmt(gb.bin,gb.bin<1?2:gb.bin<10?1:0):"")).slice(0,Math.floor(gw/6.4)),x0+5,L.t+25);
    if(g.total!=null&&gw>=110){ ctx.fillStyle=g.total>=0?C.up:C.dn; ctx.fillText((g.total>=0?"+":"−")+"$"+fmt(Math.abs(g.total),Math.abs(g.total)>=100?0:1)+"M /1%",x0+5,L.t+38); }
    ctx.fillStyle=C.fade; const ft=gw<110?"":net?"green call-heavy · red put-heavy":"◀ puts · calls ▶"; ctx.fillText(ft,x0+5,mh-6);
  }
  function draw(){
    const W=st.W,H=st.H; if(!W||!H) return; L.r=66+gexW();
    ctx.setTransform(st.dpr,0,0,st.dpr,0,0); ctx.clearRect(0,0,W,H);
    const C={bg:css(wrap,"--card"),line:css(wrap,"--line"),ink:css(wrap,"--ink"),fade:css(wrap,"--inkFade"),up:css(wrap,"--green"),dn:css(wrap,"--red"),gold:css(wrap,"--gold"),light:css(wrap,"--inkLight")};
    ctx.fillStyle=C.bg; ctx.fillRect(0,0,W,H);
    const b=st.bars; if(!b.length){ ctx.fillStyle=C.fade; ctx.font="13px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; ctx.fillText(st.msg||"Loading…",20,40); return; }
    R=range(); const mh=mainH(), w=bw();
    // grid + price axis
    ctx.font="11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; const steps=Math.max(3,Math.floor(mh/60)), span=R[1]-R[0];
    const raw=span/steps, mag=10**Math.floor(Math.log10(raw)), nice=[1,2,2.5,5,10].map(m=>m*mag).find(m=>m>=raw)||raw;
    const GL=[]; for(let p=Math.ceil(R[0]/nice)*nice;p<=R[1];p+=nice){ const y=yOf(p); line(L.l,y,W-L.r,y,C.line,1); GL.push({y,t:fmt(p,dec())}); }
    // time axis
    const a=Math.max(0,Math.floor(st.start)), z=Math.min(b.length-1,Math.ceil(st.start+st.n));
    const every=Math.max(1,Math.round(90/w)); const intra=avgDt()<864e5*0.9;
    for(let i=a;i<=z;i++){ if(i%every) continue; const x=xOf(i); line(x,L.t,x,mh,C.line,1); const d=new Date(b[i].t);
      const t=intra?d.toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"America/New_York"}):d.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"2-digit",timeZone:"UTC"});
      ctx.fillStyle=C.fade; ctx.fillText(t,Math.min(x-20,W-L.r-90),H-6); }
    ctx.save(); ctx.beginPath(); ctx.rect(L.l,0,W-L.l-L.r,mh); ctx.clip();
    // volume profile: shares traded at each price over the bars on screen, at the right edge of the candles.
    // Rows use the option strike spacing when GEX is shown, so each row lines up with a GEX strike.
    if(st.ind.vp){ const gb=st.ind.gexbars?gexBins():null;
      let step=gb?gb.bin:null;
      const span=R[1]-R[0]; if(!step||span/step>90||span/step<12){ const raw=span/45, mg=10**Math.floor(Math.log10(raw)); step=[1,2,2.5,5,10].map(m=>m*mg).find(m=>m>=raw)||raw; }
      const vp={}, base=Math.floor(R[0]/step);
      for(let i=Math.max(0,a);i<=Math.min(z,b.length-1);i++){ const x=b[i], v=x.v||0; if(!v||!(x.h>=x.l)) continue;
        const k0=Math.round(x.l/step), k1=Math.round(x.h/step), n=k1-k0+1; for(let k=k0;k<=k1;k++) vp[k]=(vp[k]||0)+v/n; }
      const ks=Object.keys(vp).map(Number).filter(k=>k>=base-1&&k*step<=R[1]+step); const mx=Math.max(0,...ks.map(k=>vp[k]));
      if(mx>0){ const maxW=Math.min(220,(W-L.l-L.r)*0.24), xr=W-L.r, poc=ks.reduce((p,k)=>vp[k]>vp[p]?k:p,ks[0]);
        const hpx=Math.max(1.5,Math.abs(yOf(0)-yOf(step))*0.82);
        for(const k of ks){ const y=yOf(k*step), wv=vp[k]/mx*maxW; ctx.globalAlpha=k===poc?0.55:0.28; ctx.fillStyle=k===poc?C.gold:C.light||C.fade; ctx.fillRect(xr-wv,y-hpx/2,wv,hpx); }
        ctx.globalAlpha=1; st._poc=poc*step; } else st._poc=null; }
    // volume
    if(st.ind.vol){ let mv=0; for(let i=a;i<=z;i++) mv=Math.max(mv,b[i].v||0); if(mv>0) for(let i=a;i<=z;i++){ const h=(b[i].v||0)/mv*mh*0.18; ctx.fillStyle=b[i].c>=b[i].o?C.up:C.dn; ctx.globalAlpha=0.22; ctx.fillRect(xOf(i)-w*0.35,mh-h,Math.max(1,w*0.7),h); } ctx.globalAlpha=1; }
    // indicators
    const c=b.map(x=>x.c), sc=st.cache; const cached=(k,f)=>sc[k]||(sc[k]=f());
    const path=(arr,col,wd,dash)=>{ ctx.beginPath(); let on=false; for(let i=a;i<=z;i++){ const v=arr[i]; if(v==null){on=false;continue;} const x=xOf(i),y=yOf(v); on?ctx.lineTo(x,y):ctx.moveTo(x,y); on=true; } ctx.strokeStyle=col; ctx.lineWidth=wd||1.3; ctx.setLineDash(dash||[]); ctx.stroke(); ctx.setLineDash([]); };
    if(st.ind.bb){ const bb=cached("bb",()=>boll(c,20,2)); path(bb.up,C.light,1,[3,3]); path(bb.lo,C.light,1,[3,3]); path(bb.mid,C.light,1); }
    if(st.ind.sma20) path(cached("s20",()=>sma(c,20)),"#4FA3E0");
    if(st.ind.sma50) path(cached("s50",()=>sma(c,50)),C.gold);
    if(st.ind.sma200) path(cached("s200",()=>sma(c,200)),"#B07CE8");
    if(st.ind.ema21) path(cached("e21",()=>ema(c,21)),"#3FBFB0");
    if(st.ind.vwap&&intra) path(cached("vw",()=>vwap(b)),"#E0C04F",1.6);
    // planned-trade zones (order ticket): shaded from ~25 bars back to the right edge
    if(st.zones.length){ const x0=xOf(Math.max(a,b.length-26)); for(const zn of st.zones){ const y1=yOf(zn.p1), y2=yOf(zn.p2), top=Math.max(L.t,Math.min(y1,y2)), bot=Math.min(mh,Math.max(y1,y2)); if(bot>top){ ctx.fillStyle=zn.c; ctx.fillRect(x0,top,W-L.r-x0,bot-top); } } }
    // option trades (Phoenix): max-profit zone from today to expiry, break-evens dashed, expiry marked
    st._optTags=[]; const titleYs=[];
    if(st.ind.opts&&st.opts.length){ const n=b.length-1, xNow=xOf(n)+w*0.6;
      for(const o of st.opts){ const x1=Math.min(W-L.r-2,xOf(tIdx(o.expT))); const oi=o.openT?tIdx(o.openT):null, x0=oi!=null&&oi<=n?Math.max(L.l,xOf(oi)-w*0.5):xNow; if(x1<=x0) continue; const g=o.c||"63,191,119";
        const yA=o.hi==null||!isFinite(o.hi)?L.t:Math.max(L.t,yOf(o.hi)), yB=o.lo==null||!isFinite(o.lo)?mh:Math.min(mh,yOf(o.lo));
        if(yB>yA){ ctx.fillStyle=`rgba(${g},.08)`; ctx.fillRect(x0,yA,x1-x0,yB-yA); ctx.strokeStyle=`rgba(${g},.4)`; ctx.lineWidth=1; ctx.setLineDash([]); ctx.strokeRect(x0+.5,yA+.5,x1-x0-1,yB-yA-1); }
        for(const be of (o.be||[])){ const y=yOf(be); if(y<L.t||y>mh) continue; line(x0,y,x1,y,`rgba(${g},.9)`,1.2,[5,4]); st._optTags.push({p:be,txt:"BE "+fmt(be,dec()),bg:`rgba(${g},.95)`}); }
        const offR=xOf(tIdx(o.expT))>W-L.r-2; if(!offR) line(x1,L.t,x1,mh,C.fade,1,[4,4]); const dl=new Date(o.expT).toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"});
        ctx.font="11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; if(!offR&&(st.W>=600||x1-x0>60)) label("Exp "+dl,Math.max(x0,x1-ctx.measureText("Exp "+dl).width-10),mh-12,C.ink,C.bg);
        if(oi!=null&&oi<=n){ line(x0,yA,x0,yB,`rgba(${g},.9)`,2); }
        if(o.title&&yB>yA&&st.W>=600){ ctx.font="11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; let t=o.title; const room=x1-x0-10; while(t.length>4&&ctx.measureText(t).width>room) t=t.slice(0,-2); if(t!==o.title) t=t.replace(/.$/,"…");
          let ty=yB-yA>34?Math.max(yA+12,L.t+30):Math.max(L.t+30,yA-10); while(titleYs.some(v=>Math.abs(v-ty)<13)) ty+=14; titleYs.push(ty); ctx.fillStyle=`rgba(${g},1)`; ctx.fillText(t,x0+5,ty+4); } } }
    // candles
    for(let i=a;i<=z;i++){ const x=xOf(i), k=b[i], up=k.c>=k.o, col=up?C.up:C.dn; line(x,yOf(k.h),x,yOf(k.l),col,1); const y1=yOf(Math.max(k.o,k.c)), y2=yOf(Math.min(k.o,k.c)); ctx.fillStyle=col; ctx.fillRect(x-w*0.36,y1,Math.max(1,w*0.72),Math.max(1,y2-y1)); }
    // Phoenix levels
    const LL=[];
    if(st.ind.levels) for(const lv of st.levels){ const y=yOf(lv.p); if(y<L.t||y>mh) continue; line(L.l,y,W-L.r,y,lv.c,lv.w||1.2,lv.dash); if(lv.label) LL.push({y:y-9<L.t+26?y+11:y-9,x:L.l+4,txt:lv.label,c:lv.c,pr:lv.w||1}); }
    // trade marks
    if(st.ind.trades) for(const m of st.marks){
      const i=tIdx(m.t), x=xOf(i);
      if(m.kind==="line"){ const x0=Math.max(L.l,x), y=yOf(m.p); if(y>=L.t&&y<=mh){ line(x0,y,W-L.r,y,m.c,1.4,m.dash); if(m.label) LL.push({y:y-9<L.t+26?y+11:y-9,x:x0+4,txt:m.label,c:m.c,pr:3}); } continue; }
      const y=yOf(m.p); if(x<L.l||x>W-L.r) continue;
      ctx.fillStyle=m.c; ctx.beginPath(); if(m.kind==="buy"){ ctx.moveTo(x,y+4); ctx.lineTo(x-7,y+16); ctx.lineTo(x+7,y+16); } else { ctx.moveTo(x,y-4); ctx.lineTo(x-7,y-16); ctx.lineTo(x+7,y-16); } ctx.closePath(); ctx.fill();
      label(m.label,x+9,m.kind==="buy"?y+12:y-12,"rgba(0,0,0,.55)","#fff");
    }
    // left-hand line labels, spread so they never overlap; each sits on a soft background
    for(const g of [LL.filter(o=>o.x<=L.l+6),LL.filter(o=>o.x>L.l+6)]) for(const o of spread(g,14,L.t+8,mh-8,46)){ ctx.font="11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; const tw=ctx.measureText(o.txt).width+8; ctx.globalAlpha=.82; ctx.fillStyle=C.bg; ctx.fillRect(o.x,o.y-8,tw,15); ctx.globalAlpha=1; ctx.fillStyle=o.c; ctx.fillText(o.txt,o.x+4,o.y+3); }
    // user drawings
    st.drawings.forEach((d,ix)=>drawShape(d,ix===st.sel,C));
    if(st.pending&&st.hover) drawShape({...st.pending,b:st.hover.pt},true,C,true);
    ctx.restore();
    // axis tags
    const last=b[b.length-1], AT=[];
    if(st.ind.levels) for(const lv of st.levels) AT.push({y:yOf(lv.p),txt:fmt(lv.p,dec()),bg:lv.c,pr:1});
    for(const t of (st._optTags||[])) AT.push({y:yOf(t.p),txt:t.txt,bg:t.bg,pr:2});
    AT.push({y:yOf(last.c),txt:fmt(last.c,dec()),bg:last.c>=last.o?C.up:C.dn,pr:9});
    const ATs=spread(AT,17,L.t+8,mh-8); ctx.font="11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; ctx.fillStyle=C.fade;
    for(const g of GL) if(!ATs.some(o=>Math.abs(o.y-g.y)<14)) ctx.fillText(g.t,W-L.r+6,g.y+4);
    for(const o of ATs) label(o.txt,st.W-L.r+2,o.y,o.bg,"#fff");
    drawGexPanel(C);
    // RSI pane
    if(st.ind.rsi){ const top=mh+6, bot=H-L.b, ry=v=>top+(100-v)/100*(bot-top); line(L.l,top-3,W-L.r,top-3,C.line,1);
      for(const v of [30,70]){ line(L.l,ry(v),W-L.r,ry(v),C.line,1,[3,3]); ctx.fillStyle=C.fade; ctx.fillText(String(v),W-L.r+6,ry(v)+4); }
      const r=cached("rsi",()=>rsi(c,14)); ctx.save(); ctx.beginPath(); ctx.rect(L.l,top,W-L.l-L.r,bot-top); ctx.clip(); ctx.beginPath(); let on=false; for(let i=a;i<=z;i++){ if(r[i]==null) continue; const x=xOf(i),y=ry(r[i]); on?ctx.lineTo(x,y):ctx.moveTo(x,y); on=true; } ctx.strokeStyle="#B07CE8"; ctx.lineWidth=1.3; ctx.stroke(); ctx.restore();
      const lr=r[Math.min(z,b.length-1)]; ctx.fillStyle=C.fade; ctx.fillText("RSI 14 "+fmt(lr,1),L.l+4,top+12); }
    // crosshair + legend
    const hv=st.hover, hi=hv?Math.round(hv.i):b.length-1, k=b[Math.max(0,Math.min(b.length-1,hi))];
    if(hv&&hv.x>=L.l&&hv.x<=W-L.r){ line(hv.x,L.t,hv.x,H-L.b,C.fade,1,[4,4]); if(hv.y<mh){ line(L.l,hv.y,W-L.r,hv.y,C.fade,1,[4,4]); label(fmt(pOf(hv.y),dec()),W-L.r+2,hv.y,C.ink,C.bg); } }
    if(k){ const prev=b[Math.max(0,b.indexOf(k)-1)], ch=(k.c/prev.c-1)*100; ctx.font="12px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; ctx.fillStyle=C.ink;
      const d=new Date(k.t), ds=intra?d.toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"America/New_York"})+" NY":d.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
      const room=W-L.r-L.l-14, pc=`${ch>=0?"+":""}${fmt(ch,2)}%`; let txt=`${st.sym} ${st.tf}  ${ds}  O ${fmt(k.o,dec())} H ${fmt(k.h,dec())} L ${fmt(k.l,dec())} C ${fmt(k.c,dec())}  ${pc}`;
      if(ctx.measureText(txt).width>room) txt=`${st.sym} ${st.tf}  ${ds}  C ${fmt(k.c,dec())}  ${pc}`; if(ctx.measureText(txt).width>room) txt=`C ${fmt(k.c,dec())}  ${pc}`;
      ctx.fillStyle=C.bg; ctx.globalAlpha=.8; ctx.fillRect(L.l,L.t,Math.min(W-L.r-L.l,ctx.measureText(txt).width+10),18); ctx.globalAlpha=1; ctx.fillStyle=ch>=0?C.up:C.dn; ctx.fillText(txt,L.l+4,L.t+13); }
  }

  function drawShape(d,sel,C,ghost){
    const col=d.c||st.color, A=d.a&&{x:xOf(tIdx(d.a.t)),y:yOf(d.a.p)}, B=d.b&&{x:xOf(tIdx(d.b.t)),y:yOf(d.b.p)};
    ctx.globalAlpha=ghost?0.7:1;
    if(d.type==="hline"){ line(L.l,A.y,st.W-L.r,A.y,col,1.5); label(fmt(d.a.p,dec()),st.W-L.r-70,A.y-10,"rgba(0,0,0,0)",col); }
    else if(d.type==="trend"||d.type==="ray"){ if(!B){ctx.globalAlpha=1;return;} let x2=B.x,y2=B.y; if(d.type==="ray"&&B.x!==A.x){ const m=(B.y-A.y)/(B.x-A.x), dir=B.x>A.x?1:-1; x2=dir>0?st.W:0; y2=A.y+m*(x2-A.x); } line(A.x,A.y,x2,y2,col,1.8); }
    else if(d.type==="rect"&&B){ ctx.fillStyle=col; ctx.globalAlpha=(ghost?0.7:1)*0.14; ctx.fillRect(Math.min(A.x,B.x),Math.min(A.y,B.y),Math.abs(B.x-A.x),Math.abs(B.y-A.y)); ctx.globalAlpha=ghost?0.7:1; ctx.strokeStyle=col; ctx.lineWidth=1.4; ctx.strokeRect(Math.min(A.x,B.x),Math.min(A.y,B.y),Math.abs(B.x-A.x),Math.abs(B.y-A.y)); }
    else if(d.type==="fib"&&B){ const x1=Math.min(A.x,B.x), x2=Math.max(A.x,B.x,st.W-L.r); for(const f of FIB){ const p=d.b.p+(d.a.p-d.b.p)*f, y=yOf(p); line(x1,y,x2,y,col,1,f===0||f===1?[]:[4,3]); label(`${f} · ${fmt(p,dec())}`,x1+2,y-9,"rgba(0,0,0,0)",col); } line(A.x,A.y,B.x,B.y,col,1,[2,3]); }
    else if(d.type==="measure"&&B){ const dp=d.b.p-d.a.p, pc=dp/d.a.p*100, bars=Math.round(tIdx(d.b.t)-tIdx(d.a.t)); const c2=dp>=0?C.up:C.dn; ctx.fillStyle=c2; ctx.globalAlpha=0.15; ctx.fillRect(Math.min(A.x,B.x),Math.min(A.y,B.y),Math.abs(B.x-A.x),Math.abs(B.y-A.y)); ctx.globalAlpha=1; line(A.x,A.y,B.x,B.y,c2,1.4); label(`${dp>=0?"+":""}${fmt(dp,dec())} (${pc>=0?"+":""}${fmt(pc,2)}%) · ${bars} bars`,B.x+6,B.y,"rgba(0,0,0,.6)","#fff"); }
    else if(d.type==="long"&&B){ const e=d.a.p, s=d.b.p, r=e-s, tp=e+2*r, x1=A.x, x2=Math.max(B.x,A.x+60); ctx.globalAlpha=0.16; ctx.fillStyle=C.up; ctx.fillRect(x1,yOf(tp),x2-x1,yOf(e)-yOf(tp)); ctx.fillStyle=C.dn; ctx.fillRect(x1,yOf(e),x2-x1,yOf(s)-yOf(e)); ctx.globalAlpha=1;
      line(x1,yOf(e),x2,yOf(e),C.ink,1.2); line(x1,yOf(s),x2,yOf(s),C.dn,1.2); line(x1,yOf(tp),x2,yOf(tp),C.up,1.2);
      label(`2R ${fmt(tp,dec())} (+${fmt(r*2/e*100,1)}%)`,x1+2,yOf(tp)-10,"rgba(0,0,0,.6)","#fff"); label(`Entry ${fmt(e,dec())}`,x1+2,yOf(e)-10,"rgba(0,0,0,.6)","#fff"); label(`Stop ${fmt(s,dec())} · 1R ${fmt(r,dec())}`,x1+2,yOf(s)+10,"rgba(0,0,0,.6)","#fff"); }
    else if(d.type==="text"){ ctx.font="13px Georgia,serif"; ctx.fillStyle=col; ctx.fillText(d.text||"",A.x+4,A.y-4); ctx.beginPath(); ctx.arc(A.x,A.y,2.5,0,7); ctx.fill(); }
    if(sel&&!ghost){ ctx.fillStyle=C.bg; ctx.strokeStyle=col; ctx.lineWidth=1.5; for(const P of [A,B]) if(P){ ctx.beginPath(); ctx.arc(P.x,P.y,5,0,7); ctx.fill(); ctx.stroke(); } }
    ctx.globalAlpha=1;
  }

  /* ---------- hit testing ---------- */
  function segDist(px,py,x1,y1,x2,y2){ const dx=x2-x1,dy=y2-y1,l=dx*dx+dy*dy; let t=l?((px-x1)*dx+(py-y1)*dy)/l:0; t=Math.max(0,Math.min(1,t)); return Math.hypot(px-x1-t*dx,py-y1-t*dy); }
  function hit(x,y){
    for(let k=st.drawings.length-1;k>=0;k--){ const d=st.drawings[k], A={x:xOf(tIdx(d.a.t)),y:yOf(d.a.p)}, B=d.b&&{x:xOf(tIdx(d.b.t)),y:yOf(d.b.p)};
      if(Math.hypot(x-A.x,y-A.y)<9) return {k,h:"a"}; if(B&&Math.hypot(x-B.x,y-B.y)<9) return {k,h:"b"};
      if(d.type==="hline"&&Math.abs(y-A.y)<6) return {k,h:"body"};
      if(d.type==="text"&&x>=A.x-4&&x<=A.x+160&&y>=A.y-18&&y<=A.y+4) return {k,h:"body"};
      if(B&&(d.type==="trend"||d.type==="ray"||d.type==="fib"||d.type==="measure")&&segDist(x,y,A.x,A.y,B.x,B.y)<6) return {k,h:"body"};
      if(B&&(d.type==="rect"||d.type==="measure"||d.type==="long")&&x>=Math.min(A.x,B.x)-4&&x<=Math.max(A.x,B.x,A.x+60)+4&&y>=Math.min(A.y,B.y,d.type==="long"?yOf(d.a.p+2*(d.a.p-d.b.p)):1e9)-4&&y<=Math.max(A.y,B.y)+4) return {k,h:"body"};
    }
    return null;
  }

  /* ---------- interaction ---------- */
  const pos=e=>{ const r=cv.getBoundingClientRect(); return {x:e.clientX-r.left,y:e.clientY-r.top}; };
  const ptAt=(x,y)=>{ const i=iOf(x); return snap(i,pOf(y)); };
  const ONE=["hline","text"];
  function finish(d){ st.drawings.push(d); st.sel=st.drawings.length-1; st.pending=null; save(); if(!st.sticky) setTool("cursor"); draw(); }
  cv.addEventListener("pointerdown",e=>{
    cv.focus(); cv.setPointerCapture(e.pointerId); const P=pos(e); st.pointers.set(e.pointerId,P);
    if(st.pointers.size===2){ const [p1,p2]=[...st.pointers.values()]; st.pinch={d:Math.abs(p1.x-p2.x)||1,n:st.n,start:st.start,cx:(p1.x+p2.x)/2}; st.drag=null; return; }
    if(P.x>st.W-gexW()) return;
    if(P.x>st.W-L.r){ st.drag={mode:"yscale",y:P.y,R:[...R]}; st.yMode="manual"; return; }
    if(st.tool!=="cursor"){
      const pt=ptAt(P.x,P.y);
      if(st.tool==="text"){ showText(P,pt); return; }
      if(ONE.includes(st.tool)){ finish({type:st.tool,a:pt,c:st.color}); return; }
      if(!st.pending){ st.pending={type:st.tool,a:pt,c:st.color}; st.hover={x:P.x,y:P.y,i:iOf(P.x),pt}; draw(); return; }
      finish({...st.pending,b:pt}); return;
    }
    const h=hit(P.x,P.y);
    if(h){ st.sel=h.k; const d=st.drawings[h.k]; st.drag={mode:h.h,k:h.k,x:P.x,y:P.y,orig:JSON.parse(JSON.stringify(d))}; draw(); return; }
    st.sel=-1; st.drag={mode:"pan",x:P.x,y:P.y,start:st.start,R:[...R]}; draw();
  });
  cv.addEventListener("pointermove",e=>{
    const P=pos(e); if(st.pointers.has(e.pointerId)) st.pointers.set(e.pointerId,P);
    if(st.pinch&&st.pointers.size===2){ const [p1,p2]=[...st.pointers.values()], d=Math.abs(p1.x-p2.x)||1; zoomTo(st.pinch.n*st.pinch.d/d,st.pinch.cx,st.pinch); return; }
    st.hover={x:P.x,y:P.y,i:iOf(P.x),pt:st.tool!=="cursor"?ptAt(P.x,P.y):null};
    const g=st.drag;
    if(g){
      if(g.mode==="pan"){ st.start=g.start-(P.x-g.x)/bw(); clampStart(); if(st.yMode==="manual"){ const dp=(P.y-g.y)/(mainH()-L.t)*(g.R[1]-g.R[0]); st.yLo=g.R[0]+dp; st.yHi=g.R[1]+dp; } }
      else if(g.mode==="yscale"){ const f=Math.exp((P.y-g.y)/200), mid=(g.R[0]+g.R[1])/2, half=(g.R[1]-g.R[0])/2*f; st.yLo=mid-half; st.yHi=mid+half; }
      else { const d=st.drawings[g.k], o=g.orig, pt=ptAt(P.x,P.y);
        if(g.mode==="a"||g.mode==="b"){ d[g.mode]=pt; }
        else { const di=iOf(P.x)-iOf(g.x), dp=pOf(P.y)-pOf(g.y); d.a={t:iTime(tIdx(o.a.t)+di),p:o.a.p+dp}; if(o.b) d.b={t:iTime(tIdx(o.b.t)+di),p:o.b.p+dp}; } }
    }
    draw();
  });
  const up=e=>{ st.pointers.delete(e.pointerId); if(st.pointers.size<2) st.pinch=null; if(st.drag&&st.drag.mode!=="pan"&&st.drag.mode!=="yscale") save(); st.drag=null; };
  cv.addEventListener("pointerup",up); cv.addEventListener("pointercancel",up);
  cv.addEventListener("pointerleave",()=>{ if(!st.drag){ st.hover=null; draw(); } });
  cv.addEventListener("dblclick",e=>{ const P=pos(e); if(P.x>st.W-L.r){ st.yMode="auto"; draw(); return; } const h=hit(P.x,P.y); if(h&&st.drawings[h.k].type==="text"){ st.sel=h.k; showText({x:xOf(tIdx(st.drawings[h.k].a.t)),y:yOf(st.drawings[h.k].a.p)},st.drawings[h.k].a,h.k); return; } fit(); });
  cv.addEventListener("wheel",e=>{ e.preventDefault(); const P=pos(e); if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){ st.start+=(e.deltaX||e.deltaY)/bw()/2; clampStart(); draw(); return; } zoomTo(st.n*Math.exp(e.deltaY*0.0015),P.x); },{passive:false});
  cv.addEventListener("keydown",e=>{ if((e.key==="Delete"||e.key==="Backspace")&&st.sel>=0){ st.drawings.splice(st.sel,1); st.sel=-1; save(); draw(); e.preventDefault(); } if(e.key==="Escape"){ st.pending=null; setTool("cursor"); draw(); } if(e.key==="ArrowLeft"){ st.start-=st.n*0.1; clampStart(); draw(); } if(e.key==="ArrowRight"){ st.start+=st.n*0.1; clampStart(); draw(); } if(e.key==="+"||e.key==="="){ zoomTo(st.n*0.8,st.W/2); } if(e.key==="-"){ zoomTo(st.n*1.25,st.W/2); } });
  function showText(P,pt,editK){ textBox.style.left=Math.min(P.x,st.W-220)+"px"; textBox.style.top=Math.max(0,P.y-34)+"px"; textBox.style.display="block"; textBox.value=editK!=null?(st.drawings[editK].text||""):""; textBox.focus();
    textBox.onkeydown=ev=>{ if(ev.key==="Enter"){ const v=textBox.value.trim(); textBox.style.display="none"; if(editK!=null){ if(v) st.drawings[editK].text=v; else st.drawings.splice(editK,1); save(); draw(); } else if(v) finish({type:"text",a:pt,text:v,c:st.color}); } if(ev.key==="Escape"){ textBox.style.display="none"; } };
    textBox.onblur=()=>{ textBox.style.display="none"; }; }
  function clampStart(){ const n=st.bars.length; st.start=Math.max(-st.n*0.8,Math.min(n-st.n*0.2,st.start)); }
  function zoomTo(n,cx,base){ const b=base||{n:st.n,start:st.start}; const nn=Math.max(15,Math.min(Math.max(30,st.bars.length*1.3),n)); const anchor=b.start+(cx-L.l)/(plotW()/b.n); st.n=nn; st.start=anchor-(cx-L.l)/(plotW()/nn); clampStart(); draw(); }
  function futurePad(){ if(!st.ind.opts||!st.opts.length||!st.bars.length) return 3; const n=st.bars.length-1, far=Math.max(...st.opts.map(o=>tIdx(o.expT)-n)); return Math.max(3,Math.min(st.W<600?10:90,Math.ceil(far)+4)); }
  function fit(){ st.n=Math.min(Math.max(30,st.bars.length),st.tf==="1D"?130:st.tf==="1W"?156:160); const pad=futurePad(); st.n=Math.max(st.n,Math.min(st.bars.length,40)+pad); st.start=st.bars.length-st.n+pad; st.yMode="auto"; draw(); }

  function resize(){ const r=wrap.getBoundingClientRect(); st.W=r.width; st.H=r.height; st.dpr=window.devicePixelRatio||1; cv.width=Math.round(st.W*st.dpr); cv.height=Math.round(st.H*st.dpr); draw(); }
  const ro=new ResizeObserver(resize); ro.observe(wrap);
  function setTool(t){ st.tool=t; st.pending=null; cv.style.cursor=t==="cursor"?"crosshair":"copy"; st.onTool&&st.onTool(t); }

  return {
    setData(sym,tf,bars,msg){ const symChanged=sym!==st.sym; st.sym=sym; st.tf=tf; st.bars=bars||[]; st.cache={}; st.msg=msg; if(symChanged) load(); fit(); resize(); },
    setMsg(m){ st.msg=m; st.bars=[]; draw(); },
    setLevels(lv){ st.levels=lv||[]; draw(); }, setGex(g){ const k=g?JSON.stringify([g.label,g.mode,g.rows.length,g.total,g.spot,g.flip,g.regime]):""; if(k===st._gexKey) return; st._gexKey=k; st.gex=g; draw(); }, setOpts(o){ const k=JSON.stringify(o||[]); if(k===st._optKey) return; st._optKey=k; st.opts=o||[]; fit(); }, setZones(z){ st.zones=z||[]; draw(); }, setMarks(m){ st.marks=m||[]; draw(); },
    setInd(k,v){ st.ind[k]=v; if(k==="opts") fit(); else draw(); }, ind:()=>({...st.ind}),
    setTool, tool:()=>st.tool, setColor(c){ st.color=c; if(st.sel>=0){ st.drawings[st.sel].c=c; save(); draw(); } },
    setMagnet(v){ st.magnet=v; }, setSticky(v){ st.sticky=v; },
    deleteSelected(){ if(st.sel>=0){ st.drawings.splice(st.sel,1); st.sel=-1; save(); draw(); } },
    clearDrawings(){ st.drawings=[]; st.sel=-1; save(); draw(); }, count:()=>st.drawings.length,
    undo(){ if(st.drawings.length){ st.drawings.pop(); st.sel=-1; save(); draw(); } },
    fit, redraw:draw, resize, onTool(f){ st.onTool=f; }, onChange(f){ st.onChange=f; }, zoom(f){ zoomTo(st.n*f,st.W/2); }
  };
};
})();
