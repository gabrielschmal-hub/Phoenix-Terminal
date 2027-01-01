/* Phoenix Terminal chart engine, second version (28 Dec 2026, Gabriel: "better mechanical movements", a crosshair to drag across days and
   prices, earnings at the bottom, drawing only in full screen).
   Canvas candlesticks with momentum, pinch, eased price scale, crosshair, earnings, indicators, drawing tools (saved per symbol),
   Phoenix levels and trade marks. No external library. window.PXChart(container) is the engine, window.PXChartUI(...) its controls.

   Touch, in the page:  swipe sideways moves through time (and keeps rolling), swipe up/down scrolls the page, two fingers zoom,
                        a tap or a short hold puts the crosshair down, dragging then moves it, a tap takes it away, a double tap resets.
   Touch, full screen:  the same, plus the price axis stretches the prices and the drawing tools work with one drag. */
(function(){
"use strict";
const FIB=[0,0.236,0.382,0.5,0.618,0.786,1], DAY=864e5, FONT="-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif";
const css=(el,n)=>getComputedStyle(el).getPropertyValue(n).trim()||"#888";
const fmt=(v,d)=>v==null||!isFinite(v)?"--":Number(v).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d});
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), RMQ=matchMedia("(prefers-reduced-motion:reduce)");

/* ---------- indicators ---------- */
function sma(c,n){const o=new Array(c.length).fill(null);let s=0;for(let i=0;i<c.length;i++){s+=c[i];if(i>=n)s-=c[i-n];if(i>=n-1)o[i]=s/n;}return o;}
function ema(c,n){const o=new Array(c.length).fill(null),k=2/(n+1);let e=null;for(let i=0;i<c.length;i++){if(i===n-1){let s=0;for(let j=0;j<n;j++)s+=c[j];e=s/n;}else if(i>=n)e=c[i]*k+e*(1-k);o[i]=e;}return o;}
function boll(c,n,m){const mid=sma(c,n),up=[],lo=[];for(let i=0;i<c.length;i++){if(mid[i]==null){up.push(null);lo.push(null);continue;}let v=0;for(let j=i-n+1;j<=i;j++)v+=(c[j]-mid[i])**2;const sd=Math.sqrt(v/n);up.push(mid[i]+m*sd);lo.push(mid[i]-m*sd);}return{mid,up,lo};}
function rsi(c,n){const o=new Array(c.length).fill(null);let g=0,l=0;for(let i=1;i<c.length;i++){const d=c[i]-c[i-1];if(i<=n){g+=Math.max(d,0);l+=Math.max(-d,0);if(i===n){g/=n;l/=n;o[i]=l===0?100:100-100/(1+g/l);}}else{g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n;o[i]=l===0?100:100-100/(1+g/l);}}return o;}
function macd(c){const a=ema(c,12),b=ema(c,26),m=c.map((_,i)=>a[i]==null||b[i]==null?null:a[i]-b[i]),k=m.findIndex(v=>v!=null),s=new Array(c.length).fill(null);if(k>=0){const e=ema(m.slice(k),9);e.forEach((v,i)=>{s[k+i]=v;});}return{m,s};}
function vwap(b){const o=[];let pv=0,v=0,day=-1;for(const x of b){const d=Math.floor(x.t/864e5);if(d!==day){day=d;pv=0;v=0;}const tp=(x.h+x.l+x.c)/3;pv+=tp*(x.v||0);v+=(x.v||0);o.push(v>0?pv/v:null);}return o;}
function atrWilder(b,n){if(b.length<n+1)return null;let a=0;for(let i=1;i<=n;i++)a+=Math.max(b[i].h-b[i].l,Math.abs(b[i].h-b[i-1].c),Math.abs(b[i].l-b[i-1].c));a/=n;for(let i=n+1;i<b.length;i++){const tr=Math.max(b[i].h-b[i].l,Math.abs(b[i].h-b[i-1].c),Math.abs(b[i].l-b[i-1].c));a=(a*(n-1)+tr)/n;}return a;}

/* strikes gathered on round prices. One that lies exactly between two rows counts half in each, so a row never leans to one side */
const niceStep=m=>[.5,1,2,5,10,20,25,50,100,200,250,500,1000,2500,5000].find(s=>s>=m*.999)||m;
function binStrikes(rows,step){ const by={}, add=(k,r,w)=>{ const o=by[k]=by[k]||{K:+(k*step).toFixed(2),c:0,p:0}; o.c+=r.c*w; o.p+=r.p*w; }; for(const r of rows){ const q=r.K/step, l=Math.floor(q+1e-9), d=q-l; if(Math.abs(d-.5)<1e-6){ add(l,r,.5); add(l+1,r,.5); } else add(d<.5?l:l+1,r,1); } return Object.values(by).sort((a,b)=>a.K-b.K); }
/* the one step per stock, for every place that draws gamma by strike: about 20 rows over four expected moves (at least 6%) either side of the price */
const midGap=rows=>{ const ks=rows.map(r=>r.K).sort((a,b)=>a-b), d=ks.slice(1).map((k,i)=>+(k-ks[i]).toFixed(4)).filter(x=>x>0).sort((a,b)=>a-b); return d.length?d[d.length>>1]:1; };
const gexSpan=(spot,em)=>Math.max((+em||spot*.02)*4,spot*.06);
function gexStep(rows,spot,em){ const h=gexSpan(spot,em); return niceStep(Math.max(2*h/21,midGap(rows.filter(r=>r.K>=spot-h&&r.K<=spot+h)),spot>=40?1:.5)); }
window.PXStrikes={niceStep,binStrikes,gexSpan,gexStep};
/* the averages and their own colours; the page may give others (setLineColor). "ink" is black on a light and white on a dark page */
const LINE={sma20:"#4FA3E0",sma50:"#E08A3C",sma200:"#B07CE8",ema21:"#3FBFB0",vwap:"#E0C04F"};
window.PXIndicators={sma,ema,boll,rsi,macd,vwap,atrWilder};

window.PXChart=function(wrap){
  const cv=document.createElement("canvas"); cv.className="pxc"; cv.tabIndex=0; cv.setAttribute("aria-label","Price chart");
  cv.style.cssText="position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y;outline:none;cursor:crosshair;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent";
  wrap.appendChild(cv);
  const ctx=cv.getContext("2d");
  const textBox=document.createElement("input"); textBox.type="text"; textBox.placeholder="Note, then Enter"; textBox.enterKeyHint="done";
  textBox.style.cssText="position:absolute;display:none;z-index:3;width:200px;font-size:16px";
  wrap.appendChild(textBox);
  const st={bars:[],sym:"",tf:"",start:0,n:120,tool:"cursor",color:"#3B8BFF",drawings:[],sel:-1,pending:null,cross:null,cmp:null,sticky:false,full:false,
    gex:null,events:[],col:{},
    ind:{vp:true,gexbars:true,sma20:true,sma50:true,sma200:false,ema21:false,bb:false,vwap:false,vol:true,rsi:false,levels:true,trades:true,opts:true,earn:true},
    magnet:true,levels:[],marks:[],zones:[],opts:[],cache:{},W:0,H:0,dpr:1,drag:null,pointers:new Map(),pinch:null,onChange:null,yMode:"auto",yLo:0,yHi:1,vx:0,anim:null};
  const L={l:0,r:56,t:6}, TB=24;                                   // TB: the time axis
  const OPS=()=>st.opts.filter(o=>o.full||st.ind.opts);   // a trade opened from the Tests page (full) always shows
  const narrow=()=>st.W<600, lane=()=>st.ind.earn&&st.events.length?24:0;

  /* ---------- persistence ---------- */
  /* every drawing stays with its stock until it is deleted: on this device, and in memory as well for a browser that refuses to store */
  const key=()=>"pxt_draw_"+st.sym, MEM=window.__pxDraw=window.__pxDraw||{};
  function load(){ let a=null; try{ a=JSON.parse(localStorage.getItem(key())||"null"); }catch(e){} st.drawings=(Array.isArray(a)?a:MEM[st.sym]||[]).filter(d=>d&&d.a&&isFinite(d.a.t)); pick(-1); }
  function save(){ MEM[st.sym]=JSON.parse(JSON.stringify(st.drawings)); try{ localStorage.setItem(key(),JSON.stringify(st.drawings)); }catch(e){} st.onChange&&st.onChange(); }
  function pick(k){ st.sel=k; st.onSelect&&st.onSelect(k>=0?st.drawings[k]:null); }

  /* ---------- geometry ---------- */
  const floorY=()=>st.H-TB-lane();
  const panes=()=>["rsi","macd","rel"].filter(k=>st.ind[k]);
  const mainH=()=>Math.round(floorY()*[1,.77,.64,.54][panes().length]);
  const plotW=()=>Math.max(40,st.W-L.l-L.r);
  const bw=()=>plotW()/st.n;
  const xOf=i=>L.l+(i-st.start+0.5)*bw();
  const iOf=x=>st.start+(x-L.l)/bw()-0.5;
  function avgDt(){ const b=st.bars; if(b.length<2) return DAY; return (b[b.length-1].t-b[0].t)/(b.length-1); }
  const intra=()=>avgDt()<DAY*0.9, dayKey=t=>new Date(t).toISOString().slice(0,10);
  function tIdx(t){ const b=st.bars; if(!b.length) return 0; if(t<=b[0].t) return (t-b[0].t)/avgDt(); const n=b.length-1; if(t>=b[n].t) return n+(t-b[n].t)/avgDt();
    let lo=0,hi=n; while(hi-lo>1){ const m=(lo+hi)>>1; b[m].t<=t?lo=m:hi=m; } return lo+(t-b[lo].t)/((b[hi].t-b[lo].t)||1); }
  function iTime(i){ const b=st.bars; if(!b.length) return Date.now(); if(i<=0) return b[0].t+i*avgDt(); const n=b.length-1; if(i>=n) return b[n].t+(i-n)*avgDt();
    const f=Math.floor(i); return b[f].t+(i-f)*(b[f+1].t-b[f].t); }
  /* the price range the bars on screen ask for; the scale glides there (see frame) instead of jumping */
  function range(){
    if(st.yMode==="manual") return [st.yLo,st.yHi];
    const a=Math.max(0,Math.floor(st.start)),z=Math.min(st.bars.length-1,Math.ceil(st.start+st.n)-1);
    let lo=Infinity,hi=-Infinity; for(let i=a;i<=z;i++){ const x=st.bars[i]; if(!x) continue; lo=Math.min(lo,x.l); hi=Math.max(hi,x.h); }
    if(!isFinite(lo)){ const c=st.bars.length?st.bars[clamp(Math.round(st.start),0,st.bars.length-1)].c:1; lo=c*.95; hi=c*1.05; }
    if(z>=st.bars.length-1){ const m=(hi-lo)*(OPS().some(o=>o.full)?.6:.18), near=[...OPS().flatMap(o=>[...(o.be||[]),o.lo,o.hi]).filter(v=>v!=null),...(st.ind.levels?st.levels.map(x=>x.p):[]),...(st.ind.trades?st.marks.filter(k=>k.kind==="line").map(k=>k.p):[])].filter(v=>isFinite(v)&&v>=lo-m&&v<=hi+m); for(const v of near){ lo=Math.min(lo,v); hi=Math.max(hi,v); } }
    const p=(hi-lo)||hi*0.02||1; return [lo-p*(st.ind.vol?0.16:0.07),hi+p*0.07];
  }
  let R=[0,1], ySnap=true;
  const yOf=p=>L.t+(R[1]-p)/(R[1]-R[0])*(mainH()-L.t);
  const pOf=y=>R[1]-(y-L.t)/(mainH()-L.t)*(R[1]-R[0]);
  const dec=()=>{ const v=st.bars.length?st.bars[st.bars.length-1].c:R[1]; return v>=1000?1:v>=10?2:3; };
  const span=()=>[-st.n*0.12,st.bars.length-st.n*0.32];            // how far the view may go

  function snap(i,p){
    if(!st.magnet) return {t:iTime(i),p};
    const k=Math.round(i), b=st.bars[k]; if(!b) return {t:iTime(k),p};
    let best=p,bd=Infinity; for(const c of [b.o,b.h,b.l,b.c]){ const d=Math.abs(yOf(c)-yOf(p)); if(d<bd){ bd=d; best=c; } }
    return {t:b.t,p:bd<14?best:p};
  }

  /* ---------- the clock: everything that moves is moved here, once per screen frame ---------- */
  let raf=0, lastT=0;
  function draw(){ if(!raf) raf=requestAnimationFrame(frame); }
  function frame(now){
    raf=0; const dt=lastT?Math.min(40,now-lastT):16; lastT=now; let more=false;
    if(st.anim){ const A=st.anim, k=Math.min(1,(now-(A.t0||(A.t0=now)))/A.ms), e=1-Math.pow(1-k,3); st.n=A.n0+(A.n1-A.n0)*e; st.start=A.s0+(A.s1-A.s0)*e; if(k<1) more=true; else st.anim=null; }
    if(st.vx){ const [a,z]=span(); st.start-=st.vx*dt/bw(); st.vx*=Math.pow(st.start<a||st.start>z?.985:.9972,dt); if(Math.abs(st.vx)<0.015) st.vx=0; more=true; }      // rolls on after a swipe
    if(!st.drag&&!st.pinch&&!st.anim&&!st.vx&&st.bars.length){ const [a,z]=span(), t=clamp(st.start,a,z), d=t-st.start; if(Math.abs(d)*bw()>0.3){ st.start+=d*(1-Math.pow(.986,dt)); more=true; } else if(d) st.start=t; }      // and springs back at the ends
    const T=range(); if(ySnap||st.yMode==="manual"||RMQ.matches){ R=T.slice(); ySnap=false; }
    else { const k=1-Math.pow(.984,dt), s=T[1]-T[0]; for(const j of [0,1]) R[j]+=(T[j]-R[j])*k; if(Math.abs(T[0]-R[0])+Math.abs(T[1]-R[1])>s*0.0015) more=true; else R=T.slice(); }
    paint(); if(st.onNeed&&st.bars.length&&st.start<st.n*0.8) st.onNeed(); if(more) draw(); else lastT=0;
  }
  function glide(n,start,ms){ st.vx=0; if(RMQ.matches){ st.n=n; st.start=start; draw(); return; } st.anim={n0:st.n,n1:n,s0:st.start,s1:start,ms:ms||320,t0:0}; draw(); }

  /* ---------- drawing ---------- */
  function line(x1,y1,x2,y2,c,w,dash){ ctx.beginPath(); ctx.strokeStyle=c; ctx.lineWidth=w||1; ctx.setLineDash(dash||[]); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); ctx.setLineDash([]); }
  const px=v=>(Math.round(v*st.dpr)+.5)/st.dpr;                   // a one-pixel line that stays sharp
  function box(x,y,w,h,r){ ctx.beginPath(); if(ctx.roundRect) ctx.roundRect(x,y,w,h,r); else ctx.rect(x,y,w,h); }
  /* one option trade in full: from the day it opened to its planned exit. Light green between the breakevens, stronger between the sold strikes */
  function tradeZone(o,W,mh,xNow,w,C){ const end=o.exitT||o.expT, X1=W-L.r, x1=Math.min(X1,xOf(tIdx(end))), oi=tIdx(o.openT), x0=Math.max(L.l,oi<=st.bars.length-1?xOf(oi)-w*.5:xNow); if(x1<=x0) return; const yy=(v,d)=>v==null?d:clamp(yOf(v),L.t,mh), [bl,bh]=o.be||[];
    const box2=(a,b,al)=>{ const ya=yy(b,L.t), yb=yy(a,mh); if(yb>ya){ ctx.globalAlpha=al; ctx.fillStyle=C.up; ctx.fillRect(x0,ya,x1-x0,yb-ya); ctx.globalAlpha=1; } }; if(bl!=null||bh!=null) box2(bl,bh,.10); box2(o.lo,o.hi,.16); line(x0,L.t,x0,mh,C.fade,1,[2,3]); line(x1,L.t,x1,mh,C.ink,1,[4,4]);
    for(const v of o.lo===o.hi?[o.lo]:[o.lo,o.hi]) if(v!=null){ const y=yOf(v); if(y>=L.t&&y<=mh){ line(x0,y,x1,y,C.up,1); st._optTags.push({p:v,txt:fmt(v,v%1?dec():0),bg:C.light}); } } for(const v of [bl,bh]) if(v!=null){ const y=yOf(v); if(y>=L.t&&y<=mh){ line(x0,y,X1,y,C.up,1.5,[5,4]); st._optTags.push({p:v,txt:fmt(v,dec()),bg:C.up}); ctx.font="600 11px "+FONT; ctx.fillStyle=C.up; const t="Breakeven", tw=ctx.measureText(t).width; if(x1-x0>tw+6) ctx.fillText(t,(x0+x1-tw)/2,v===bh?y-6:y+15); } }
    ctx.font="500 11px "+FONT; const t=(o.exitT?"Exit ":"Expiry ")+o.exitL, tw=ctx.measureText(t).width; label(t,Math.max(L.l,x1-tw-14),mh-12,C.ink,C.bg); const ya=yy(o.hi,L.t), yb=yy(o.lo,mh); if(yb-ya>40){ ctx.fillStyle=C.ink; const yc=(ya+yb)/2; for(const [m,dy,f] of [["Max gain",-3,"500 11px "],[o.max,12,"600 12px "]]){ ctx.font=f+FONT; const mw=ctx.measureText(m).width; if(x1-x0>mw+6) ctx.fillText(m,(x0+x1-mw)/2,yc+dy); } } }
  function label(txt,x,y,bg,fg,align){ ctx.font="500 11px "+FONT; const w=ctx.measureText(txt).width+10, lx=clamp(align==="right"?x-w:align==="center"?x-w/2:x,1,st.W-w-1); ctx.fillStyle=bg; box(lx,y-8.5,w,17,4); ctx.fill(); ctx.fillStyle=fg; ctx.fillText(txt,lx+5,y+4); return w; }
  const lcol=(k,C)=>{ const c=st.col[k]||LINE[k]; return c==="ink"?C.ink:c; };
  /* THE PRICE OF NOW (1 Jan 2027, Gabriel: "one line of the spot price across both chart and gex"): one line from the left edge of the candles, under its
     tag on the axis, to the right edge of the gamma panel. It is drawn in pieces, and the dashes of a piece go on where the last one stopped */
  function priceLine(x1,x2,y,C){ ctx.lineDashOffset=x1; line(x1,y,x2,y,C.ink,1.3,[5,3]); ctx.lineDashOffset=0; }
  /* the tags on the axis: the price stays on its line, the others make room above and below it */
  function around(items,gap,top,bot){ const A=items.find(o=>o.pr===9); if(!A||A.y<top-2||A.y>bot+2) return spread(items,gap,top,bot); const out=[{...A,y:clamp(A.y,top,bot)}];
    for(const up of [true,false]){ let y=out[0].y; for(const o of items.filter(o=>o!==A&&(o.y<A.y)===up).sort((a,b)=>up?b.y-a.y:a.y-b.y)){ const n=up?Math.min(o.y,y-gap):Math.max(o.y,y+gap); if(o.y<top-2||o.y>bot+2||n<top-2||n>bot+2) continue; out.push({...o,y:n}); y=n; } } return out; }
  /* labels that would sit on top of each other are spread apart; one too far from its line is dropped */
  function spread(items,gap,top,bot,maxOff){ items=items.filter(o=>o.y>=top-2&&o.y<=bot+2).map(o=>({...o,y0:o.y})).sort((a,b)=>a.y-b.y||(b.pr||0)-(a.pr||0));
    for(let i=1;i<items.length;i++) if(items[i].y<items[i-1].y+gap) items[i].y=items[i-1].y+gap;
    for(let i=items.length-1;i>=0;i--){ const lim=i===items.length-1?bot:items[i+1].y-gap; if(items[i].y>lim) items[i].y=lim; }
    for(let i=1;i<items.length;i++) if(items[i].y<items[i-1].y+gap) items[i].hide=true;
    return items.filter(o=>!o.hide&&(maxOff==null||Math.abs(o.y-o.y0)<=maxOff)); }

  /* GEX by strike: a panel right of the price axis, on the same price scale as the candles */
  const gexW=()=>st.gex&&st.ind.gexbars&&st.gex.rows&&st.gex.rows.length?Math.round(st.W<600?Math.max(64,st.W*0.17):Math.max(150,Math.min(280,st.W*0.24))):0;
  function gexBins(){ const g=st.gex; if(!g||!g.rows||!g.rows.length) return null;
    // the same round rows as the card on the phone and the MME page; wider only when zoomed far out, finer only when zoomed far in
    const stp=midGap(g.rows), u=Math.abs(yOf(R[0])-yOf(R[0]+1)), sp=R[1]-R[0], base=gexStep(g.rows,g.spot||(R[0]+R[1])/2,g.em), least=Math.max(stp,(g.spot||R[1])>=40?1:0);
    const bin=base*u<9?niceStep(9/Math.max(u,1e-9)):sp/base<6?Math.min(base,niceStep(Math.max(least,sp/12))):base;
    return {bin,f:bin/stp,rows:binStrikes(g.rows.filter(r=>r.K>=R[0]-bin&&r.K<=R[1]+bin),bin)}; }
  function drawGexPanel(C,now){
    const gw=gexW(); if(!gw) return; const g=st.gex, W=st.W, x0=W-gw, mh=mainH(), net=g.mode!=="gross";
    ctx.fillStyle=C.bg; ctx.fillRect(x0,0,gw,st.H); line(x0+.5,L.t,x0+.5,mh,C.line,1);
    const gb=gexBins(), rows=gb?gb.rows.filter(r=>r.K>=R[0]&&r.K<=R[1]):[]; const val=r=>net?(r.c+r.p):Math.max(r.c,-r.p);
    const mx=Math.max(1e-9,...rows.map(r=>net?Math.abs(r.c+r.p):Math.max(r.c,-r.p)));
    const bh=Math.max(3,Math.min(16,Math.abs(yOf(R[0])-yOf(R[0]+(gb?gb.bin:1)))*0.8));
    const lw=gw>=110?(rows.length&&rows[rows.length-1].K>=1000?42:34):0, cx=x0+lw+(gw-lw)/2, half=(gw-lw)/2-6;   // lw: room for the prices on the left, so they never cover a bar
    ctx.save(); ctx.beginPath(); ctx.rect(x0,L.t,gw,mh-L.t); ctx.clip();
    line(cx,L.t,cx,mh,C.line,1);
    for(const r of rows){ const y=yOf(r.K);
      if(net){ const v=r.c+r.p, len=Math.abs(v)/mx*half; ctx.fillStyle=v>=0?C.up:C.dn; ctx.globalAlpha=.85; ctx.fillRect(v>=0?cx:cx-len,y-bh/2,len,bh); }
      else { const lc=r.c/mx*half, lp=-r.p/mx*half; ctx.globalAlpha=.85; ctx.fillStyle=C.up; ctx.fillRect(cx,y-bh/2,lc,bh); ctx.fillStyle=C.dn; ctx.fillRect(cx-lp,y-bh/2,lp,bh); } }
    ctx.globalAlpha=1;
    if(g.flip!=null&&g.flip>=R[0]&&g.flip<=R[1]){ const y=yOf(g.flip); line(x0+(lw?lw+4:0),y,W,y,C.gold,1.2,[5,3]); }
    if(now!=null) priceLine(x0,W,now,C);
    // round prices on the left, as on the phone card: every row when there is room, otherwise every second, fifth or tenth. The three biggest stand out
    if(gb){ const big=new Set([...rows].sort((a,b)=>val(b)-val(a)).slice(0,3)), rp=Math.abs(yOf(R[0])-yOf(R[0]+gb.bin)), ev=[1,2,4,5,10,20].find(n=>n*rp>=14&&(n===1||niceStep(n*gb.bin)===n*gb.bin))||20, put=[], f=st=>st+"10.5px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif";
      for(const r of [...big,...rows.filter(r=>!big.has(r)&&lw&&Math.abs(r.K/gb.bin/ev-Math.round(r.K/gb.bin/ev))<1e-6)]){ const y=yOf(r.K); if(put.some(q=>Math.abs(q-y)<12)) continue; put.push(y);
        const t=fmt(r.K,gb.bin%1?1:0), B=big.has(r); ctx.font=f(B?"600 ":""); const tw=ctx.measureText(t).width; if(!lw){ ctx.globalAlpha=.85; ctx.fillStyle=C.bg; ctx.fillRect(x0+2,y-6,tw+6,12); ctx.globalAlpha=1; } else if(now!=null&&Math.abs(y-now)<8){ ctx.fillStyle=C.bg; ctx.fillRect(x0+lw-tw-3,now-2,tw+6,4); } ctx.fillStyle=B?C.ink:C.fade; ctx.fillText(t,lw?x0+lw-tw:x0+5,y+4); } }
    ctx.restore();
    // header and footer, on a soft background so bars never run under the text
    ctx.globalAlpha=.88; ctx.fillStyle=C.bg; ctx.fillRect(x0+1,L.t,gw-1,gw<110?18:g.total!=null?44:31); ctx.fillRect(x0+1,mh-18,gw-1,18); ctx.globalAlpha=1;
    ctx.font="600 11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; ctx.fillStyle=C.ink; ctx.fillText(gw<110?"GEX":net?"Net GEX":"GEX  puts | calls",x0+5,L.t+12);
    if(g.regime){ const t=g.regime==="pos"?"+γ":"−γ"; ctx.font="700 12px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; const tw=ctx.measureText(t).width; ctx.fillStyle=g.regime==="pos"?C.up:C.dn; ctx.fillText(t,W-tw-6,L.t+12); }
    ctx.font="10.5px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; ctx.fillStyle=C.fade; if(gw>=110){ const lb=String(g.label||""), all=lb+(gb&&gb.f>1?" · "+fmt(gb.bin,gb.bin%1?2:0)+" a row":""); ctx.fillText(ctx.measureText(all).width<=gw-10?all:lb.slice(0,Math.floor(gw/6.4)),x0+5,L.t+25); }
    if(g.total!=null&&gw>=110){ ctx.fillStyle=g.total>=0?C.up:C.dn; ctx.fillText((g.total>=0?"+":"−")+"$"+fmt(Math.abs(g.total),Math.abs(g.total)>=100?0:1)+"M /1%",x0+5,L.t+38); }
    ctx.fillStyle=C.fade; const ft=gw<110?"":net?"green call-heavy · red put-heavy":"◀ puts · calls ▶"; ctx.fillText(ft,x0+5,mh-6);
  }
  /* ---------- the time axis: years and months first, days and hours when there is room; the same dates stay put while the chart moves ---------- */
  const NY=(t,o)=>new Date(t).toLocaleString("en-GB",{...o,timeZone:"America/New_York"});
  const OFF={}, nyMin=t=>{ const k=Math.floor(t/DAY); let o=OFF[k]; if(o==null){ const p=new Intl.DateTimeFormat("en-GB",{timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",day:"2-digit",hour12:false}).formatToParts(k*DAY+15*36e5), g=n=>+p.find(q=>q.type===n).value; o=OFF[k]=(g("hour")%24)*60+g("minute")-900; } return t/6e4+o; };   // minutes on a New York clock
  function ticks(a,z){ const b=st.bars, w=bw(), out=[]; if(!b.length) return out; let D=null;
    if(intra()){ D=st.cache.nyd; if(!D){ const N=b.length, d=new Int32Array(N), m=new Int16Array(N), k=new Int32Array(N), f=[]; let n=-1; for(let i=0;i<N;i++){ const q=nyMin(b[i].t); d[i]=Math.floor(q/1440); m[i]=q-d[i]*1440; if(!i||d[i]!==d[i-1]){ n++; f.push(i); } k[i]=n; } D=st.cache.nyd={d,m,k,f}; }
      const perD=b.length/D.f.length*w, day=i=>{ const x=new Date(D.d[i]*DAY); return x.toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"}); }, first=i=>D.f[D.k[i]]===i;
      if(perD>=58){ const mins=Math.max(1,Math.round(Math.min(...b.slice(-40).map((x,i,q)=>i?x.t-q[i-1].t:1e12))/6e4)), step=[5,10,15,30,60,120,240].find(s=>s>=mins&&s/mins*w>=54)||1e9; for(let k=D.k[a];k<=D.k[z];k++){ const i=D.f[k]; if(i>=a) out.push({i,t:day(i),s:1}); }
        for(let i=a;i<=z;i++) if(D.m[i]%step===0&&!first(i)&&(i-D.f[D.k[i]])*w>=50&&((D.f[D.k[i]+1]??1e9)-i)*w>=44) out.push({i,t:String(Math.floor(D.m[i]/60)).padStart(2,"0")+":"+String(D.m[i]%60).padStart(2,"0")}); return out; }
      if(perD>=2.6){ const sd=[1,2,5,10].find(s=>s*perD>=30)||10, mo=k=>{ const x=new Date(D.d[D.f[k]]*DAY); return x.getUTCFullYear()*12+x.getUTCMonth(); }; let k0=D.k[a]; while(k0>0&&mo(k0-1)===mo(D.k[a])) k0--; let ms=k0;
        for(let k=k0;k<=D.k[z];k++){ const m=mo(k), i=D.f[k]; if(k&&m!==mo(k-1)) ms=k; if(k===ms&&k>0&&m!==mo(k-1)){ if(i>=a) out.push({i,t:m%12===0?String(m/12):new Date(D.d[i]*DAY).toLocaleDateString("en-GB",{month:"short",timeZone:"UTC"}),s:m%12===0?2:1}); }
          else if(k>ms&&(k-ms)%sd===0&&i>=a&&!(function(){ for(let q=k+1;q<=k+Math.ceil(26/perD);q++) if(D.f[q]!=null&&mo(q)!==m) return true; return false; })()) out.push({i,t:String(new Date(D.d[i]*DAY).getUTCDate())}); } return out; } }
    const M=st.cache.mon||(st.cache.mon=b.map(x=>{ const d=new Date(x.t); return d.getUTCFullYear()*12+d.getUTCMonth(); })), perM=st.cache.pm||(st.cache.pm=Math.max(.9,b.length/Math.max(1,M[M.length-1]-M[0]+1))), sm=[1,2,3,6,12,24].find(s=>s*perM*w>=(narrow()?46:62))||60, sd=!D&&perM*w>=150?[1,2,3,5,10].find(s=>s*w>=40)||0:0;
    let ms=a; while(ms>0&&M[ms-1]===M[a]) ms--;
    for(let i=a;i<=z;i++){ if(i&&M[i]!==M[i-1]||!i) ms=i; if(i===ms&&i>0&&M[i]%12%sm===0&&(sm<=12||Math.floor(M[i]/12)%(sm/12)===0)) out.push({i,t:M[i]%12===0?String(M[i]/12):new Date(b[i].t).toLocaleDateString("en-GB",{month:"short",timeZone:"UTC"}),s:M[i]%12===0?2:1});
      else if(sd&&i>ms&&(i-ms)%sd===0&&!(function(){ for(let k=i+1;k<=i+Math.ceil(30/w);k++) if(b[k]&&M[k]!==M[i]) return true; return false; })()) out.push({i,t:String(new Date(b[i].t).getUTCDate())}); }
    return out; }

  /* earnings: the bar each report belongs to */
  function evIdx(e){ if(!intra()&&avgDt()>3*DAY) return Math.floor(tIdx(e.t+36e5)); return tIdx(e.t); }
  function evLayout(){ if(!lane()) return []; const y=st.H-TB-lane()/2, W=st.W-L.r, out=[]; let next=null;
    for(const e of st.events){ const x=xOf(evIdx(e)); if(e.next) next={e,x}; if(x>=8&&x<=W-8) out.push({e,x,y}); }
    let tight=false; for(let i=1;i<out.length;i++) if(out[i].x-out[i-1].x<19) tight=true; for(const o of out) o.dot=tight; if(next&&next.x>W-8){ out.push({e:next.e,x:W-34,y,pill:true}); return out.filter(o=>o.pill||o.x<W-76); } return out; }

  function colours(){ const t=performance.now(); if(!st._C||t-st._Ct>400){ st._Ct=t; st._C={bg:css(wrap,"--card"),line:css(wrap,"--line"),ink:css(wrap,"--ink"),fade:css(wrap,"--inkFade"),up:css(wrap,"--green"),dn:css(wrap,"--red"),gold:css(wrap,"--gold"),light:css(wrap,"--inkLight"),fill:css(wrap,"--card2")}; } return st._C; }
  const SHORT={Support:"S",Resistance:"R",Flip:"Flip"};

  function paint(){
    const W=st.W,H=st.H; if(!W||!H) return; const C=colours(), b=st.bars;
    ctx.setTransform(st.dpr,0,0,st.dpr,0,0); ctx.fillStyle=C.bg; ctx.fillRect(0,0,W,H);
    if(!b.length){ ctx.fillStyle=C.fade; ctx.font="13px "+FONT; const words=String(st.msg||"Loading…").split(" "); let ln="", y=40; for(const q of words){ if(ctx.measureText(ln+q).width>W-40){ ctx.fillText(ln,20,y); y+=19; ln=""; } ln+=q+" "; } ctx.fillText(ln,20,y); read(null); return; }
    const mh=mainH(), w=bw(), X1=W-L.r, fy=floorY(), nar=narrow();
    const a=Math.max(0,Math.floor(st.start)), z=Math.min(b.length-1,Math.ceil(st.start+st.n)), last=b[b.length-1], pc=b.length>1?b[b.length-2].c:last.o, dayUp=last.c>=pc;
    // grid
    const sp=R[1]-R[0], raw=sp/Math.max(3,Math.floor(mh/(nar?64:58))), mag=10**Math.floor(Math.log10(raw)), nice=[1,2,2.5,5,10].map(m=>m*mag).find(m=>m>=raw)||raw, GL=[];
    ctx.globalAlpha=.6; for(let p=Math.ceil(R[0]/nice)*nice;p<=R[1];p+=nice){ const y=yOf(p); if(y<L.t||y>mh) continue; line(L.l,px(y),X1,px(y),C.line,1/st.dpr); GL.push({y,t:fmt(p,nice>=1&&dec()>1&&p>=100?0:dec())}); }
    const TK=ticks(a,z); for(const t of TK) line(px(xOf(t.i)),L.t,px(xOf(t.i)),fy,C.line,1/st.dpr); ctx.globalAlpha=1;
    ctx.save(); ctx.beginPath(); ctx.rect(L.l,0,X1-L.l,mh); ctx.clip();
    // volume profile: shares traded at each price over the bars on screen, at the right edge of the candles.
    // With GEX shown the rows stand on its round prices (and halfway between them), so both read across.
    if(st.ind.vp&&!OPS().some(o=>o.full)){ const gb=st.ind.gexbars?gexBins():null; let step=gb?(sp/gb.bin<28?gb.bin/2:gb.bin):null;
      if(!step||sp/step>90||sp/step<12){ const r2=sp/45, mg=10**Math.floor(Math.log10(r2)); step=[1,2,2.5,5,10].map(m=>m*mg).find(m=>m>=r2)||r2; }
      const vp={}, base=Math.floor(R[0]/step);
      for(let i=a;i<=z;i++){ const x=b[i], v=x.v||0; if(!v||!(x.h>=x.l)) continue; const k0=Math.round(x.l/step), k1=Math.round(x.h/step), n=k1-k0+1; for(let k=k0;k<=k1;k++) vp[k]=(vp[k]||0)+v/n; }
      const ks=Object.keys(vp).map(Number).filter(k=>k>=base-1&&k*step<=R[1]+step), mx=Math.max(0,...ks.map(k=>vp[k]));
      if(mx>0){ const maxW=Math.min(220,plotW()*(nar?0.16:0.22)), poc=ks.reduce((p,k)=>vp[k]>vp[p]?k:p,ks[0]), hpx=Math.max(1.5,Math.abs(yOf(0)-yOf(step))*0.82);
        for(const k of ks){ const wv=vp[k]/mx*maxW; ctx.globalAlpha=k===poc?0.42:0.17; ctx.fillStyle=k===poc?C.gold:C.light; ctx.fillRect(X1-wv,yOf(k*step)-hpx/2,wv,hpx); }
        ctx.globalAlpha=1; } }
    // volume
    if(st.ind.vol){ let mv=0; for(let i=a;i<=z;i++) mv=Math.max(mv,b[i].v||0); if(mv>0){ ctx.globalAlpha=0.28; for(let i=a;i<=z;i++){ const h=(b[i].v||0)/mv*mh*0.13; ctx.fillStyle=b[i].c>=b[i].o?C.up:C.dn; ctx.fillRect(xOf(i)-w*0.35,mh-h,Math.max(1,w*0.7),h); } ctx.globalAlpha=1; } }
    // the day under the crosshair, and earnings days
    const CR=crossAt();
    if(CR&&b[CR.k]){ ctx.globalAlpha=.09; ctx.fillStyle=C.ink; ctx.fillRect(xOf(CR.k)-Math.max(w,3)/2,0,Math.max(w,3),mh); ctx.globalAlpha=1; }
    if(lane()) for(const o of evLayout()) if(!o.pill&&(!o.dot||st.ev===o.e)){ ctx.globalAlpha=st.ev===o.e?.9:.35; line(px(o.x),L.t,px(o.x),mh,st.ev===o.e?C.gold:C.fade,1,[2,4]); ctx.globalAlpha=1; }
    // indicators
    const c=st.cache.c||(st.cache.c=b.map(x=>x.c)), sc=st.cache, cached=(k,f)=>sc[k]||(sc[k]=f());
    const path=(arr,col,wd,dash)=>{ ctx.beginPath(); let on=false; for(let i=Math.max(0,a-1);i<=Math.min(b.length-1,z+1);i++){ const v=arr[i]; if(v==null){on=false;continue;} const x=xOf(i),y=yOf(v); on?ctx.lineTo(x,y):ctx.moveTo(x,y); on=true; } ctx.strokeStyle=col; ctx.lineWidth=wd||1.4; ctx.lineJoin="round"; ctx.setLineDash(dash||[]); ctx.stroke(); ctx.setLineDash([]); };
    if(st.ind.bb){ const bb=cached("bb",()=>boll(c,20,2)); path(bb.up,C.light,1,[3,3]); path(bb.lo,C.light,1,[3,3]); path(bb.mid,C.light,1); }
    if(st.ind.sma20) path(cached("s20",()=>sma(c,20)),lcol("sma20",C));
    if(st.ind.sma50) path(cached("s50",()=>sma(c,50)),lcol("sma50",C));
    if(st.ind.sma200) path(cached("s200",()=>sma(c,200)),lcol("sma200",C));
    if(st.ind.ema21) path(cached("e21",()=>ema(c,21)),lcol("ema21",C));
    if(st.ind.vwap&&intra()) path(cached("vw",()=>vwap(b)),lcol("vwap",C),1.6);
    // planned-trade zones (order ticket): shaded from ~25 bars back to the right edge
    if(st.zones.length){ const x0=xOf(Math.max(a,b.length-26)); for(const zn of st.zones){ const y1=yOf(zn.p1), y2=yOf(zn.p2), top=Math.max(L.t,Math.min(y1,y2)), bot=Math.min(mh,Math.max(y1,y2)); if(bot>top){ ctx.fillStyle=zn.c; ctx.fillRect(x0,top,X1-x0,bot-top); } } }
    // option trades (Phoenix): max-profit zone from today to expiry, break-evens dashed, expiry marked
    st._optTags=[]; const titleYs=[];
    if(OPS().length){ const n=b.length-1, xNow=xOf(n)+w*0.6;
      for(const o of OPS()){ if(o.full){ tradeZone(o,W,mh,xNow,w,C); continue; } const x1=Math.min(W-L.r-2,xOf(tIdx(o.expT))); const oi=o.openT?tIdx(o.openT):null, x0=oi!=null&&oi<=n?Math.max(L.l,xOf(oi)-w*0.5):xNow; if(x1<=x0) continue; const g=o.c||"63,191,119";
        const yA=o.hi==null||!isFinite(o.hi)?L.t:Math.max(L.t,yOf(o.hi)), yB=o.lo==null||!isFinite(o.lo)?mh:Math.min(mh,yOf(o.lo));
        if(yB>yA){ ctx.fillStyle=`rgba(${g},.08)`; ctx.fillRect(x0,yA,x1-x0,yB-yA); ctx.strokeStyle=`rgba(${g},.4)`; ctx.lineWidth=1; ctx.setLineDash([]); ctx.strokeRect(x0+.5,yA+.5,x1-x0-1,yB-yA-1); }
        for(const be of (o.be||[])){ const y=yOf(be); if(y<L.t||y>mh) continue; line(x0,y,x1,y,`rgba(${g},.9)`,1.2,[5,4]); st._optTags.push({p:be,txt:"BE "+fmt(be,dec()),bg:`rgba(${g},.95)`}); }
        const offR=xOf(tIdx(o.expT))>W-L.r-2; if(!offR) line(x1,L.t,x1,mh,C.fade,1,[4,4]); const dl=new Date(o.expT).toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"});
        ctx.font="11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; if(!offR&&(st.W>=600||x1-x0>60)) label("Exp "+dl,Math.max(x0,x1-ctx.measureText("Exp "+dl).width-10),mh-12,C.ink,C.bg);
        if(oi!=null&&oi<=n){ line(x0,yA,x0,yB,`rgba(${g},.9)`,2); }
        if(o.title&&yB>yA&&st.W>=600){ ctx.font="11px -apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif"; let t=o.title; const room=x1-x0-10; while(t.length>4&&ctx.measureText(t).width>room) t=t.slice(0,-2); if(t!==o.title) t=t.replace(/.$/,"…");
          let ty=yB-yA>34?Math.max(yA+12,L.t+30):Math.max(L.t+30,yA-10); while(titleYs.some(v=>Math.abs(v-ty)<13)) ty+=14; titleYs.push(ty); ctx.fillStyle=`rgba(${g},1)`; ctx.fillText(t,x0+5,ty+4); } } }
    // candles, on whole pixels so they stay sharp while the chart moves
    { const q=st.dpr, bodyW=Math.max(1/q,Math.floor(w*0.72*q)/q), wick=Math.max(1,Math.round(Math.min(1.4,w*0.2)*q))/q; for(const up of [true,false]){ ctx.fillStyle=up?C.up:C.dn; ctx.beginPath(); for(let i=a;i<=z;i++){ const k=b[i]; if((k.c>=k.o)!==up) continue; const x=xOf(i), yh=yOf(k.h), yl=yOf(k.l), y1=yOf(Math.max(k.o,k.c)), y2=yOf(Math.min(k.o,k.c)); ctx.rect(Math.round((x-wick/2)*q)/q,yh,wick,Math.max(1/q,yl-yh)); if(bodyW>wick) ctx.rect(Math.round((x-bodyW/2)*q)/q,Math.round(y1*q)/q,bodyW,Math.max(1/q,Math.round((y2-y1)*q)/q)); } ctx.fill(); } }
    // Phoenix levels
    const LL=[], AT=[];
    if(st.ind.levels) for(const lv of st.levels){ const y=yOf(lv.p), w0=String(lv.label||"").split(" ")[0], sh=nar&&SHORT[w0]; AT.push({y,txt:(sh?sh+" ":"")+fmt(lv.p,dec()),bg:lv.c,pr:sh?2:1}); if(y<L.t||y>mh) continue; ctx.globalAlpha=nar?.75:1; line(L.l,px(y),X1,px(y),lv.c,nar?1.2:lv.w||1.2,lv.dash); ctx.globalAlpha=1; if(lv.label&&!sh) LL.push({y:y-9<L.t+8?y+11:y-9,x:L.l+4,txt:lv.label,c:lv.c,pr:lv.w||1}); }
    // the price of now, over the whole width
    const yNow=yOf(last.c), now=yNow>=L.t&&yNow<=mh?px(yNow):null; if(now!=null) priceLine(L.l,X1,now,C);
    // trade marks
    if(st.ind.trades) for(const m of st.marks){
      const i=tIdx(m.t), x=xOf(i);
      if(m.kind==="line"){ const x0=Math.max(L.l,x), y=yOf(m.p); if(y>=L.t&&y<=mh){ line(x0,y,X1,y,m.c,1.4,m.dash); if(m.label) LL.push({y:y-9<L.t+8?y+11:y-9,x:x0+4,txt:m.label,c:m.c,pr:3}); } continue; }
      const y=yOf(m.p); if(x<L.l||x>X1) continue;
      ctx.fillStyle=m.c; ctx.beginPath(); if(m.kind==="buy"){ ctx.moveTo(x,y+4); ctx.lineTo(x-7,y+16); ctx.lineTo(x+7,y+16); } else { ctx.moveTo(x,y-4); ctx.lineTo(x-7,y-16); ctx.lineTo(x+7,y-16); } ctx.closePath(); ctx.fill();
      label(m.label,x+9,m.kind==="buy"?y+12:y-12,"rgba(0,0,0,.55)","#fff");
    }
    // left-hand line labels, spread so they never overlap; each sits on a soft background
    for(const g of [LL.filter(o=>o.x<=L.l+6),LL.filter(o=>o.x>L.l+6)]) for(const o of spread(g,14,L.t+8,mh-8,46)){ ctx.font="11px "+FONT; const tw=ctx.measureText(o.txt).width+8; ctx.globalAlpha=.82; ctx.fillStyle=C.bg; ctx.fillRect(o.x,o.y-8,tw,15); ctx.globalAlpha=1; ctx.fillStyle=o.c; ctx.fillText(o.txt,o.x+4,o.y+3); }
    // user drawings
    st.drawings.forEach((d,ix)=>drawShape(d,ix===st.sel,C));
    if(st.pending&&(st.pending.b||ONE.includes(st.pending.type))) drawShape(st.pending,true,C,true);
    ctx.restore();
    // the strip under the candles
    if(lane()){ const es=evLayout(); line(L.l,px(fy),X1,px(fy),C.line,1/st.dpr);
      for(const o of es){ const e=o.e, on=st.ev===e, col=e.next?C.gold:e.move==null?C.fade:e.move>=0?C.up:C.dn;
        if(o.pill){ ctx.font="600 11px "+FONT; const t=new Date(e.t).toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"})+" ›", tw=ctx.measureText(t).width+26; o.x0=X1-tw-2; ctx.strokeStyle=col; ctx.lineWidth=1.2; box(o.x0,o.y-9,tw,18,9); ctx.stroke(); ctx.fillStyle=col; ctx.fillText("E",o.x0+8,o.y+4); ctx.fillText(t,o.x0+20,o.y+4); continue; }
        if(o.dot&&!on){ ctx.beginPath(); ctx.arc(o.x,o.y,3.6,0,7); if(e.next){ ctx.strokeStyle=col; ctx.lineWidth=1.6; ctx.stroke(); } else { ctx.fillStyle=col; ctx.fill(); } continue; }
        const s=on?20:17; ctx.lineWidth=1.4; box(o.x-s/2,o.y-s/2,s,s,5.5); if(e.next){ ctx.fillStyle=C.bg; ctx.fill(); ctx.strokeStyle=col; ctx.stroke(); } else { ctx.fillStyle=col; ctx.fill(); }
        ctx.font="700 11px "+FONT; ctx.fillStyle=e.next?col:"#fff"; ctx.textAlign="center"; ctx.fillText("E",o.x,o.y+4); ctx.textAlign="left"; } }
    if(st.busy&&xOf(0)>L.l-plotW()*0.8){ ctx.font="500 12px "+FONT; ctx.fillStyle=C.fade; ctx.fillText("Loading older prices…",L.l+8,L.t+14); }
    // time axis
    ctx.textAlign="center"; for(const t of TK){ const x=xOf(t.i); if(x<16||x>X1-12) continue; ctx.font=(t.s?"600 ":"")+"11px "+FONT; ctx.fillStyle=t.s?C.light:C.fade; ctx.fillText(t.t,x,H-8); } ctx.textAlign="left";
    // axis tags
    for(const t of (st._optTags||[])) AT.push({y:yOf(t.p),txt:t.txt,bg:t.bg,pr:2});
    AT.push({y:yOf(last.c),txt:fmt(last.c,dec()),bg:dayUp?C.up:C.dn,pr:9});
    if(now!=null) priceLine(X1,W-gexW(),now,C);
    const ATs=around(AT,18,L.t+9,mh-9); ctx.font="11px "+FONT; ctx.fillStyle=C.fade;
    for(const g of GL) if(!ATs.some(o=>Math.abs(o.y-g.y)<15)) ctx.fillText(g.t,X1+6,g.y+4);
    const AX=W-gexW()-1; for(const o of ATs) label(o.txt,AX,o.y,o.bg,"#fff","right");
    drawGexPanel(C,now);
    // RSI, MACD and the comparison with SPY, each in its own strip
    { const P=panes(), ph=(fy-mh)/Math.max(1,P.length), k0=CR&&b[CR.k]?CR.k:Math.min(z,b.length-1);
      P.forEach((k,n)=>{ const top=mh+n*ph+20, bot=mh+(n+1)*ph-5, y0=mh+n*ph; line(L.l,px(y0),X1,px(y0),C.line,1); let ttl="", put=[];
        const plot=(arr,f,col,wd)=>{ ctx.beginPath(); let on=false; for(let i=Math.max(0,a-1);i<=z;i++){ const v=arr[i]; if(v==null||!isFinite(v)){ on=false; continue; } const x=xOf(i), y=f(v); on?ctx.lineTo(x,y):ctx.moveTo(x,y); on=true; } ctx.strokeStyle=col; ctx.lineWidth=wd||1.5; ctx.lineJoin="round"; ctx.stroke(); };
        ctx.save(); ctx.beginPath(); ctx.rect(L.l,top-4,X1-L.l,bot-top+8); ctx.clip();
        if(k==="rsi"){ const r=cached("rsi",()=>rsi(c,14)), ry=v=>top+(90-v)/80*(bot-top); for(const v of [30,70]){ line(L.l,px(ry(v)),X1,px(ry(v)),C.line,1,[3,3]); put.push([ry(v),String(v)]); } plot(r,ry,"#B07CE8"); const v=r[k0]; ttl="RSI 14  "+fmt(v,0)+(v>=70?", stretched up":v<=30?", stretched down":""); }
        else if(k==="macd"){ const q=cached("macd",()=>macd(c)); let mx=1e-9; for(let i=a;i<=z;i++) for(const v of [q.m[i],q.s[i],q.m[i]==null||q.s[i]==null?null:(q.m[i]-q.s[i])]) if(v!=null) mx=Math.max(mx,Math.abs(v)); const my=v=>(top+bot)/2-v/mx*(bot-top)/2;
          for(let i=a;i<=z;i++) if(q.s[i]!=null){ const h=q.m[i]-q.s[i]; ctx.globalAlpha=.45; ctx.fillStyle=h>=0?C.up:C.dn; ctx.fillRect(xOf(i)-w*.35,Math.min(my(0),my(h)),Math.max(1,w*.7),Math.max(.6,Math.abs(my(h)-my(0)))); } ctx.globalAlpha=1; line(L.l,px(my(0)),X1,px(my(0)),C.line,1); plot(q.m,my,"#3B8BFF"); plot(q.s,my,"#E08A3C",1.2); put.push([my(0),"0"]);
          const m=q.m[k0], g=q.s[k0]; ttl="MACD  "+(m==null||g==null?"--":(m>=g?"above":"below")+" its signal line"); }
        else { const T=st.cmp&&st.cmp.tf===st.tf&&!intra()?st.cmp.by:null; if(!T) ttl=intra()?"Against SPY: 1D, 1W and 1M only":"Against SPY: loading"; else { const r=cached("rel"+st.cmp.id,()=>{ let l=null; return b.map(x=>{ const v=T[dayKey(x.t)]; if(v) l=v; return l?x.c/l:null; }); }); let lo=Infinity, hi=-Infinity, f0=null; for(let i=a;i<=z;i++) if(r[i]!=null){ if(f0==null&&xOf(i)>=L.l) f0=r[i]; lo=Math.min(lo,r[i]); hi=Math.max(hi,r[i]); } const s2=(hi-lo)||1, y=v=>bot-(v-lo)/s2*(bot-top), d=r[k0]!=null&&f0?(r[k0]/f0-1)*100:null; if(f0!=null) line(L.l,px(y(f0)),X1,px(y(f0)),C.line,1,[3,3]); plot(r,y,"#3FBFB0",1.7); ttl="Against SPY  "+(d==null?"--":(d>=0?"+":"−")+fmt(Math.abs(d),1)+"%"+(CR?" by this day":" on screen")); } }
        ctx.restore(); ctx.font="11px "+FONT; ctx.fillStyle=C.fade; for(const [y,t] of put) ctx.fillText(t,X1+6,y+4); ctx.font="500 11px "+FONT; ctx.fillStyle=C.light; ctx.fillText(ttl,L.l+6,y0+14); }); }
    // crosshair: the day on the time axis, the price and its distance from now on the price axis
    if(CR){ const x=xOf(CR.k), y=CR.y; line(px(x),L.t,px(x),H-TB,C.light,1,[4,3]);
      if(y<=mh){ line(L.l,px(y),X1,px(y),C.light,1,[4,3]); const p=pOf(y), d=(p/last.c-1)*100, t1=fmt(p,dec()), t2=`${d>=0?"+":"−"}${fmt(Math.abs(d),1)}%`; ctx.font="600 11.5px "+FONT; const tw=Math.max(ctx.measureText(t1).width+12,L.r-gexW()-2), ty=clamp(y-16,0,mh-32); ctx.fillStyle=C.ink; box(AX-tw,ty,tw,32,6); ctx.fill(); ctx.fillStyle=C.bg; ctx.textAlign="center"; ctx.fillText(t1,AX-tw/2,ty+13); ctx.font="500 10.5px "+FONT; ctx.globalAlpha=.75; ctx.fillText(t2,AX-tw/2,ty+26); ctx.globalAlpha=1; ctx.textAlign="left"; }
      const t=iTime(CR.k), D=new Date(t), dl=o=>D.toLocaleDateString("en-GB",{...o,timeZone:"UTC"}), ds=intra()?NY(t,{day:"numeric",month:"short",year:"2-digit",hour:"2-digit",minute:"2-digit"}):st.tf==="1M"?dl({month:"long",year:"numeric"}):st.tf==="1W"?"Week of "+dl({day:"numeric",month:"short",year:"2-digit"}):dl({weekday:"short",day:"numeric",month:"short",year:"2-digit"}); ctx.font="600 11.5px "+FONT; const tw=ctx.measureText(ds).width+16, tx=clamp(x-tw/2,2,X1-tw-2); ctx.fillStyle=C.ink; box(tx,H-TB+2,tw,20,6); ctx.fill(); ctx.fillStyle=C.bg; ctx.fillText(ds,tx+8,H-TB+16); }
    read(CR);
  }
  /* where the crosshair stands: always on a bar, free in price */
  function crossAt(){ const c=st.cross; if(!c||!st.bars.length) return null; return {k:clamp(Math.round(iOf(c.x)),Math.ceil(st.start-.5),Math.floor(st.start+st.n-.5)),y:clamp(c.y,L.t,st.H-TB)}; }
  function read(CR){ if(!st.onRead) return; const b=st.bars; if(!b.length){ st._rk=null; st.onRead(null); return; }
    const k=CR?clamp(CR.k,0,b.length-1):b.length-1, x=b[k], e=CR?evUnder(CR):null, id=[st.sym,st.tf,k,!!CR,x.c,x.h,x.l,x.v,b.length,e?e.d:""].join("|"); if(id===st._rk) return; st._rk=id;
    st.onRead({bar:x,prev:k?b[k-1]:null,on:!!CR,intra:intra(),dec:dec(),tf:st.tf});
    if(CR&&!(st._evTap&&st.ev)){ if(e){ clearTimeout(st._evT); st._evc=true; pickEvent(e); } else if(st._evc) evLeave(); } }
  /* THE EARNINGS CARD WITH A MOUSE (1 Jan 2027, Gabriel: "it disappears before I can click it"). Passing over a day shows its card. It stays for half a
     second after the mouse has left the day, and for as long as the mouse is on the card, so its button can be reached. A click on the day or its E keeps
     it open until the next click. With a finger nothing changes: the card goes with the crosshair */
  function evUnder(CR){ const d=st._ms&&lane()&&CR.y>=floorY()&&st.cross?evLayout().filter(o=>!o.pill).map(o=>[Math.abs(o.x-st.cross.x),o.e]).sort((a,b)=>a[0]-b[0])[0]:null; return d&&d[0]<12?d[1]:st.events.find(q=>!q.next&&Math.round(evIdx(q))===CR.k)||null; }
  function evLeave(){ clearTimeout(st._evT); const off=()=>{ if(st._evTap||st._evIn) return; st._evc=false; pickEvent(null); }; if(st._ms) st._evT=setTimeout(off,500); else off(); }
  function evPin(e){ clearTimeout(st._evT); st._evTap=!!e; st._evc=false; pickEvent(e); }
  function pickEvent(e){ if(st.ev===e) return; st.ev=e; st.onEvent&&st.onEvent(e); draw(); }
  const dateOf=t=>intra()?NY(t,{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}):new Date(t).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"2-digit",timeZone:"UTC"}), volT=v=>v>=1e9?fmt(v/1e9,2)+"B":v>=1e6?fmt(v/1e6,0)+"M":v>=1e3?fmt(v/1e3,0)+"K":fmt(v,0);
  const idxs=d=>{ const N=st.bars.length-1, i=clamp(Math.round(tIdx(d.a.t)),0,N), j=clamp(Math.round(tIdx(d.b.t)),0,N); return [Math.min(i,j),Math.max(i,j)]; };
  /* the average price paid from one day on: every bar's typical price, weighted by its volume */
  function avwap(t){ const b=st.bars, out=[]; let pv=0, v=0, s=0, n=0; for(let i=clamp(Math.round(tIdx(t)),0,b.length-1);i<b.length;i++){ const x=b[i], q=(x.h+x.l+x.c)/3; pv+=q*(x.v||0); v+=x.v||0; s+=q; n++; out.push({i,v:v>0?pv/v:s/n}); } return out; }
  /* the straight line that fits the closes best between two days, and how far they stray from it */
  function regress(d){ const [i0,i1]=idxs(d), n=i1-i0+1; if(n<3) return null; let sx=0,sy=0,xx=0,xy=0,yy=0; for(let i=i0;i<=i1;i++){ const y=st.bars[i].c; sx+=i; sy+=y; xx+=i*i; xy+=i*y; yy+=y*y; } const m=(n*xy-sx*sy)/((n*xx-sx*sx)||1), k=(sy-m*sx)/n; let e=0; for(let i=i0;i<=i1;i++) e+=(st.bars[i].c-m*i-k)**2; const tot=yy-sy*sy/n; return {i0,i1,m,sd:Math.sqrt(e/n),r2:tot>0?Math.max(0,1-e/tot):0,at:i=>m*i+k}; }
  /* shares traded at each price between two days */
  function volRange(d){ const [i0,i1]=idxs(d); if(i1<=i0) return null; let lo=Infinity,hi=-Infinity,tot=0; for(let i=i0;i<=i1;i++){ const x=st.bars[i]; lo=Math.min(lo,x.l); hi=Math.max(hi,x.h); tot+=x.v||0; } if(!tot||hi<=lo) return null; const r=(hi-lo)/26, g=10**Math.floor(Math.log10(r)), step=[1,2,2.5,5,10].map(m=>m*g).find(m=>m>=r)||r, by={}; for(let i=i0;i<=i1;i++){ const x=st.bars[i], a=Math.round(x.l/step), z=Math.round(x.h/step); for(let k=a;k<=z;k++) by[k]=(by[k]||0)+(x.v||0)/(z-a+1); } const rows=Object.entries(by).map(([k,v])=>[+k,v]), top=rows.reduce((p,q)=>q[1]>p[1]?q:p,rows[0]); return {i0,i1,lo,hi,tot,step,rows,poc:top[0],mx:top[1]}; }
  /* a channel's second line: where the bars in between reached furthest from the first one, until it is dragged somewhere else */
  function chW(d){ if(d.w!=null) return d.w; const [i0,i1]=idxs(d), a=tIdx(d.a.t), z=tIdx(d.b.t), at=i=>z===a?d.a.p:d.a.p+(d.b.p-d.a.p)*(i-a)/(z-a); let up=0, dn=0; for(let i=i0;i<=i1;i++){ up=Math.max(up,st.bars[i].h-at(i)); dn=Math.min(dn,st.bars[i].l-at(i)); } return up>=-dn?up:dn; }
  let H3=null;                                                    // the third handle of the shape being drawn
  function drawShape(d,sel,C,ghost){ H3=null;
    const col=d.c||st.color, A=d.a&&{x:xOf(tIdx(d.a.t)),y:yOf(d.a.p)}, B=d.b&&{x:xOf(tIdx(d.b.t)),y:yOf(d.b.p)}, X1=st.W-L.r, dim="rgba(20,20,22,.78)";
    ctx.globalAlpha=ghost?0.8:1;
    if(d.type==="vline"){ const x=A.x; line(px(x),L.t,px(x),mainH(),col,1.6); label(dateOf(d.a.t),x,L.t+11,col,"#fff","center"); }
    else if(d.type==="avwap"){ const V=avwap(d.a.t); if(V.length){ ctx.beginPath(); V.forEach((o,i)=>{ const x=xOf(o.i), y=yOf(o.v); i?ctx.lineTo(x,y):ctx.moveTo(x,y); }); ctx.strokeStyle=col; ctx.lineWidth=2; ctx.lineJoin="round"; ctx.stroke(); A.y=yOf(V[0].v); const e=V[V.length-1], x=Math.min(X1-4,xOf(e.i)); label(`Average price since ${dateOf(d.a.t)}  ${fmt(e.v,dec())}`,x,clamp(yOf(e.v)+(st.bars[st.bars.length-1].c>=e.v?14:-14),L.t+9,mainH()-9),col,"#fff","right"); } }
    else if(d.type==="brush"){ const P=d.pts||[]; if(P.length>1){ ctx.beginPath(); P.forEach((q,i)=>{ const x=xOf(tIdx(q.t)), y=yOf(q.p); if(!i) ctx.moveTo(x,y); else { const q0=P[i-1], x0=xOf(tIdx(q0.t)), y0=yOf(q0.p); ctx.quadraticCurveTo(x0,y0,(x+x0)/2,(y+y0)/2); } }); ctx.strokeStyle=col; ctx.lineWidth=2.4; ctx.lineCap=ctx.lineJoin="round"; ctx.stroke(); ctx.lineCap="butt"; } }
    else if(d.type==="arrow"){ if(B){ line(A.x,A.y,B.x,B.y,col,2.2); const g=Math.atan2(B.y-A.y,B.x-A.x); ctx.fillStyle=col; ctx.beginPath(); ctx.moveTo(B.x+Math.cos(g)*3,B.y+Math.sin(g)*3); ctx.lineTo(B.x-13*Math.cos(g-.42),B.y-13*Math.sin(g-.42)); ctx.lineTo(B.x-13*Math.cos(g+.42),B.y-13*Math.sin(g+.42)); ctx.closePath(); ctx.fill(); } }
    else if(d.type==="channel"&&B){ const w=chW(d), y1=yOf(d.a.p+w), y2=yOf(d.b.p+w); ctx.fillStyle=col; ctx.globalAlpha=.1; ctx.beginPath(); ctx.moveTo(A.x,A.y); ctx.lineTo(B.x,B.y); ctx.lineTo(B.x,y2); ctx.lineTo(A.x,y1); ctx.closePath(); ctx.fill(); ctx.globalAlpha=1; line(A.x,A.y,B.x,B.y,col,2); line(A.x,y1,B.x,y2,col,2); line(A.x,(A.y+y1)/2,B.x,(B.y+y2)/2,col,1,[4,4]); H3={x:(A.x+B.x)/2,y:(y1+y2)/2}; }
    else if(d.type==="regress"&&B){ const g=regress(d); if(g){ const x1=xOf(g.i0), x2=xOf(g.i1), q=k=>[yOf(g.at(g.i0)+k*g.sd),yOf(g.at(g.i1)+k*g.sd)]; const [u1,u2]=q(2), [l1,l2]=q(-2), [m1,m2]=q(0); ctx.fillStyle=col; ctx.globalAlpha=.1; ctx.beginPath(); ctx.moveTo(x1,u1); ctx.lineTo(x2,u2); ctx.lineTo(x2,l2); ctx.lineTo(x1,l1); ctx.closePath(); ctx.fill(); ctx.globalAlpha=1; line(x1,u1,x2,u2,col,1.4); line(x1,l1,x2,l2,col,1.4); line(x1,m1,x2,m2,col,1.8,[5,4]);
      A.x=x1; A.y=m1; B.x=x2; B.y=m2; const mo=g.m*(30.4*DAY/avgDt())/g.at(g.i1)*100; label(intra()?`${g.m>=0?"Rising":"Falling"}, fits ${Math.round(g.r2*100)}%`:`${mo>=0?"+":"−"}${fmt(Math.abs(mo),1)}% a month, fits ${Math.round(g.r2*100)}%`,(x1+x2)/2,clamp(Math.min(u1,u2)-12,L.t+9,mainH()-9),col,"#fff","center"); } }
    else if(d.type==="vrange"&&B){ const g=volRange(d); if(g){ const x1=xOf(g.i0-.5), x2=xOf(g.i1+.5), yt=yOf(g.hi), yb=yOf(g.lo); ctx.fillStyle=col; ctx.globalAlpha=.07; ctx.fillRect(x1,yt,x2-x1,yb-yt); const mw=(x2-x1)*.7, hp=Math.max(1.5,Math.abs(yOf(0)-yOf(g.step))*.84); for(const [k,v] of g.rows){ ctx.globalAlpha=k===g.poc?.85:.42; ctx.fillRect(x1,yOf(k*g.step)-hp/2,v/g.mx*mw,hp); } ctx.globalAlpha=1; line(x1,yOf(g.poc*g.step),Math.max(x2,X1),yOf(g.poc*g.step),col,1.4,[5,4]); label(`Most traded ${fmt(g.poc*g.step,dec())}, ${volT(g.tot)} shares`,(x1+x2)/2,clamp(yt-12,L.t+9,mainH()-9),col,"#fff","center"); A.x=x1; B.x=x2; A.y=B.y=(yt+yb)/2; } }
    else if(d.type==="hline"){ line(L.l,px(A.y),X1,px(A.y),col,1.6); label(fmt(d.a.p,dec()),X1-4,A.y-11,col,"#fff","right"); }
    else if(d.type==="trend"||d.type==="ray"){ if(!B){ctx.globalAlpha=1;return;} let x2=B.x,y2=B.y; if(d.type==="ray"&&B.x!==A.x){ const m=(B.y-A.y)/(B.x-A.x), dir=B.x>A.x?1:-1; x2=dir>0?st.W:0; y2=A.y+m*(x2-A.x); } line(A.x,A.y,x2,y2,col,2); }
    else if(d.type==="rect"&&B){ ctx.fillStyle=col; ctx.globalAlpha=(ghost?0.8:1)*0.15; ctx.fillRect(Math.min(A.x,B.x),Math.min(A.y,B.y),Math.abs(B.x-A.x),Math.abs(B.y-A.y)); ctx.globalAlpha=ghost?0.8:1; ctx.strokeStyle=col; ctx.lineWidth=1.4; ctx.strokeRect(Math.min(A.x,B.x),Math.min(A.y,B.y),Math.abs(B.x-A.x),Math.abs(B.y-A.y)); }
    else if(d.type==="fib"&&B){ const x1=Math.min(A.x,B.x), x2=Math.max(A.x,B.x,X1); for(const f of FIB){ const p=d.b.p+(d.a.p-d.b.p)*f, y=yOf(p); line(x1,px(y),x2,px(y),col,1,f===0||f===1?[]:[4,3]); ctx.font="11px "+FONT; ctx.fillStyle=col; ctx.fillText(`${f*100}%  ${fmt(p,dec())}`,Math.max(x1,L.l)+4,y-4); } line(A.x,A.y,B.x,B.y,col,1,[2,3]); }
    else if(d.type==="measure"&&B){ const dp=d.b.p-d.a.p, pc=dp/d.a.p*100, n=Math.round(tIdx(d.b.t)-tIdx(d.a.t)), c2=dp>=0?C.up:C.dn, x0=Math.min(A.x,B.x), y0=Math.min(A.y,B.y), bw_=Math.abs(B.x-A.x), bh=Math.abs(B.y-A.y);
      ctx.fillStyle=c2; ctx.globalAlpha=0.14; ctx.fillRect(x0,y0,bw_,bh); ctx.globalAlpha=1; const mx=x0+bw_/2; line(mx,A.y,mx,B.y,c2,1.4); const h=B.y>A.y?-5:5; if(bh>12){ line(mx-4,B.y+h,mx,B.y,c2,1.4); line(mx+4,B.y+h,mx,B.y,c2,1.4); } line(x0,px(A.y),x0+bw_,px(A.y),c2,1); line(x0,px(B.y),x0+bw_,px(B.y),c2,1);
      const t1=`${dp>=0?"+":"−"}${fmt(Math.abs(pc),2)}%`, unit=intra()?"bars":avgDt()>20*DAY?"months":avgDt()>3*DAY?"weeks":"trading days", t2=`${dp>=0?"+":"−"}$${fmt(Math.abs(dp),dec())} in ${Math.abs(n)} ${unit}`; ctx.font="500 12px "+FONT; let vt=0; { const [i0,i1]=idxs(d); for(let i=i0;i<=i1;i++) vt+=st.bars[i].v||0; } const h3=vt?15:0, tw=ctx.measureText(t2).width+20, up=B.y<A.y, ty=clamp(up?B.y-46-h3:B.y+8,L.t+2,mainH()-42-h3), tx=clamp(mx-tw/2,4,X1-tw-4);
      ctx.fillStyle=c2; box(tx,ty,tw,38+h3,8); ctx.fill(); ctx.fillStyle="#fff"; ctx.textAlign="center"; ctx.fillText(t2,tx+tw/2,ty+31); if(vt) ctx.fillText(volT(vt)+" shares traded",tx+tw/2,ty+46); ctx.font="700 14px "+FONT; ctx.fillText(t1,tx+tw/2,ty+16); ctx.textAlign="left"; }
    else if(d.type==="long"&&B){ const e=d.a.p, s=d.b.p, r=e-s, tp=e+2*r, x1=Math.min(A.x,B.x), x2=Math.max(B.x,A.x,x1+90); ctx.globalAlpha=0.16; ctx.fillStyle=C.up; ctx.fillRect(x1,Math.min(yOf(tp),yOf(e)),x2-x1,Math.abs(yOf(e)-yOf(tp))); ctx.fillStyle=C.dn; ctx.fillRect(x1,Math.min(yOf(e),yOf(s)),x2-x1,Math.abs(yOf(s)-yOf(e))); ctx.globalAlpha=1;
      line(x1,yOf(e),x2,yOf(e),C.ink,1.2); line(x1,yOf(s),x2,yOf(s),C.dn,1.4); line(x1,yOf(tp),x2,yOf(tp),C.up,1.4); const o=r>=0?-1:1;
      label(`2R  ${fmt(tp,dec())}  ${r>=0?"+":"−"}${fmt(Math.abs(r*2/e*100),1)}%`,x1+3,yOf(tp)+o*11,dim,"#fff"); label(`${r>=0?"Entry":"Short entry"} ${fmt(e,dec())}`,x1+3,yOf(e)+o*11,dim,"#fff"); label(`Stop ${fmt(s,dec())}  1R ${fmt(Math.abs(r),dec())}`,x1+3,yOf(s)-o*11,dim,"#fff"); }
    else if(d.type==="text"){ if(d.text){ ctx.font="600 13px "+FONT; ctx.fillStyle=col; ctx.fillText(d.text,A.x+7,A.y-6); } ctx.fillStyle=col; ctx.beginPath(); ctx.arc(A.x,A.y,3,0,7); ctx.fill(); }
    if(sel&&!ghost||ghost&&st.drag){ ctx.fillStyle=C.bg; ctx.strokeStyle=col; ctx.lineWidth=2; for(const P of d.type==="brush"?[]:[d.type==="hline"?{x:L.l+plotW()/2,y:A.y}:d.type==="vline"?{x:A.x,y:L.t+(mainH()-L.t)/2}:A,B,H3]) if(P){ ctx.beginPath(); ctx.arc(P.x,P.y,st.coarse?8:5.5,0,7); ctx.fill(); ctx.stroke(); } }
    ctx.globalAlpha=1;
  }

  /* ---------- hit testing ---------- */
  function segDist(px_,py,x1,y1,x2,y2){ const dx=x2-x1,dy=y2-y1,l=dx*dx+dy*dy; let t=l?((px_-x1)*dx+(py-y1)*dy)/l:0; t=clamp(t,0,1); return Math.hypot(px_-x1-t*dx,py-y1-t*dy); }
  function hit(x,y,T){ const h=T?24:9, s=T?16:6;
    const order=st.drawings.map((_,k)=>k).reverse(); if(st.sel>=0) order.unshift(st.sel);                     // the selected one first, so its handles are never covered
    for(const k of order){ const d=st.drawings[k], A={x:xOf(tIdx(d.a.t)),y:yOf(d.a.p)}, B=d.b&&{x:xOf(tIdx(d.b.t)),y:yOf(d.b.p)}, ty=d.type, near=P=>P&&Math.hypot(x-P.x,y-P.y)<h; let band=null;
      if(ty==="regress"){ const g=regress(d); if(!g) continue; A.x=xOf(g.i0); A.y=yOf(g.at(g.i0)); B.x=xOf(g.i1); B.y=yOf(g.at(g.i1)); if(x>A.x&&x<B.x) band=Math.abs(y-yOf(g.at(iOf(x))))<=Math.abs(yOf(0)-yOf(2*g.sd))+4; if(tIdx(d.a.t)>tIdx(d.b.t)){ const q={...A}; A.x=B.x; A.y=B.y; B.x=q.x; B.y=q.y; } }
      if(ty==="vrange"){ const g=volRange(d); if(!g) continue; const m=(yOf(g.hi)+yOf(g.lo))/2, f=tIdx(d.a.t)<=tIdx(d.b.t); A.x=xOf(f?g.i0-.5:g.i1+.5); B.x=xOf(f?g.i1+.5:g.i0-.5); A.y=B.y=m; band=x>Math.min(A.x,B.x)&&x<Math.max(A.x,B.x)&&y>yOf(g.hi)-4&&y<yOf(g.lo)+4; }
      if(ty==="avwap"){ const V=avwap(d.a.t); if(!V.length) continue; A.y=yOf(V[0].v); const o=V[Math.round(iOf(x))-V[0].i]; band=!!o&&Math.abs(y-yOf(o.v))<s; }
      if(ty==="brush"){ const P=(d.pts||[]).map(q=>[xOf(tIdx(q.t)),yOf(q.p)]); if(P.some((q,i)=>i&&segDist(x,y,P[i-1][0],P[i-1][1],q[0],q[1])<s)) return {k,h:"body"}; continue; }
      if(ty==="channel"){ const w=chW(d), w0=yOf(d.a.p+w)-A.y; if(near({x:(A.x+B.x)/2,y:(A.y+B.y)/2+w0})) return {k,h:"c"}; if(!near(A)&&!near(B)&&x>=Math.min(A.x,B.x)&&x<=Math.max(A.x,B.x)){ const m=A.y+(B.y-A.y)*(x-A.x)/((B.x-A.x)||1); band=y>=Math.min(m,m+w0)-s/2&&y<=Math.max(m,m+w0)+s/2; } }
      if(near(B)) return {k,h:"b"}; if(ty!=="hline"&&ty!=="vline"&&near(A)) return {k,h:"a"};
      if(band) return {k,h:"body",area:ty!=="avwap"};
      if(ty==="hline"&&Math.abs(y-A.y)<s&&x<st.W-L.r) return {k,h:"body"}; if(ty==="vline"&&Math.abs(x-A.x)<s&&y<mainH()) return {k,h:"body"};
      if(ty==="text"&&x>=A.x-6&&x<=A.x+160&&y>=A.y-24&&y<=A.y+8) return {k,h:"body"};
      if(B&&["trend","ray","fib","arrow"].includes(ty)&&segDist(x,y,A.x,A.y,B.x,B.y)<s) return {k,h:"body"};
      if(B&&["rect","long","measure"].includes(ty)){ const ys=[A.y,B.y].concat(ty==="long"?[yOf(3*d.a.p-2*d.b.p)]:[]); if(x>=Math.min(A.x,B.x)-4&&x<=Math.max(A.x,B.x,ty==="long"?Math.min(A.x,B.x)+90:-1e9)+4&&y>=Math.min(...ys)-4&&y<=Math.max(...ys)+4) return {k,h:"body",area:true}; }
    }
    return null; }

  /* ---------- interaction ---------- */
  const pos=e=>{ const r=cv.getBoundingClientRect(); return {x:e.clientX-r.left,y:e.clientY-r.top}; };
  const ptAt=(x,y)=>snap(iOf(x),pOf(y));
  const ONE=["hline","text","vline","avwap"], HINT={vline:"Drag to the day, then let go",avwap:"Tap the day to start from",brush:"Draw with your finger",arrow:"Drag from the tail to the point",channel:"Drag along one side, the other side fits itself",regress:"Drag across the days to fit a trend through",vrange:"Drag across the days to see the volume at each price",trend:"Drag from the start of the line to its end",ray:"Drag along the direction of the ray",hline:"Drag to the price, then let go",rect:"Drag from one corner to the other",fib:"Drag from the start of the move to its end",measure:"Drag from one point to another",long:"Drag from the entry to the stop",text:"Tap where the note goes"};
  function finish(d){ st.drawings.push(d); st.pending=null; pick(st.sticky?-1:st.drawings.length-1); save(); if(!st.sticky) setTool("cursor"); draw(); }
  const clearCross=()=>{ if(st.cross){ st.cross=null; touchMode(); draw(); } if(st.ev&&!st._evTap){ st._evc=false; pickEvent(null); } };
  function touchMode(){ cv.style.touchAction=st.full||(st.cross&&st.cross.pin)||st.tool!=="cursor"?"none":"pan-y"; }
  let hold=0, moved=false, P0=null, vs=[], tap={t:0,x:0,y:0};
  const pinchBase=()=>{ const [p,q]=[...st.pointers.values()]; st.pinch={d:Math.max(30,Math.hypot(p.x-q.x,p.y-q.y)),n:st.n,i:st.start+((p.x+q.x)/2-L.l)/bw()}; };
  function showCross(x,y){ st.cross={x:clamp(x,L.l,st.W-L.r-1),y,pin:true}; touchMode(); draw(); }

  cv.addEventListener("pointerdown",e=>{
    if(e.button>0) return; const T=e.pointerType!=="mouse", P=pos(e); st._ms=!T; if(st.coarse!==T) st.coarse=T; try{ cv.focus({preventScroll:true}); cv.setPointerCapture(e.pointerId); }catch(x){}
    st.pointers.set(e.pointerId,P); st.vx=0; st.anim=null; clearTimeout(hold);
    if(st.pointers.size===2){ st.drag=null; st.pending=null; moved=true; pinchBase(); return; } if(st.pointers.size>2) return;
    moved=false; P0={...P,t:e.timeStamp}; vs=[[e.timeStamp,P.x]]; if(!st.bars.length||P.x>st.W-gexW()&&gexW()) return;
    if(lane()&&P.y>=floorY()&&P.y<st.H-TB){ st.drag={mode:"lane"}; return; }
    if(P.x>st.W-L.r&&(st.full||!T)){ st.drag={mode:"yscale",y:P.y,R:[...R]}; return; }
    if(P.y>=st.H-TB&&(st.full||!T)){ st.drag={mode:"xscale",x:P.x,n:st.n,end:st.start+st.n}; return; }
    if(st.tool==="brush"){ const pt={t:iTime(iOf(P.x)),p:pOf(P.y)}; st.pending={type:"brush",a:pt,b:pt,pts:[pt],c:st.color}; st.drag={mode:"draw"}; draw(); return; }
    if(st.tool!=="cursor"){ const pt=ptAt(P.x,P.y); if(st.pending&&st.pending.wait){ st.pending.b=pt; st.pending.wait=false; st.drag={mode:"draw",second:true}; } else { st.pending={type:st.tool,a:pt,c:st.color}; st.drag={mode:"draw"}; } draw(); return; }
    st._tapHit=null;
    if(st.full||!T){ const h=hit(P.x,P.y,T); if(h&&h.h==="body"&&st.sel!==h.k&&(T||h.area)){ st._tapHit=h.k; }                 // a tap selects it, a drag still moves the chart
      else if(h){ pick(h.k); const d=st.drawings[h.k]; st.drag={mode:h.h,k:h.k,x:P.x,y:P.y,orig:JSON.parse(JSON.stringify(d))}; st.cross=null; draw(); return; } }
    if(st.sel>=0&&st._tapHit==null) pick(-1);
    if(T&&st.cross&&st.cross.pin){ st.drag={mode:"cross",x:P.x,y:P.y,cx:st.cross.x,cy:st.cross.y}; return; }
    st.drag={mode:"pan",x:P.x,y:P.y,start:st.start,R:[...R]};
    if(T) hold=setTimeout(()=>{ if(!moved&&st.drag&&st.drag.mode==="pan"){ showCross(P.x,P.y); st.drag={mode:"cross",x:P.x,y:P.y,cx:P.x,cy:P.y,held:true}; } },240);
    draw();
  });
  cv.addEventListener("pointermove",e=>{
    const P=pos(e), T=e.pointerType!=="mouse"; st._ms=!T; if(st.pointers.has(e.pointerId)) st.pointers.set(e.pointerId,P);
    if(st.pinch&&st.pointers.size>=2){ const [p,q]=[...st.pointers.values()], d=Math.max(30,Math.hypot(p.x-q.x,p.y-q.y)); st.n=lim(st.pinch.n*st.pinch.d/d); st.start=st.pinch.i-((p.x+q.x)/2-L.l)/bw(); const [a,z]=span(); st.start=clamp(st.start,a,z); draw(); return; }
    if(!T){ st.cross=st.drag&&st.drag.mode!=="draw"&&st.drag.mode!=="pan"||P.x>st.W-L.r||P.y>st.H-TB?null:{x:P.x,y:P.y}; if(st.pending&&st.pending.wait) st.pending.b=ptAt(P.x,P.y); }
    const g=st.drag; if(!g){ if(!T) draw(); return; }
    if(P0&&!moved&&Math.hypot(P.x-P0.x,P.y-P0.y)>(T?6:3)){ moved=true; clearTimeout(hold); if(T&&!st.full&&g.mode==="pan"&&Math.abs(P.y-P0.y)>Math.abs(P.x-P0.x)){ st.drag=null; draw(); return; }   // up or down: that is the page scrolling
      if(g.mode==="pan"){ g.x=P.x; g.y=P.y; } else if(g.mode==="cross"){ g.x=P.x; g.y=P.y; } }
    if(!moved&&g.mode!=="draw") return;
    if(g.mode==="pan"){ let s=g.start-(P.x-g.x)/bw(); const [a,z]=span(), rub=o=>o*0.32; s=s<a?a+rub(s-a):s>z?z+rub(s-z):s; st.start=s; vs.push([e.timeStamp,P.x]); while(vs.length>2&&e.timeStamp-vs[0][0]>90) vs.shift();
      if(st.yMode==="manual"){ const dp=(P.y-g.y)/(mainH()-L.t)*(g.R[1]-g.R[0]); st.yLo=g.R[0]+dp; st.yHi=g.R[1]+dp; } }
    else if(g.mode==="cross"){ let x=g.cx+(P.x-g.x); const X=st.W-L.r-2, o=x<L.l+2?x-L.l-2:x>X?x-X:0; if(o){ const [a,z]=span(); st.start=clamp(st.start+o/bw(),a,z); g.x+=o; x-=o; }          // at the edge the days keep coming
      st.cross.x=x; st.cross.y=clamp(g.cy+(P.y-g.y),L.t,mainH()); }
    else if(g.mode==="yscale"){ st.yMode="manual"; const f=Math.exp((P.y-g.y)/180), mid=(g.R[0]+g.R[1])/2, half=(g.R[1]-g.R[0])/2*f; st.yLo=mid-half; st.yHi=mid+half; st.onScale&&st.onScale(true); }
    else if(g.mode==="xscale"){ st.n=lim(g.n*Math.exp((P.x-g.x)/200)); st.start=g.end-st.n; }
    else if(g.mode==="draw"){ const q=st.pending; if(q&&q.type==="brush"){ const l=q._xy||P0; if(Math.hypot(P.x-l.x,P.y-l.y)>=4){ q._xy=P; q.b={t:iTime(iOf(P.x)),p:pOf(P.y)}; q.pts.push(q.b); } } else if(q){ const pt=ptAt(P.x,P.y); if(ONE.includes(q.type)) q.a=pt; else q.b=pt; } }
    else if(g.mode!=="lane"){ const d=st.drawings[g.k], o=g.orig, dx=iOf(P.x)-iOf(g.x), dp=pOf(P.y)-pOf(g.y), mv=(p)=>({t:iTime(tIdx(p.t)+dx),p:p.p+dp});
      if(g.mode==="a"||g.mode==="b"){ if(d.type==="channel"&&d.w==null) d.w=chW(d); const q=mv(o[g.mode]); d[g.mode]=snap(tIdx(q.t),q.p); } else if(g.mode==="c"){ const a=tIdx(d.a.t), z=tIdx(d.b.t), m=(d.a.p+d.b.p)/2; d.w=pOf(P.y)-m; } else { d.a=mv(o.a); if(o.b) d.b=mv(o.b); if(o.pts) d.pts=o.pts.map(mv); } }
    draw();
  });
  function up(e){
    const T=e.pointerType!=="mouse", P=pos(e), g=st.drag, was=st.pointers.has(e.pointerId); st.pointers.delete(e.pointerId); clearTimeout(hold); if(!was) return;
    if(st.pinch){ if(st.pointers.size<2){ st.pinch=null; const r=[...st.pointers.values()][0]; if(r){ st.drag={mode:"pan",x:r.x,y:r.y,start:st.start,R:[...R]}; vs=[[e.timeStamp,r.x]]; } } draw(); return; }
    st.drag=null; if(!g){ draw(); return; }
    if(g.mode==="lane"){ if(!moved){ const es=evLayout(), o=es.map(q=>({q,d:q.pill?(P.x>=q.x-50?0:99):Math.abs(q.x-P.x)})).sort((a,b)=>a.d-b.d)[0]; const on=o&&o.d<24?o.q.e:null, kept=st._evTap; evPin(on&&!(kept&&st.ev===on)?on:null); if(st.ev&&o.q.pill){ const i=evIdx(st.ev), s=Math.min(i-st.n*0.88,span()[1]); if(s>st.start) glide(st.n,s,420); } st.cross=null; touchMode(); } }
    else if(g.mode==="draw"){ const q=st.pending; if(q){ if(q.type==="brush"){ st.pending=null; if(q.pts.length>2){ const n=Math.ceil(q.pts.length/160); finish({type:"brush",a:q.a,b:q.b,pts:q.pts.filter((_,i)=>i%n===0||i===q.pts.length-1),c:q.c}); } } else if(q.type==="text"){ st.pending=null; showText(P,q.a); } else if(ONE.includes(q.type)) finish(q); else { const far=q.b&&Math.hypot(xOf(tIdx(q.a.t))-xOf(tIdx(q.b.t)),yOf(q.a.p)-yOf(q.b.p))>12; if(far) finish(q.type==="channel"?{type:q.type,a:q.a,b:q.b,w:chW(q),c:q.c}:{type:q.type,a:q.a,b:q.b,c:q.c}); else { q.b=null; q.wait=true; } } } }
    else if(g.mode==="pan"){ const quick=!moved&&e.timeStamp-P0.t<320;
      if(quick&&T){ const dbl=e.timeStamp-tap.t<320&&Math.hypot(P.x-tap.x,P.y-tap.y)<36; tap={t:dbl?0:e.timeStamp,x:P.x,y:P.y}; if(dbl){ clearCross(); fit(true); } else if(st._tapHit!=null){ pick(st._tapHit); clearCross(); } else if(P.y<floorY()&&P.x<st.W-L.r) { st._evTap=false; showCross(P.x,P.y); } }
      else if(quick&&st._tapHit!=null) pick(st._tapHit);
      else if(quick&&st.events.length){ const c=crossAt(), e=c&&evUnder(c); if(e||st._evTap) evPin(e||null); }                                    // a mouse click: on an earnings day it keeps the card, elsewhere it closes it
      else if(moved&&vs.length>1){ const [t0,x0]=vs[0], [t1,x1]=vs[vs.length-1], v=(x1-x0)/Math.max(1,t1-t0); if(e.timeStamp-t1<60&&Math.abs(v)>0.12) st.vx=clamp(v,-4,4); } }
    else if(g.mode==="cross"){ if(!moved&&!g.held){ const dbl=e.timeStamp-tap.t<320; tap={t:0,x:0,y:0}; clearCross(); if(dbl) fit(true); } }
    else if(["a","b","c","body"].includes(g.mode)&&moved) save();
    draw(); }
  cv.addEventListener("pointerup",up);
  cv.addEventListener("pointercancel",e=>{ st.pointers.delete(e.pointerId); clearTimeout(hold); if(st.pointers.size<2) st.pinch=null; if(st.drag&&st.drag.mode==="draw") st.pending=null; st.drag=null; draw(); });
  cv.addEventListener("pointerleave",e=>{ if(e.pointerType==="mouse"&&!st.drag){ st.cross=null; if(st._evc&&!st._evTap) evLeave(); draw(); } });
  /* once a gesture is the chart's, the page must not scroll or zoom under it (iPhone decides on the first move) */
  cv.addEventListener("touchmove",e=>{ const m=st.drag&&st.drag.mode; if(e.cancelable&&(e.touches.length>1||st.full||(m&&(m!=="pan"||moved)))) e.preventDefault(); },{passive:false});
  for(const t of ["gesturestart","gesturechange","contextmenu"]) cv.addEventListener(t,e=>e.preventDefault());
  cv.addEventListener("dblclick",e=>{ if(st.coarse) return; const P=pos(e); if(P.x>st.W-L.r){ auto(); return; } const h=hit(P.x,P.y); if(h&&st.drawings[h.k].type==="text"){ pick(h.k); const d=st.drawings[h.k]; showText({x:xOf(tIdx(d.a.t)),y:yOf(d.a.p)},d.a,h.k); return; } fit(true); });
  cv.addEventListener("wheel",e=>{ e.preventDefault(); st.anim=null; st.vx=0; const P=pos(e); if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){ const [a,z]=span(); st.start=clamp(st.start+(e.deltaX||e.deltaY)/bw()/2,a,z); draw(); return; } zoomTo(st.n*Math.exp(e.deltaY*0.0015),P.x); },{passive:false});
  cv.addEventListener("keydown",e=>{ if((e.key==="Delete"||e.key==="Backspace")&&st.sel>=0){ remove(); e.preventDefault(); } if(e.key==="Escape"&&(st.pending||st.tool!=="cursor")){ st.pending=null; setTool("cursor"); draw(); e.stopPropagation(); } const m={ArrowLeft:-.12,ArrowRight:.12}[e.key]; if(m){ const [a,z]=span(); glide(st.n,clamp(st.start+st.n*m,a,z),180); e.preventDefault(); } if(e.key==="+"||e.key==="=") zoomTo(st.n*0.8,st.W/2,true); if(e.key==="-") zoomTo(st.n*1.25,st.W/2,true); });

  function showText(P,pt,editK){ textBox.style.left=clamp(P.x,4,Math.max(4,st.W-210))+"px"; textBox.style.top=clamp(P.y-40,4,Math.max(4,st.H-60))+"px"; textBox.style.display="block"; textBox.value=editK!=null?(st.drawings[editK].text||""):""; let done=false;
    const put=()=>{ if(done) return; done=true; const v=textBox.value.trim(); textBox.style.display="none"; if(editK!=null){ if(v) st.drawings[editK].text=v; else st.drawings.splice(editK,1); save(); draw(); } else if(v) finish({type:"text",a:pt,text:v,c:st.color}); else { setTool("cursor"); draw(); } };
    textBox.onkeydown=ev=>{ ev.stopPropagation(); if(ev.key==="Enter") put(); if(ev.key==="Escape"){ done=true; textBox.style.display="none"; setTool("cursor"); draw(); } }; textBox.onblur=put; textBox.focus(); }
  function remove(){ if(st.sel>=0){ st.drawings.splice(st.sel,1); pick(-1); save(); draw(); } }
  const lim=n=>clamp(n,12,Math.max(30,Math.min(st.bars.length*1.25,plotW()*5)));
  function zoomTo(n,cx,smooth){ const nn=lim(n), anchor=st.start+(cx-L.l)/bw(), [a,z]=[-nn*0.12,st.bars.length-nn*0.32], s=clamp(anchor-(cx-L.l)/(plotW()/nn),a,z); if(smooth) glide(nn,s,220); else { st.n=nn; st.start=s; draw(); } }
  function auto(){ st.yMode="auto"; st.onScale&&st.onScale(false); draw(); }
  /* the opening view: about as many bars as stay readable, with room for what is coming (option expiries, a near earnings date) */
  function home(){ const N=st.bars.length, w=plotW(); let n=Math.min(N,Math.round(w/(narrow()?4.6:7.5))); n=clamp(n,Math.min(N,30),st.tf==="1W"||st.tf==="1M"?160:190); let pad=Math.max(2,n*0.03);
    const far=[], full=st.opts.find(o=>o.full); if(full){ const f=Math.max(4,tIdx(full.exitT||full.expT)-N+1); n=Math.min(n,Math.max(40,Math.round(f*(narrow()?2.1:3.4)))); return {n:n+f*1.12+2,start:N-n}; } for(const o of OPS()) far.push(tIdx(o.expT)-N+1); if(lane()) for(const e of st.events) if(e.next) far.push(evIdx(e)-N+1);
    for(const f of far) if(f>0) pad=Math.max(pad,Math.min(f+2,n*(narrow()?0.16:0.28))); return {n:n+pad,start:N-n}; }
  function fit(smooth){ if(!st.bars.length){ draw(); return; } const h=home(); st.yMode="auto"; st.onScale&&st.onScale(false); if(smooth===true) glide(h.n,h.start,360); else { st.n=h.n; st.start=h.start; st.vx=0; st.anim=null; ySnap=true; draw(); } }
  function axisW(){ ctx.font="500 11px "+FONT; const hi=st.bars.length?Math.max(...st.bars.slice(-400).map(x=>x.h)):100; L.r=Math.ceil(Math.max(46,ctx.measureText(fmt(hi,dec())).width+16))+gexW(); }

  function resize(){ const r=wrap.getBoundingClientRect(); if(!r.width||!r.height){ st.W=st.H=0; return; } const n0=st.W; st.W=r.width; st.H=r.height; st.dpr=Math.min(3,window.devicePixelRatio||1); cv.width=Math.round(st.W*st.dpr); cv.height=Math.round(st.H*st.dpr); axisW();
    if(st.bars.length&&(!n0||Math.abs(n0-st.W)>40)&&st._home) { const h=home(); st.n=h.n; st.start=h.start; } ySnap=true; if(raf){ cancelAnimationFrame(raf); raf=0; } frame(performance.now()); }
  const ro=new ResizeObserver(resize); ro.observe(wrap);
  function setTool(t){ st.tool=t; if(t!==(st.pending&&st.pending.type)) st.pending=null; if(t!=="cursor"){ st.cross=null; pick(-1); } touchMode(); cv.style.cursor=t==="cursor"?"crosshair":"copy"; st.onTool&&st.onTool(t,HINT[t]||""); draw(); }
  const atHome=()=>st.bars.length&&st.start+st.n>=st.bars.length-1;

  return {
    /* new prices for the same chart keep the view where it is; a new stock or time frame opens at the default view */
    setData(sym,tf,bars,msg){ const newSym=sym!==st.sym, same=!newSym&&tf===st.tf&&st.bars.length&&bars&&bars.length, n0=st.bars.length, t0=n0?st.bars[0].t:0, end=atHome(); st.sym=sym; st.tf=tf; st.bars=bars||[]; st.cache={}; st.msg=msg; if(newSym){ load(); st.cross=null; st.pending=null; touchMode(); if(!same) evPin(null); }
      axisW(); if(same){ let k=0; if(st.bars[0].t<t0){ let lo=0, hi=st.bars.length; while(lo<hi){ const m=(lo+hi)>>1; st.bars[m].t<t0?lo=m+1:hi=m; } k=lo; } if(k){ st.start+=k; if(st.drag&&st.drag.start!=null) st.drag.start+=k; if(st.pinch) st.pinch.i+=k; if(st.anim){ st.anim.s0+=k; st.anim.s1+=k; } } if(end&&!st.drag&&!st.pinch) st.start+=st.bars.length-n0-k; draw(); return; } st.cross=null; fit(); st._home=true; if(!st.W) resize(); },
    /* called when the view comes near the oldest bar: the page may put older ones in front with setData */
    onNeed(f){ st.onNeed=f; }, setBusy(v){ if(st.busy!==!!v){ st.busy=!!v; draw(); } },
    setMsg(m){ st.msg=m; st.bars=[]; st.cross=null; draw(); },
    setLevels(lv){ st.levels=lv||[]; draw(); }, setGex(g){ const k=g?JSON.stringify([g.label,g.mode,g.rows.length,g.total,g.spot,g.flip,g.regime]):""; if(k===st._gexKey) return; st._gexKey=k; st.gex=g; axisW(); draw(); },
    setOpts(o){ const k=JSON.stringify(o||[]); if(k===st._optKey) return; st._optKey=k; st.opts=o||[]; if(atHome()) fit(); else draw(); }, setZones(z){ st.zones=z||[]; draw(); }, setMarks(m){ st.marks=m||[]; draw(); },
    /* earnings: [{t, d, when, next, move, ...}] oldest first; move = the stock's day after the report, in % */
    setEvents(ev){ const k=JSON.stringify(ev||[]); if(k===st._evKey) return; const near=atHome()&&!st.drag; const was=st.ev&&(ev||[]).find(e=>e.d===st.ev.d&&!e.next===!st.ev.next); st._evKey=k; st.events=ev||[]; pickEvent(was||null); if(near&&st.bars.length) fit(); else draw(); }, events:()=>st.events,
    setInd(k,v){ st.ind[k]=v; if(k==="gexbars") axisW(); if(["rsi","macd","rel"].includes(k)) ySnap=true; if(k==="opts"&&atHome()) fit(); else draw(); }, ind:()=>({...st.ind}),
    lineColor:k=>st.col[k]||LINE[k]||null, setLineColor(k,c){ if(!LINE[k]) return; if(c&&c!==LINE[k]) st.col[k]=c; else delete st.col[k]; draw(); },
    setFull(v){ st.full=!!v; if(!v){ if(st.tool!=="cursor") setTool("cursor"); pick(-1); auto(); } touchMode(); draw(); }, auto,
    /* closes of SPY for the comparison strip: {tf, id, by:{day: close}} */
    setCompare(c){ st.cmp=c; draw(); }, compare:()=>st.cmp,
    setTool, tool:()=>st.tool, setColor(c){ st.color=c; if(st.sel>=0){ st.drawings[st.sel].c=c; save(); draw(); } },
    setMagnet(v){ st.magnet=v; }, setSticky(v){ st.sticky=v; }, deselect(){ pick(-1); draw(); },
    deleteSelected:remove, clearDrawings(){ st.drawings=[]; pick(-1); save(); draw(); }, count:()=>st.drawings.length,
    undo(){ if(st.drawings.length){ st.drawings.pop(); pick(-1); save(); draw(); } },
    crossOff:clearCross, closeEvent(){ st._evIn=false; evPin(null); }, eventSpot(e){ return {x:xOf(evIdx(e)),r:st.W-L.r,mouse:!!st._ms}; }, eventHeld(on){ st._evIn=on; if(on) clearTimeout(st._evT); else if(st._evc&&!st._evTap) evLeave(); },
    fit(){ fit(true); }, redraw(){ st._C=null; draw(); }, resize, onTool(f){ st.onTool=f; }, onChange(f){ st.onChange=f; }, onRead(f){ st.onRead=f; st._rk=null; }, onEvent(f){ st.onEvent=f; }, onSelect(f){ st.onSelect=f; }, onScale(f){ st.onScale=f; },
    zoom(f){ zoomTo(st.n*f,st.W/2,true); }, _st:st, _geo:{xOf,yOf,iOf,pOf,mainH,floorY,evLayout,R:()=>R}
  };
};

/* the stock's move on a report: after the close it shows the next day, before the open the same day */
window.PXChart.earnMove=function(daily,e){ if(!daily||daily.length<3) return null; const day=x=>new Date(x.t).toISOString().slice(0,10); let k=daily.findIndex(x=>day(x)>=e.d); if(k<0) return null; const on=day(daily[k])===e.d;
  if(e.when==="bmo"||!on) { const p=daily[k-1]; return p?(daily[k].c/p.c-1)*100:null; } const q=daily[k+1]; return q?(q.c/daily[k].c-1)*100:null; };

/* ================= the chart's controls: the price line on top, the settings sheet, full screen with its drawing dock, the earnings card =================
   o: {chart, box, groups:[[title,[[key,label,note]]]], state:{key:bool}, colors:{key:colour}, color:(key,colour or null)=>keep it, extra: HTML for the bottom of the sheet, head:()=>HTML of the title in full screen,
       tickers:()=>[{t,pct}], sym:()=>ticker, go:t=>open that stock, report:e=>open the full earnings report} */
window.PXChartUI=function(o){
  const chart=o.chart, box=o.box, q=s=>box.querySelector(s), wrap=q(".cwrap"), esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const svg=(d,x)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}${x||""}</svg>`, dot=(x,y)=>`<circle cx="${x}" cy="${y}" r="1.9"/>`;
  const IC={cursor:svg('<path d="M12 3v18M3 12h18M12 3l-2.4 2.6M12 3l2.4 2.6M12 21l-2.4-2.6M12 21l2.4-2.6M3 12l2.6-2.4M3 12l2.6 2.4M21 12l-2.6-2.4M21 12l-2.6 2.4"/>'),measure:svg('<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 3"/><path d="M12 16.5v-9M9 10.2l3-3 3 3"/>'),
    trend:svg('<path d="M6.4 17.6L17.6 6.4"/>',dot(5,19)+dot(19,5)),ray:svg('<path d="M6.4 17.7L21 4.5"/>',dot(5,19)+dot(12.4,12.2)),hline:svg('<path d="M3 12h7M14 12h7"/>',dot(12,12)),rect:svg('<rect x="5" y="7" width="14" height="10" rx="1"/>',dot(5,17)+dot(19,7)),
    fib:svg('<path d="M4 5h16M4 10h16M4 14h16M4 19h16"/>'),long:svg('<path d="M4 12h16M4 4.5h16v7.5H4z"/><path d="M4 12h16v6H4z" stroke-dasharray="2.5 2.5"/>'),text:svg('<path d="M5 6V5h14v1M12 5v14M9.5 19h5"/>'),undo:svg('<path d="M8 5L4 9l4 4"/><path d="M4 9h9.5a5.5 5.5 0 010 11H9"/>'),
    arrow:svg('<path d="M5 19L18.5 5.5M10 5.5h8.5V14"/>'),channel:svg('<path d="M4 14L17 4M7 20L20 10"/><path d="M5.5 17L18.5 7" stroke-dasharray="2 3"/>'),regress:svg('<path d="M4 18L20 6"/><path d="M4 13L17 3.5M7 20.5L20 11" stroke-dasharray="2.5 2.5"/>'),avwap:svg('<path d="M5 4v16"/><path d="M5 17c4 0 5-7 9-7 2.5 0 3.5-2 6-4"/>',dot(5,17)),vrange:svg('<path d="M4 4v16M4 6h5M4 10h12M4 14h8M4 18h4"/>'),vline:svg('<path d="M12 3v7M12 14v7"/>',dot(12,12)),brush:svg('<path d="M4 18c3 1 3-9 6-9s1 8 4 8 3-7 6-10"/>'),
    keep:svg('<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6zM12 15v5"/>'),trash:svg('<path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.3 10.5v5.5M13.7 10.5v5.5"/>'),magnet:svg('<path d="M6 4v8a6 6 0 0012 0V4h-4v8a2 2 0 01-4 0V4zM6 8h4M14 8h4"/>'),reset:svg('<path d="M4 12a8 8 0 108-8 8.6 8.6 0 00-6 2.5L4 8.5"/><path d="M4 4v4.5h4.5"/>')};
  const TOOLS=[["cursor","Move"],["measure","Measure"],["trend","Line"],["hline","Level"],["rect","Zone"],["channel","Channel"],["regress","Trend"],["avwap","Avg price"],["vrange","Volume"],["fib","Fibonacci"],["long","Risk"],["arrow","Arrow"],["ray","Ray"],["vline","Day"],["brush","Pen"],["text","Note"]], COLS=["#3B8BFF","#E08A3C","#30B862","#E5483D","#A86BE0","#8E8E93"];
  const wave=(c,d)=>`<svg viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d||'<path d="M3 17c4 0 5-9 9-9 3 0 4 4 9 1"/>'}</svg>`;
  const lc=k=>{ const c=chart.lineColor(k); return c==="ink"?"var(--ink)":c; };
  const STUD=[["sma20","20-day",()=>wave(lc("sma20"))],["sma50","50-day",()=>wave(lc("sma50"))],["sma200","200-day",()=>wave(lc("sma200"))],["ema21","21 exp.",()=>wave(lc("ema21"))],["bb","Bollinger",wave("currentColor",'<path d="M3 9c4 0 5-5 9-5s5 4 9 2M3 20c4 0 5-4 9-4s5 4 9 2" stroke-dasharray="2.5 3"/><path d="M3 14.5c4 0 5-4 9-4s5 4 9 2" stroke-width="1.6"/>')],["rsi","RSI",wave("#B07CE8",'<path d="M3 6h18M3 18h18" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 3"/><path d="M3 14l4-6 4 7 4-9 6 7"/>')],["macd","MACD",wave("#3B8BFF",'<path d="M5 18v-4M9 18V9M13 18v-7M17 18v-3" stroke="currentColor" stroke-width="2.6"/><path d="M3 8c5-5 8 0 18-3" stroke-width="1.8"/>')],["rel","vs SPY",wave("#3FBFB0",'<path d="M3 17l5-4 4 3 9-10"/><path d="M3 12h18" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 3"/>')],["vwap","VWAP",()=>wave(lc("vwap"))],["vol","Volume",wave("currentColor",'<path d="M5 19v-6M10 19V8M15 19v-9M20 19v-4" stroke-width="3"/>')],["vp","By price",wave("currentColor",'<path d="M20 5h-5M20 10H8M20 15h-9M20 20h-4" stroke-width="3"/>')],["gex","Levels",wave("currentColor",'<path d="M3 6h18" stroke="var(--red)"/><path d="M3 12h18" stroke="var(--accent)" stroke-dasharray="3 3"/><path d="M3 18h18" stroke="var(--green)"/>')],["earn","Earnings",wave("currentColor",'<rect x="4.5" y="4.5" width="15" height="15" rx="4.5"/><path d="M14 9h-4v6h4M10 12h3.5" stroke-width="1.8"/>')]];
  const read=q(".cread"), dock=q(".cdock"), num=(v,d)=>v==null||!isFinite(v)?"--":Number(v).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d}), big=v=>v>=1e9?(v/1e9).toFixed(2)+"B":v>=1e6?(v/1e6).toFixed(1)+"M":v>=1e3?Math.round(v/1e3)+"K":String(Math.round(v||0));
  const hint=document.createElement("div"); hint.className="chint"; hint.hidden=true; const card=document.createElement("div"); card.className="cevt"; card.hidden=true; const autoB=document.createElement("button"); autoB.className="cauto"; autoB.textContent="Auto"; autoB.hidden=true; autoB.title="Fit the prices again"; wrap.append(hint,card,autoB);

  /* the line above the chart: the bar under the crosshair, or the latest one */
  chart.onRead(r=>{ if(!r){ read.innerHTML=""; return; } const b=r.bar, ch=r.prev?(b.c/r.prev.c-1)*100:0, d=new Date(b.t), y=d.getUTCFullYear(), z=r.dec>1&&b.c>=1000?1:r.dec, up=ch>=0;
    const ds=r.intra?d.toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"America/New_York"}):r.tf==="1M"?d.toLocaleDateString("en-GB",{month:"short",year:"numeric",timeZone:"UTC"}):d.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:y===new Date().getFullYear()?undefined:"2-digit",timeZone:"UTC"});
    read.innerHTML=`<b>${esc(ds)}</b>${[["O",b.o],["H",b.h],["L",b.l],["C",b.c]].map(([k,v])=>`<span>${k}<i>${num(v,z)}</i></span>`).join("")}${b.v?`<span class="cv">Vol<i>${big(b.v)}</i></span>`:""}<b class="${up?"up":"dn"}">${up?"+":"−"}${num(Math.abs(ch),2)}%</b>`; read.classList.toggle("on",r.on); read.classList.toggle("it",!!r.intra); });

  /* earnings card */
  const WHEN={amc:"after the close",bmo:"before the open"}, long=t=>new Date(t).toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",year:new Date(t).getUTCFullYear()===new Date().getFullYear()?undefined:"numeric",timeZone:"UTC"});
  chart.onEvent(e=>{ card.hidden=!e; if(!e) return; const pc=(v,n=1)=>`${v>=0?"+":"−"}${Math.abs(v).toFixed(n)}%`, rows=[], past=chart.events().filter(x=>!x.next&&x.move!=null).slice(-8);
    if(e.next){ const n=Math.max(0,Math.round((e.t-Date.now())/864e5)); rows.push(["In",n===0?"today":n===1?"1 day":n+" days"]); if(e.est!=null) rows.push(["Expected a share","$"+(+e.est).toFixed(2)]); if(e.revE!=null) rows.push(["Expected revenue","$"+(+e.revE).toFixed(1)+"B"]); if(past.length>1) rows.push([`Average move, last ${past.length}`,"±"+(past.reduce((a,x)=>a+Math.abs(x.move),0)/past.length).toFixed(1)+"%"]); }
    else { const $b=v=>v==null?"":`${v<0?"−":""}$${Math.abs(v)>=100?Math.abs(v).toFixed(0):Math.abs(v)>=1?Math.abs(v).toFixed(Math.abs(v)>=10?1:2):(Math.abs(v)*1000).toFixed(0)}${Math.abs(v)>=1?"B":"M"}`, vs=(a,x)=>x?` <b class="${a>=x?"up":"dn"}">${a>=x?"beat":"missed"}</b>`:"";
      rows.push(["Stock the day after",e.move==null?"not known yet":`<b class="${e.move>=0?"up":"dn"}">${pc(e.move)}</b>`]); if(e.eps!=null) rows.push(["Earnings a share",`$${(+e.eps).toFixed(2)}${e.est!=null?`, expected $${(+e.est).toFixed(2)}${vs(+e.eps,+e.est)}`:""}`]); if(e.rev!=null) rows.push(["Revenue",`${$b(+e.rev)}${e.revE!=null?`, expected ${$b(+e.revE)}${vs(+e.rev,+e.revE)}`:e.yoy!=null?`, ${pc(e.yoy)} on the year`:""}`]); if(e.ni!=null) rows.push([e.ni>=0?"Profit":"Loss",`${$b(+e.ni)}${e.nm!=null?`, ${Math.round(e.nm)}% of revenue`:""}`]); }
    card.innerHTML=`<div class="ceh"><b>${e.next?"Next earnings":"Earnings"}</b><span>${esc(long(e.t))}${WHEN[e.when]?", "+WHEN[e.when]:""}</span><button aria-label="Close">×</button></div>${rows.map(r=>`<div class="cer"><span>${r[0]}</span><span>${r[1]}</span></div>`).join("")}${o.report&&(!e.next||past.length)?`<button class="ceo" data-report>${e.next?"See the last report":"See the full report"}</button>`:""}`; card._e=e; { const q=chart.eventSpot(e), w=card.offsetWidth; card.style.left=q.mouse&&q.x+14+w<=q.r-6?q.x+14+"px":q.mouse&&q.x<=q.r&&q.x-14-w>=10?q.x-14-w+"px":""; } if(o.pick&&card._d!==e.d){ card._d=e.d; o.pick(e); } });
  card.addEventListener("pointerenter",e=>{ if(e.pointerType==="mouse") chart.eventHeld(true); }); card.addEventListener("pointerleave",e=>{ if(e.pointerType==="mouse") chart.eventHeld(false); });
  card.addEventListener("click",e=>{ if(e.target.closest("[data-report]")){ o.report(card._e); return; } if(e.target.closest("button")){ chart.closeEvent(); chart.crossOff(); } });

  /* the bar with the tools (full screen only): Draw or Indicators; a selected drawing gets its colours and Delete */
  let sel=null, clr=0, tab="draw"; const isOn=k=>{ const x=o.sheet.querySelector(`[data-ind="${k}"]`); return x?x.checked:!!o.state[k]; };
  function paintDock(){ const t=chart.tool(), old=dock.querySelector(".cdr"), x=old?old.scrollLeft:0, y=dock.scrollTop, act=(k,ic,n,on,ti)=>`<button data-act="${k}" class="cda${on?" on":""}" title="${ti||n}" aria-label="${n}">${IC[ic]}<small>${n}</small></button>`;
    dock.innerHTML=(sel?`<div class="cdt sel">${COLS.map(c=>`<button class="csw${(sel.c||"")===c?" on":""}" data-c="${c}" style="--c:${c}" aria-label="Colour"></button>`).join("")}<button class="cdel" data-act="del">${IC.trash}<span>Delete</span></button><button data-act="done" class="cok">Done</button></div>`:"")
      +`<div class="cdt"><div class="cds"><button data-tab="draw" class="${tab==="draw"?"on":""}">Draw</button><button data-tab="stud" class="${tab==="stud"?"on":""}">Indicators</button></div></div>`
      +`<div class="cdr${o.wheel===false?"":" wh"}">${tab==="draw"?TOOLS.map(([k,n])=>`<button data-tool="${k}" class="${k===t?"on":""}" title="${n}">${IC[k]}<small>${n}</small></button>`).join(""):STUD.map(([k,n,ic])=>`<button data-stud="${k}" class="cst${isOn(k)?" on":""}" role="switch" aria-checked="${isOn(k)}">${typeof ic==="function"?ic():ic}<small>${n}</small></button>`).join("")}</div>`
      +`<div class="cdx">${tab==="draw"?act("mag","magnet","Magnet",chart._st.magnet,"Snap to open, high, low and close")+act("keep","keep","Keep on",chart._st.sticky,"Keep the tool on after each drawing")+act("undo","undo","Undo")+act("clear","trash",clr?"Sure?":"Clear"):""}${act("fit","reset","Reset")}</div>`; dock.classList.toggle("hs",!!sel);
    const nw=dock.querySelector(".cdr"); nw.scrollLeft=x; dock.scrollTop=y; }
  let tm=0; const tell=t=>{ hint.textContent=t; hint.hidden=false; clearTimeout(tm); tm=setTimeout(()=>{ const k=chart.tool(); if(k==="cursor") hint.hidden=true; else chart.setTool(k); },1900); };
  dock.addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; const a=b.dataset.act; if(b.dataset.tab){ tab=b.dataset.tab; if(tab==="stud"&&chart.tool()!=="cursor") chart.setTool("cursor"); paintDock(); dock.querySelector(".cdr").scrollLeft=0; return; }
    if(b.dataset.stud){ const x=o.sheet.querySelector(`[data-ind="${b.dataset.stud}"]`); if(x) x.click(); paintDock(); return; }
    if(b.dataset.tool) chart.setTool(b.dataset.tool===chart.tool()?"cursor":b.dataset.tool); if(b.dataset.c){ chart.setColor(b.dataset.c); if(sel) sel.c=b.dataset.c; }
    if(a==="del") chart.deleteSelected(); if(a==="done") chart.deselect(); if(a==="mag"){ chart.setMagnet(!chart._st.magnet); tell(chart._st.magnet?"Magnet on: snaps to open, high, low and close":"Magnet off"); } if(a==="keep"){ chart.setSticky(!chart._st.sticky); tell(chart._st.sticky?"The tool now stays on after each drawing":"Back to Move after each drawing"); } if(a==="undo") chart.undo(); if(a==="fit") chart.fit(); if(a==="clear"){ if(clr){ clearTimeout(clr); clr=0; chart.clearDrawings(); } else if(chart.count()){ tell("Tap again to delete every drawing here"); clr=setTimeout(()=>{ clr=0; paintDock(); },2500); } } paintDock(); });
  chart.onTool((t,h)=>{ hint.textContent=h; hint.hidden=t==="cursor"; paintDock(); }); chart.onSelect(d=>{ if(!!d===!!sel&&d===sel) return; sel=d; paintDock(); }); chart.onScale(m=>{ autoB.hidden=!m; }); autoB.addEventListener("click",()=>chart.auto()); paintDock();

  /* another stock without leaving full screen: ‹ › beside the name, the arrow keys, or the list behind the name (on the phone the ticker wheel does it) */
  const full=()=>box.classList.contains("isfull"), names=()=>o.tickers?o.tickers():[], list=document.createElement("div"); list.className="clist"; list.hidden=true; box.append(list);
  const step=n=>{ const L=names(); if(!L.length||!o.go) return; const i=L.findIndex(x=>x.t===o.sym()); o.go(L[(i+n+L.length)%L.length].t); };
  const head=()=>{ const h=q(".cttl"); if(h&&o.head) h.innerHTML=(o.go?`<button class="cstep" data-step="-1" aria-label="Previous stock">${svg('<path d="M14.5 6L9 12l5.5 6"/>')}</button>`:"")+`<button class="cname" aria-label="Choose a stock">${o.head()}</button>`+(o.go?`<button class="cstep" data-step="1" aria-label="Next stock">${svg('<path d="M9.5 6l5.5 6-5.5 6"/>')}</button>`:""); };
  const lst=on=>{ list.hidden=!on; if(!on) return; const cur=o.sym(); list.innerHTML=names().map(x=>`<button data-t="${esc(x.t)}" class="${x.t===cur?"on":""}"><b>${esc(x.t)}</b><span class="${x.pct>0?"up":x.pct<0?"dn":""}">${x.pct==null||!isFinite(x.pct)?"":(x.pct>=0?"+":"−")+Math.abs(x.pct).toFixed(2)+"%"}</span></button>`).join(""); const c=list.querySelector(".on"); if(c) c.scrollIntoView({block:"center"}); };
  q(".cttl").addEventListener("click",e=>{ const b=e.target.closest("button"); if(!b) return; if(b.dataset.step){ lst(false); step(+b.dataset.step); } else if(o.go) lst(list.hidden); });
  list.addEventListener("click",e=>{ const b=e.target.closest("[data-t]"); if(b){ lst(false); if(b.dataset.t!==o.sym()) o.go(b.dataset.t); } }); wrap.addEventListener("pointerdown",()=>lst(false),true);
  document.addEventListener("keydown",e=>{ if(!full()||e.metaKey||e.ctrlKey||/^(INPUT|SELECT|TEXTAREA)$/.test((e.target||{}).tagName||"")||document.querySelector(".ervl.show")) return; if(e.key==="ArrowUp"||e.key==="ArrowDown"){ step(e.key==="ArrowUp"?-1:1); e.preventDefault(); } });

  /* settings sheet */
  const sheet=o.sheet, veil=document.createElement("div"); veil.className="cveil"; veil.hidden=true;
  sheet.innerHTML=`<div class="csg"></div><div class="csh"><b>Chart settings</b><button data-close>Done</button></div>`+o.groups.map(([t,L])=>`<h4>${esc(t)}</h4><div class="csl">${L.map(([k,n,s])=>`<label><span>${esc(n)}${s?`<small>${esc(s)}</small>`:""}</span><input type="checkbox" role="switch" data-ind="${k}" ${o.state[k]?"checked":""}>${chart.lineColor(k)?`<button type="button" class="cmc" data-mc="${k}" aria-expanded="false" aria-label="Colour of ${esc(n)}"></button></label><div class="cmp" data-mp="${k}" hidden>`+"</div>":"</label>"}`).join("")}</div>`).join("")+(o.extra||"");
  /* the colours of the averages (1 Jan 2027, Gabriel: "be able to change the colors of the MA to what we want"): a dot on the row opens the choice: ten ready ones,
     any other from the device's own picker, and back to the usual one. Choosing one shows the line */
  const MCOL=[["#4FA3E0","Blue"],["#3B5BFF","Dark blue"],["#3FBFB0","Teal"],["#30B862","Green"],["#E0C04F","Yellow"],["#E08A3C","Orange"],["#E5483D","Red"],["#F277B6","Pink"],["#B07CE8","Purple"],["ink","Black or white"]];
  const mcPaint=()=>{ for(const b of sheet.querySelectorAll("[data-mc]")) b.style.setProperty("--c",lc(b.dataset.mc)); for(const p of sheet.querySelectorAll("[data-mp]:not([hidden])")){ const k=p.dataset.mp, c=chart.lineColor(k), own=!MCOL.some(x=>x[0].toLowerCase()===c.toLowerCase()), i=p.querySelector("input"); if(i&&document.activeElement===i&&own){ i.parentElement.style.setProperty("--c",c); i.parentElement.dataset.sel="1"; for(const b of p.querySelectorAll("button[data-sel]")) delete b.dataset.sel; continue; }
      p.innerHTML=MCOL.map(([v,n])=>`<button type="button" data-mcol="${v}" ${v.toLowerCase()===c.toLowerCase()?'data-sel="1"':""} style="--c:${v==="ink"?"var(--ink)":v}" aria-label="${n}" title="${n}"></button>`).join("")+`<label class="cmx" ${own?'data-sel="1"':""} style="--c:${own?c:"transparent"}" title="Any colour"><input type="color" data-mpick="${k}" value="${own?c:c==="ink"?"#ffffff":c}" aria-label="Any colour"></label><button type="button" class="cmr" data-mcol="">Usual colour</button>`; } };
  const mcSet=(k,c)=>{ chart.setLineColor(k,c||null); const now=chart.lineColor(k); if(o.color) o.color(k,c?now:null); const x=sheet.querySelector(`[data-ind="${k}"]`); if(x&&!x.checked) x.click(); mcPaint(); paintDock(); };
  for(const k in o.colors||{}) chart.setLineColor(k,o.colors[k]); mcPaint(); paintDock();
  sheet.addEventListener("click",e=>{ const b=e.target.closest("[data-mc]"), c=e.target.closest("[data-mcol]"); if(c){ mcSet(c.closest("[data-mp]").dataset.mp,c.dataset.mcol); return; } if(!b) return; e.preventDefault();
    for(const p of sheet.querySelectorAll("[data-mp]")){ const on=p.dataset.mp===b.dataset.mc&&p.hidden; p.hidden=!on; sheet.querySelector(`[data-mc="${p.dataset.mp}"]`).setAttribute("aria-expanded",on); } mcPaint(); });
  sheet.addEventListener("input",e=>{ const k=e.target.dataset.mpick; if(k) mcSet(k,e.target.value); });
  const close=()=>{ sheet.classList.remove("show"); veil.classList.remove("show"); setTimeout(()=>{ if(!sheet.classList.contains("show")){ sheet.hidden=true; veil.hidden=true; } },240); };
  const open=()=>{ const host=document.fullscreenElement?box:document.body; host.append(veil,sheet); sheet.hidden=false; veil.hidden=false; void sheet.offsetWidth; const r=q("#indBtn").getBoundingClientRect(); sheet.style.setProperty("--r",Math.max(12,innerWidth-r.right)+"px"); sheet.style.setProperty("--t",Math.min(r.bottom+8,innerHeight-340)+"px"); sheet.classList.add("show"); veil.classList.add("show"); };
  q("#indBtn").addEventListener("click",()=>sheet.classList.contains("show")?close():open()); veil.addEventListener("click",close); sheet.addEventListener("click",e=>{ if(e.target.closest("[data-close]")) close(); });
  { let y0=null; sheet.addEventListener("touchstart",e=>{ y0=sheet.scrollTop<=0&&e.target.closest(".csg,.csh")?e.touches[0].clientY:null; },{passive:true}); sheet.addEventListener("touchend",e=>{ if(y0!=null&&e.changedTouches[0].clientY-y0>50) close(); y0=null; },{passive:true}); }
  document.addEventListener("keydown",e=>{ if(e.key==="Escape"&&sheet.classList.contains("show")){ close(); e.stopPropagation(); } },true);

  sheet.addEventListener("change",()=>paintDock());
  return { full(on){ box.classList.toggle("isfull",on); chart.setFull(on); if(on) head(); lst(false); close(); setTimeout(()=>chart.resize(),60); }, head(){ if(full()) head(); }, close, step };
};
})();
