/* Phoenix Terminal — px-books.js
   Phoenix's portfolio engine, ported from phoenix_app.html (pfCompute, pfStrip, pfHeatTile, pfStreakTile,
   pfMetricsTile/pfExpSay, pfLenses/pfCouncilTile/pfChairTile, pfProjRender, pfGoalRender, correlation).
   Same RULES, same formulas, same words, so the terminal and Phoenix can never disagree about a book.
   Pure functions: data in, numbers/HTML out. No fetching, no writing. */
(function(){
"use strict";
const RULES = { riskCons:0.01, riskAggr:0.02, atrMult:2.0, maxPosPct:0.35, maxHeatR:3, coolOff:6, coolOffDays:5, fallbackRR:2.0 };
const GOAL = 10000;
const esc = s => String(s==null?"":s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pfN = (v,dp) => Math.abs(+v||0).toLocaleString("en-US",{minimumFractionDigits:dp,maximumFractionDigits:dp});
const pfUsd = (v,dp) => (v<0?"−":"")+"$"+pfN(v,dp==null?2:dp);
const pfUsdS = (v,dp) => (v<0?"−":"+")+"$"+pfN(v,dp==null?2:dp);
const pfPct = (v,dp) => ((+v||0)*100).toFixed(dp==null?1:dp)+"%";
const pfRS = v => (v<0?"−":"+")+Math.abs(+v||0).toFixed(2)+"R";
const pfXN = v => isFinite(v)?(+v).toFixed(2)+"×":"—";
const pfMed = a => { if(!a.length) return 0; const s=a.slice().sort((x,y)=>x-y), m=Math.floor(s.length/2); return s.length%2?s[m]:(s[m-1]+s[m])/2; };
const pfD = s => new Date(s+"T00:00:00");
const today = () => new Date().toISOString().slice(0,10);
const dayDiff = (a,b) => (!a||!b)?0:Math.max(0,Math.round((pfD(b)-pfD(a))/864e5));

/* trade_book body -> Phoenix's trLog shape (trNormalise: stop = current stop, initial_stop untouched) */
function normalise(b, status){
  const t = Object.assign({}, b, {status});
  if(t.initial_stop===undefined && t.stop!==undefined) t.initial_stop=t.stop;
  const cur = t.current_stop!=null ? t.current_stop : t.initial_stop;
  t.stop = cur!=null ? cur : null;
  return t;
}

/* pfCompute, verbatim logic. trades: normalised; px(ticker) -> live price or null; acct: {startingBalance, aggressive} */
function compute(trades, px, acct){
  const SB = +(acct&&acct.startingBalance) || 2000, riskPct = acct&&acct.aggressive ? RULES.riskAggr : RULES.riskCons;
  const src = trades.filter(t => t.status==="open" || t.status==="closed");
  const recs = src.map(t => {
    let last = t.status==="closed" ? t.exit_price : (px(t.ticker)!=null ? px(t.ticker) : t.entry);
    last = (last==null ? t.entry : last);
    const qty=+t.qty||0, entry=+t.entry||0, stop=+t.stop||0;
    const pnl=(last-entry)*qty, ret=entry?last/entry-1:0, risk=(entry-stop)*qty, R=risk>0?pnl/risk:0, val=qty*entry;
    const dit = t.status==="closed" ? dayDiff(t.entry_date,t.exit_date) : dayDiff(t.entry_date,today());
    return {id:t.id,ticker:t.ticker,status:t.status,entry,stop,target:+t.target||0,qty,managed:!!t.managed,industry:t.industry||"",
            exitDate:t.exit_date,entryDate:t.entry_date,reason:((t.exit_reason||"")+" "+(t.exit_notes||"")).trim(),last,pnl,ret,risk,R,val,dit,
            initial_stop:t.initial_stop};
  });
  const closed=recs.filter(r=>r.status==="closed"), open=recs.filter(r=>r.status==="open");
  const realized=closed.reduce((a,r)=>a+r.pnl,0), unrealized=open.reduce((a,r)=>a+r.pnl,0);
  const balance=SB+realized+unrealized, totalReturn=SB?balance/SB-1:0;
  const W=closed.filter(r=>r.pnl>0), L=closed.filter(r=>r.pnl<0);
  const n=closed.length, wr=n?W.length/n:0, lr=n?L.length/n:0;
  const gp=W.reduce((a,r)=>a+r.pnl,0), gl=L.reduce((a,r)=>a+r.pnl,0);
  const aw=W.length?gp/W.length:0, al=L.length?Math.abs(gl)/L.length:0;
  const payoff=al?aw/al:0, pf=gl?gp/Math.abs(gl):0, beWR=payoff?1/(1+payoff):0, reqPayoff=wr?lr/wr:0, expD=aw*wr-al*lr;
  const awR=W.length?W.reduce((a,r)=>a+r.R,0)/W.length:0, alR=L.length?L.reduce((a,r)=>a+r.R,0)/L.length:0, expR=n?closed.reduce((a,r)=>a+r.R,0)/n:0;
  const losersBeyond1R=L.filter(r=>r.R<-1).length;
  const ord=closed.slice().sort((a,b)=>{ const d=pfD(a.exitDate||"1970-01-01")-pfD(b.exitDate||"1970-01-01"); return d||(a.ticker<b.ticker?-1:1); });
  let cum=0,peak=0,maxdd=0,strk=0,maxstrk=0; const seq=[0],pk=[0],dates=[null];
  ord.forEach(r=>{ cum+=r.pnl; seq.push(cum); dates.push(r.exitDate); peak=Math.max(peak,cum); pk.push(peak); maxdd=Math.min(maxdd,cum-peak); if(r.pnl<0){strk++;maxstrk=Math.max(maxstrk,strk);}else strk=0; });
  let curStreak=0; for(let i=ord.length-1;i>=0;i--){ if(ord[i].pnl<0) curStreak++; else break; }
  const R$=riskPct*balance;
  const openRisk$=open.reduce((a,r)=>r.managed?a:a+Math.max(0,(r.entry-r.stop)*r.qty),0);
  const managedExp$=open.reduce((a,r)=>a+(r.managed?(+r.entry||0)*(+r.qty||0):0),0);
  const openRiskR=R$?openRisk$/R$:0;
  const reqRR = n===0 ? RULES.fallbackRR : (W.length===0 ? Infinity : lr/wr);
  const lastClosedExit=ord.length?ord[ord.length-1].exitDate:null, daysSinceLast=lastClosedExit?dayDiff(lastClosedExit,today()):null;
  const coolActive=curStreak>=RULES.coolOff && daysSinceLast!==null && daysSinceLast<RULES.coolOffDays;
  const coolServed=curStreak>=RULES.coolOff && daysSinceLast!==null && daysSinceLast>=RULES.coolOffDays;
  const coolRemaining=daysSinceLast!==null?Math.max(0,RULES.coolOffDays-daysSinceLast):0;
  /* pfClosedR: R against the stop on file, as Phoenix does */
  const closedR = trades.filter(t=>t.status==="closed").map(t=>{ const e=+t.entry, x=+t.exit_price, st=+t.stop, q=+(t.qty||1); return (!e||!x||!st||e===st)?null:{r:(x-e)/Math.abs(e-st), pnl:(x-e)*q, d:t.exit_date}; }).filter(Boolean);
  return {SB,recs,closed,open,realized,unrealized,balance,totalReturn,W,L,n,wr,lr,gp,gl,aw,al,payoff,pf,beWR,reqPayoff,reqRR,expD,awR,alR,expR,
    losersBeyond1R,seq,pk,dates,peak,maxdd,maxstrk,curStreak,R$,openRisk$,openRiskR,managedExp$,lastClosedExit,daysSinceLast,coolActive,coolServed,coolRemaining,riskPct,closedR};
}

function strip(s){
  const st = s.coolActive?{t:"COOL-OFF",c:"var(--red)"}:s.openRiskR>RULES.maxHeatR?{t:"OVER HEAT",c:"var(--red)"}:s.n===0?{t:"NO DATA",c:"var(--inkFade)"}:s.expR>=0?{t:"EDGE +",c:"var(--green)"}:{t:"EDGE −",c:"var(--red)"};
  const cell=(k,v,d,c)=>`<div class="sm-stat"><div class="k">${k}</div><div class="v"${c?` style="color:${c}"`:""}>${v}</div><div class="d">${d||"&nbsp;"}</div></div>`;
  return cell("Equity",pfUsd(s.balance,0),(s.totalReturn>=0?"+":"")+pfPct(s.totalReturn,2)+" all-time",s.totalReturn>=0?"var(--green)":"var(--red)")+
    cell("Realized",pfUsdS(s.realized,0),null,s.realized>=0?"var(--green)":"var(--red)")+
    cell("Unrealized",pfUsdS(s.unrealized,0),s.open.length+" open",s.unrealized>=0?"var(--green)":"var(--red)")+
    cell("1R",pfUsd(s.R$,0),pfPct(s.riskPct,0)+" of equity")+
    cell("Status",st.t,s.n?s.n+" closed":"log a trade",st.c);
}

function heat(s){
  if(!s.open.length) return '<div class="pf-empty-t">No open positions.<br>Zero heat.</div>';
  const heatPct=Math.min(100,s.openRiskR/RULES.maxHeatR*100), col=s.openRiskR>RULES.maxHeatR?"var(--red)":s.openRiskR>RULES.maxHeatR*0.75?"var(--amber)":"var(--green)";
  const conc=s.open.map(r=>({tk:r.ticker,pct:s.balance?r.val/s.balance:0,managed:r.managed})).sort((a,b)=>b.pct-a.pct), over=conc.filter(c=>c.pct>RULES.maxPosPct&&!c.managed);
  const locked=s.open.filter(t=>t.entry&&t.stop&&t.stop>=t.entry);
  const managed=s.open.filter(r=>r.managed);
  return `<div class="pf-gauge-v"><div class="gnum" style="color:${col}">${s.openRiskR.toFixed(2)}R <span class="go">/ ${RULES.maxHeatR}R</span></div>
    <div class="gbar"><div class="gfill" style="width:${heatPct}%;background:${col}"></div></div>
    <div class="gs">${pfUsd(s.openRisk$,0)} at risk${s.openRiskR>RULES.maxHeatR?' — <b style="color:var(--red)">over cap, no new entries</b>':' · room for '+Math.max(0,RULES.maxHeatR-s.openRiskR).toFixed(2)+'R'}</div>
    ${managed.length?`<div class="gs">${managed.map(r=>esc(r.ticker)).join(", ")} managed (bank mandate, no live stop): ${pfUsd(s.managedExp$,0)} unstopped exposure, outside heat.</div>`:""}
    <div style="border-top:1px solid var(--line);padding-top:6px;margin-top:2px">${conc.slice(0,4).map(c=>{ const w=Math.min(100,c.pct/RULES.maxPosPct*100), cc=c.pct>RULES.maxPosPct?"var(--red)":c.pct>RULES.maxPosPct*0.75?"var(--amber)":"var(--green)";
      return `<div class="pf-conc-row"><span class="ct">${esc(c.tk)}</span><div class="cbar"><div class="cfill" style="width:${w}%;background:${cc}"></div></div><span class="cv" style="color:${c.pct>RULES.maxPosPct?"var(--red)":"var(--inkMed)"}">${pfPct(c.pct,1)}</span></div>`; }).join("")}
    ${over.length?`<div class="pf-warn">${over.map(o=>esc(o.tk)).join(", ")} over the ${RULES.maxPosPct*100}% cap</div>`:""}</div>
    ${locked.length?`<div class="pf-note" style="border-left-color:var(--green)"><b>${locked.map(t=>esc(t.ticker)).join(", ")} ${locked.length===1?"has":"have"} a stop above entry, so ${locked.length===1?"it carries":"they carry"} no heat</b> — the worst case is a smaller win.</div>`:""}</div>`;
}

function streak(s){
  const col=s.coolActive?"var(--red)":s.curStreak>=RULES.coolOff-2?"var(--amber)":"var(--ink)";
  const sub=s.coolActive?`<b style="color:var(--red)">Cool-off active — ${s.coolRemaining}d left. No new entries.</b>`:s.coolServed?"Cool-off served — resume with one reduced-size probe, not a full push.":s.curStreak===0?"No active streak · worst was "+s.maxstrk:s.curStreak+" in a row · "+(RULES.coolOff-s.curStreak)+" more triggers a "+RULES.coolOffDays+"d stand-down";
  return `<div class="pf-gauge-v"><div class="gnum" style="color:${col}">${s.curStreak} <span class="go">/ ${RULES.coolOff}</span></div>
    <div class="gbar"><div class="gfill" style="width:${Math.min(100,s.curStreak/RULES.coolOff*100)}%;background:${s.coolActive?"var(--red)":s.curStreak>=RULES.coolOff-2?"var(--amber)":"var(--green)"}"></div></div>
    <div class="gs">${sub}</div>${s.n?`<div class="gs" style="border-top:1px solid var(--line);padding-top:6px;margin-top:2px">Worst streak <b>${s.maxstrk}</b> · max drawdown <b style="color:var(--red)">${pfUsd(s.maxdd,0)}</b>${s.daysSinceLast!=null?" · last exit "+s.daysSinceLast+"d ago":""}</div>`:""}</div>`;
}

function expSay(s){
  const out=[], edge=s.wr>=s.beWR;
  if(s.expR>0.15) out.push(`A real edge: every trade is worth <b>${pfRS(s.expR)}</b> of risk on average, <b>${pfUsdS(s.expD,0)}</b> in cash.`);
  else if(s.expR>0) out.push(`Marginally positive at <b>${pfRS(s.expR)}</b> per trade. Real, but thin enough that costs and slippage matter.`);
  else if(s.expR>-0.15) out.push(`Essentially breakeven at <b>${pfRS(s.expR)}</b> per trade — the system is paying for its own risk and not much more.`);
  else out.push(`Negative expectancy: <b>${pfRS(s.expR)}</b> per trade, <b>${pfUsdS(s.expD,0)}</b> in cash. Size down until this turns.`);
  if(edge) out.push(`Win rate <b>${pfPct(s.wr,1)}</b> clears the <b>${pfPct(s.beWR,1)}</b> your <b>${pfXN(s.payoff)}</b> payoff demands.`);
  else { const gapWR=s.beWR-s.wr, gapPO=s.reqPayoff-s.payoff;
    const lever=(gapWR/Math.max(s.beWR,1e-9))<(gapPO/Math.max(s.reqPayoff,1e-9))?`Closer on win rate — you need <b>${pfPct(gapWR,1)}</b> more of them, not a bigger payoff.`:`Closer on payoff — you need <b>${pfXN(gapPO)}</b> more per winner, not more winners.`;
    out.push(`Short on both axes: <b>${pfPct(s.wr,1)}</b> hit rate against the <b>${pfPct(s.beWR,1)}</b> a <b>${pfXN(s.payoff)}</b> payoff needs. ${lever}`); }
  if(s.losersBeyond1R>0) out.push(`<b style="color:var(--red)">${s.losersBeyond1R} of ${s.L.length} losers ran past −1R.</b> Fixing that alone lifts expectancy without changing a single entry.`);
  else if(s.L.length) out.push("Every loser closed at or inside −1R — the stops are being respected.");
  if(s.maxstrk>=RULES.coolOff) out.push(`Worst run of <b>${s.maxstrk}</b> straight losses hit the cool-off trigger.`);
  if(s.n<20) out.push(`<span class="mut">Only ${s.n} closed trades — treat these as directional, not settled. Around 30 is where the numbers start to hold.</span>`);
  else if(s.n<50) out.push(`<span class="mut">${s.n} closed trades — enough to lean on, not enough to bet the account on.</span>`);
  return `<p class="pf-prose">${out.join(" ")}</p>`;
}
function metrics(s){
  if(!s.n) return '<div class="pf-empty-t">Close a trade and the expectancy equation appears here.</div>';
  const edge=s.wr>=s.beWR, big=(k,v,d,c)=>`<div class="sm-stat"><div class="k">${k}</div><div class="v"${c?` style="color:${c}"`:""}>${v}</div><div class="d">${d}</div></div>`, cell=(k,v,c,sub)=>`<div class="pf-m"><div class="mk">${k}</div><div class="mv"${c?` style="color:${c}"`:""}>${v}</div>${sub?`<div class="ms">${sub}</div>`:""}</div>`;
  return `<div class="sm-stats">${big("Expectancy",pfUsdS(s.expD,0),"per trade · "+s.n+" closed",s.expD>=0?"var(--green)":"var(--red)")+big("Expectancy R",pfRS(s.expR),"risk-adjusted",s.expR>=0?"var(--green)":"var(--red)")+big("Win rate",pfPct(s.wr,0),"need "+pfPct(s.beWR,0)+" to break even",edge?"var(--green)":"var(--red)")+big("Payoff",pfXN(s.payoff),"need "+pfXN(s.reqPayoff),s.payoff>=s.reqPayoff?"var(--green)":"var(--red)")}</div>
    <div class="pf-mgrid">${cell("Profit f.",s.pf?s.pf.toFixed(2):"—",s.pf>=1?"var(--green)":"var(--red)")+cell("Avg win",pfUsd(s.aw,0),"var(--green)")+cell("Avg loss",pfUsd(s.al,0),"var(--red)")+cell("Max DD",pfUsd(s.maxdd,0),"var(--red)")+cell("Worst run",s.maxstrk+"",s.maxstrk>=RULES.coolOff?"var(--red)":"var(--ink)")+cell("Stops broke",s.losersBeyond1R+"/"+s.L.length,s.losersBeyond1R?"var(--red)":"var(--green)","past −1R")}</div>${expSay(s)}`;
}

function lenses(s){
  const risks=s.closed.map(r=>r.risk).filter(x=>x>0), medR=pfMed(risks), maxAll=risks.length?Math.max(...risks):0, normal=risks.filter(r=>r<=medR*5);
  const minR=normal.length?Math.min(...normal):0, maxR=normal.length?Math.max(...normal):0, spread=minR>0?maxR/minR:1, hadOutlier=maxAll>medR*5;
  const stopsHeld=s.L.length-s.losersBeyond1R, flatTotal=s.expR*s.n*s.R$, notes=s.recs.map(r=>(r.reason||"").toLowerCase()), cnt=re=>notes.filter(t=>re.test(t)).length;
  const movedStops=cnt(/moved .*sl|moved the sl|previous day|once in profit|moved up sl|trail/), reEntries=cnt(/re ?entered|bad trade|wrong .*siz|wrong entry/), badEntries=cnt(/at the top|low volume|early entry|double top|extended|wrong timing|resistance/);
  let qua=`Risk-adjusted, the book is <b style="color:${s.expR>=0?"var(--green)":"var(--red)"}">${pfRS(s.expR)}</b> per trade — ${Math.abs(s.expR)<0.15?"essentially flat":(s.expR>=0?"mildly positive":"negative")} — yet in dollars it's <b style="color:${s.realized>=0?"var(--green)":"var(--red)"}">${pfUsdS(s.realized)}</b>.`;
  if(risks.length>1&&spread>1.2) qua+=` The gap is <b>sizing</b>: risk ran <b>${pfUsd(minR)}</b>–<b>${pfUsd(maxR)}</b>, a <b>${spread.toFixed(1)}×</b> spread${hadOutlier?`, and once ballooned past <b>${pfUsd(maxAll,0)}</b> on a sizing slip`:""} — heavy bets on losers, light ones on winners. Hold risk at one constant 1R and the <i>same</i> ${s.n} trades net about <b style="color:${flatTotal>=0?"var(--green)":"var(--red)"}">${pfUsdS(flatTotal)}</b>.`;
  else if(risks.length) qua+=` Sizing is <b>consistent</b> (${spread.toFixed(1)}× spread) — the dollar result reflects the edge, not position-size luck.`;
  qua+=` Profit factor ${s.pf?s.pf.toFixed(2):"—"}, deepest drawdown ${pfUsd(s.maxdd)} — ${Math.abs(s.maxdd)<s.balance*0.15?"survivable":"heavy"}.`;
  let exo=`Stops held: <b>${stopsHeld} of ${s.L.length}</b> losses came in at −1R or tighter${stopsHeld===s.L.length&&s.L.length>0?" — you honored the line, and most can't.":"."}`;
  if(movedStops>0) exo+=` The damage is upstream: roughly <b>${movedStops}</b> winner${movedStops===1?" was":"s were"} choked by stops yanked to "yesterday's close," banking +1R where +3R waited.`;
  if(reEntries>0) exo+=` Add <b>${reEntries}</b> re-entry / sizing botch${reEntries>1?"es":""}.`;
  exo+=" "+(movedStops>0?"It's not a risk problem — it's a <b>winner-management</b> problem.":"Clean the execution and the math follows.");
  let con="The room will tell you to let winners run — look harder.";
  if(badEntries>0) con+=` Your losers cluster at <b>resistance and double tops</b> (${badEntries} flagged): you feed the −1R machine at the <i>entry</i>, and the exit is just where the bill lands.`;
  con+=s.wr<s.beWR?` And the win rate you trust, <b>${pfPct(s.wr,0)}</b>, sits <b>below</b> your <b>${pfPct(s.beWR,0)}</b> breakeven — a liability in an asset's clothes.`:` And don't lean too hard on a <b>${pfPct(s.wr,0)}</b> win rate — one bad cluster and it flips.`;
  con+=" Fix where you <i>buy</i> before you agonise over where you sell.";
  let out=`Step back: this is <b>${s.n} closed trade${s.n===1?"":"s"}</b>${s.n<30?" — barely a long weekend of data —":""} in one strategy and one regime.`;
  out+=s.n<30?` A stranger sees <b>noise</b>, not a verdict. The real danger isn't the ${pfUsdS(s.realized)} — it's <b>over-fitting lessons to a coin-flip sample</b> and scaling on a conclusion you haven't earned.`:" Respectable now — but still one method in one market. Don't mistake a kind regime for a permanent edge.";
  const psy=movedStops>0?`Your own notes draw it: you <b>can't sit with an open winner</b>. You lift the stop to feel safe, get tagged on routine noise, then watch the move finish without you. That's <b>anxiety management</b>, not trade management.${reEntries>0?" The re-entries say the same — acting to ease discomfort, not to express an edge.":""} The skill to build here isn't analytical — it's <b>tolerating an unrealised gain</b>.`
    :`Watch for <b>activity as comfort</b>: ${badEntries>0?badEntries+" entries into resistance or extended moves read as impatience to be <i>in</i>":"trades taken to feel busy rather than to express an edge"}. The edge here is <b>waiting</b> for the clean setup, not watching more screens.`;
  return {qua,exo,con,out,psy,spread,movedStops,badEntries,reEntries};
}
function council(s){
  if(!s.n) return '<div class="pf-empty-t">The council convenes once there are closed trades to weigh.</div>';
  const L=lenses(s), M=[["I","The Quant","Risk &amp; survival",L.qua],["II","The Executioner","Discipline",L.exo],["III","The Contrarian","The dissent",L.con],["IV","The Outsider","Fresh eyes",L.out],["V","The Psychologist","Behaviour",L.psy,1]];
  return `<div class="pf-council">${M.map(m=>`<div class="pf-cm${m[4]?" wide":""}"><div class="cm-h"><span class="cm-seal">${m[0]}</span><span class="cm-name">${m[1]}</span><span class="cm-role">${m[2]}</span></div><div class="cm-b">${m[3]}</div></div>`).join("")}</div>`;
}
function chair(s){
  if(!s.n) return '<div class="pf-empty-t">The ruling follows the evidence.<br>Log a closed trade.</div>';
  const L=lenses(s), ruling=s.expD>=0?`the book is green — but the Outsider is right that ${s.n} trades can't yet confirm it. Bank the discipline, hold size, let the sample grow.`:"the deficit is real but <b>mechanical and self-inflicted</b>, not a dead strategy.";
  return `<div class="ch-b"><p>The Quant and the Executioner converge on the mechanics${L.spread>1.2?" — <b>inconsistent sizing</b>":""}${L.movedStops>0?" and a <b>trail pulled far too tight</b>":""} — on a book that, risk-adjusted, is ${Math.abs(s.expR)<0.15?"roughly breakeven":(s.expR>=0?"positive":"negative")} (${pfRS(s.expR)}/trade). ${L.movedStops>0?"The Psychologist supplies the <i>why</i>: those tight trails are discomfort management, not strategy. ":""}${L.badEntries>0?"The Contrarian widens it — the losses begin at <b>weak entries</b>, so exits aren't the whole tale. ":""}And the Outsider keeps us honest: at <b>${s.n} trade${s.n===1?"":"s"}</b>, none of this is yet proven.</p>
    <p><b>The ruling:</b> ${ruling} Act first on the free, controllable fixes — <b>size every trade to the same 1R</b>${L.movedStops>0?", then <b>loosen the trail</b> so winners reach structure":""}. ${L.badEntries>0?"Take the Contrarian's point and <b>sharpen entries</b>. ":""}${s.n<30?"But obey the Outsider: <b>keep size small until 30+ trades confirm the edge</b>. ":""}Order of operations — sizing, trailing, selection. The rest is patience.</p></div>`;
}

/* pfProjRender: 400 resampled futures from the account's own closed R, 1% risk, 4 trades a month */
function projection(s, horizon, rnd){
  const rs=s.closedR; if(rs.length<5) return {html:'<div class="pf-note">Not enough closed trades yet. A projection needs a record to resample — come back after ten or so.</div>', note:""};
  const val=s.balance||2000, riskPct=0.01, tpm=4, Rs=rs.map(x=>x.r), R=rnd||Math.random, band=[], paths=[];
  for(let p=0;p<400;p++){ let v=val; const row=[v]; for(let m=0;m<horizon;m++){ for(let t=0;t<tpm;t++) v+=v*riskPct*Rs[Math.floor(R()*Rs.length)]; row.push(v); } paths.push(row); }
  for(let m=0;m<=horizon;m++){ const col=paths.map(r=>r[m]).sort((a,b)=>a-b); band.push({p10:col[Math.floor(.10*col.length)],p50:col[Math.floor(.50*col.length)],p90:col[Math.floor(.90*col.length)]}); }
  const last=band[band.length-1], W=760,H=210,PL=58,PR=14,PT=12,PB=26, all=[]; band.forEach(b=>all.push(b.p10,b.p90));
  let lo=Math.min(...all), hi=Math.max(...all); const pad=(hi-lo)*0.10||1; lo-=pad; hi+=pad;
  const X=i=>PL+i/(band.length-1)*(W-PL-PR), Y=v=>PT+(hi-v)/(hi-lo)*(H-PT-PB); let g="";
  for(let k=0;k<4;k++){ const gv=lo+(hi-lo)*k/3, y=Y(gv); g+=`<line class="pgl" x1="${PL}" y1="${y.toFixed(1)}" x2="${W-PR}" y2="${y.toFixed(1)}"/><text class="pax" x="${PL-7}" y="${(y+3.5).toFixed(1)}" text-anchor="end">$${Math.round(gv).toLocaleString()}</text>`; }
  const up=band.map((b,i)=>X(i).toFixed(1)+","+Y(b.p90).toFixed(1)).join(" L"), dn=band.slice().reverse().map((b,i)=>X(band.length-1-i).toFixed(1)+","+Y(b.p10).toFixed(1)).join(" L");
  g+=`<path class="pband" d="M${up} L${dn} Z"/><path class="pmid" d="M${band.map((b,i)=>X(i).toFixed(1)+","+Y(b.p50).toFixed(1)).join(" L")}"/>`;
  const st=Math.max(1,Math.round(band.length/6)); for(let i=0;i<band.length;i+=st) g+=`<text class="pax" x="${X(i).toFixed(1)}" y="${H-8}" text-anchor="middle">${i===0?"now":"+"+i+"m"}</text>`;
  const cut=new Date(); cut.setMonth(cut.getMonth()-horizon); const iso=cut.toISOString().slice(0,10), back=rs.filter(x=>String(x.d||"")>=iso);
  const bp=back.reduce((a,x)=>a+x.pnl,0), bw=back.filter(x=>x.pnl>0).length, gain=last.p50-band[0].p50, lab=horizon===1?"month":horizon+" months";
  const sg=v=>(v>=0?"+$":"−$")+Math.abs(v).toFixed(0);
  return {note:"median $"+Math.round(last.p50).toLocaleString(), html:`<div class="pf-tf">${[1,3,6,12].map(n=>`<button data-pfh="${n}"${horizon===n?' class="on"':""}>${n}M</button>`).join("")}</div>
    <div class="pf-per"><div><div class="k">Last ${lab}</div><div class="v ${bp>=0?"up":"dn"}">${sg(bp)}</div><div class="s">${back.length} closed${back.length?" · "+Math.round(bw/back.length*100)+"% win":""}</div></div>
    <div><div class="k">Next ${lab}</div><div class="v ${gain>=0?"up":"dn"}">${sg(gain)}</div><div class="s">median · range ${sg(last.p10-band[0].p50)} to ${sg(last.p90-band[0].p50)}</div></div></div>
    <svg class="pf-proj" viewBox="0 0 760 210">${g}</svg>
    <div class="pf-note">The band is the middle 80% of 400 simulated futures, each one drawing trades at random from your own ${rs.length} closed results, sized at 1% of the account. The line is the median. It widens because variance compounds faster than edge does — the honest shape of a small sample. In ${lab}: median <b>$${Math.round(last.p50).toLocaleString()}</b>, range $${Math.round(last.p10).toLocaleString()} to $${Math.round(last.p90).toLocaleString()}.</div>`};
}

function goal(s){
  const rs=s.closedR, val=s.balance||2000;
  if(rs.length<5) return {html:'<div class="pf-note">The goal maths needs a closed record to work from. Come back once there are ten or so trades.</div>', note:""};
  const Rs=rs.map(x=>x.r), expR=Rs.reduce((a,b)=>a+b,0)/Rs.length, expUsd=rs.reduce((a,x)=>a+x.pnl,0)/rs.length, tpm=4, pct=val/GOAL*100, need=GOAL-val;
  const yrs=pm=>pm<=0?null:Math.log(GOAL/val)/Math.log(1+pm)/12, oneR=Math.abs(rs[0].pnl/(rs[0].r||1));
  const bar=`<div class="pf-goalbar"><b style="width:${Math.min(100,pct).toFixed(1)}%"></b></div><div class="pf-goalsub">$${Math.round(val).toLocaleString()} of $${GOAL.toLocaleString()} · $${Math.round(need).toLocaleString()} to go</div>`;
  const note=Math.round(pct)+"% of $"+GOAL.toLocaleString();
  if(expR<=0) return {note, html:bar+`<div class="pf-note" style="border-left-color:var(--red)"><b>Expectancy is negative at ${expR.toFixed(2)}R per trade.</b> There is no honest answer to “how long to $${GOAL.toLocaleString()}”, because on this record the account shrinks rather than grows. Position sizing cannot fix a negative edge — it only changes how fast you arrive at zero.</div>
    <div class="pf-note">Across ${rs.length} closed trades the average is <b>${expUsd>=0?"+$":"−$"}${Math.abs(expUsd).toFixed(2)}</b>. To reach the goal in ten years at 2% risk you would need about <b>+0.28R</b> per trade. The gap is ${(0.28-expR).toFixed(2)}R, and it closes through <b>selection and exits</b>, not through size or frequency.</div>`};
  const rows=[["Fixed $"+oneR.toFixed(0)+" risk",expUsd>0?need/(expUsd*tpm)/12:null],["1% of account",yrs(expR*tpm*0.01)],["2% of account",yrs(expR*tpm*0.02)],["2% and expectancy doubled",yrs(expR*2*tpm*0.02)]];
  return {note, html:bar+`<div class="pf-sub">How long, four ways</div>${rows.map(r=>`<div class="pf-goalrow"><span>${r[0]}</span><span class="yr">${r[1]==null?"—":(r[1]>=100?"a lifetime":r[1].toFixed(1)+" yrs")}</span><span class="mo">${r[1]==null?"":Math.round(r[1]*12)+" months"}</span></div>`).join("")}
    <div class="pf-note"><b>This is the number that matters.</b> At a fixed dollar risk the account grows in a straight line. Risking a fixed <b>percentage</b> makes it compound, and doubling expectancy halves the time again. The route to the goal runs through <b>position sizing and better selection</b>, not through trading more often.</div>`};
}

/* correlation of monthly returns (prices_history) across the open book, plus what-if names */
function corrOf(a,b){ const ks=Object.keys(a).filter(k=>k in b); if(ks.length<8) return null; const x=ks.map(k=>a[k]), y=ks.map(k=>b[k]), mx=x.reduce((p,q)=>p+q,0)/x.length, my=y.reduce((p,q)=>p+q,0)/y.length;
  let sxy=0,sxx=0,syy=0; for(let i=0;i<x.length;i++){ sxy+=(x[i]-mx)*(y[i]-my); sxx+=(x[i]-mx)**2; syy+=(y[i]-my)**2; } return sxx&&syy?sxy/Math.sqrt(sxx*syy):null; }
function correlation(names, rets, industryOf){
  const tks=names.filter(t=>rets[t]&&Object.keys(rets[t]).length>=8), miss=names.filter(t=>!tks.includes(t));
  const ind={}; names.forEach(t=>{ const k=industryOf(t)||"Unclassified"; (ind[k]=ind[k]||[]).push(t); });
  const conc=Object.entries(ind).sort((a,b)=>b[1].length-a[1].length);
  if(tks.length<2) return {note:names.length+" name"+(names.length===1?"":"s"), html:`<div class="pf-note">Correlation needs two or more positions with a return history. Add what-if names below to see how they would sit with the book.</div>${miss.length?`<p class="mut" style="font-size:12px">No monthly history on file for ${miss.map(esc).join(", ")}.</p>`:""}`};
  const M={}; let sum=0,cnt=0; for(const a of tks){ M[a]={}; for(const b of tks){ const c=a===b?1:corrOf(rets[a],rets[b]); M[a][b]=c; if(a<b&&c!=null){ sum+=c; cnt++; } } }
  const avg=cnt?sum/cnt:0, eff=tks.length/(1+(tks.length-1)*Math.max(0,avg));
  const col=c=>c==null?"var(--card2)":c>=0.7?"rgba(217,83,79,.85)":c>=0.4?"rgba(217,154,43,.75)":c>=0.1?"rgba(217,154,43,.3)":c>-0.1?"var(--card2)":"rgba(63,191,119,.45)";
  const say=avg>=0.6?`These names <b>move as one bet</b>: an average pairwise correlation of <b>${avg.toFixed(2)}</b> means ${tks.length} positions behave like about <b>${eff.toFixed(1)}</b>. The industry labels can look spread while the risk is not.`
    :avg>=0.3?`Moderately linked (average <b>${avg.toFixed(2)}</b>): ${tks.length} positions behave like about <b>${eff.toFixed(1)}</b> independent bets.`
    :`Genuinely spread: an average pairwise correlation of <b>${avg.toFixed(2)}</b>, close to ${tks.length} independent bets (${eff.toFixed(1)}).`;
  return {note:`avg ${avg.toFixed(2)} · ${eff.toFixed(1)} effective bets`, html:`<div class="pf-note">${say}</div>
    <div class="chain" style="max-height:none"><table class="corr"><thead><tr><th></th>${tks.map(t=>`<th>${esc(t)}</th>`).join("")}</tr></thead><tbody>${tks.map(a=>`<tr><th>${esc(a)}</th>${tks.map(b=>`<td style="background:${col(a===b?null:M[a][b])}">${a===b?"—":M[a][b]==null?"":M[a][b].toFixed(2)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="mut" style="font-size:11.5px;margin:6px 0 0">Monthly returns over the last two years (Phoenix prices_history). Concentration by industry: ${conc.map(([k,v])=>`<b>${esc(k)}</b> ${v.length}`).join(" · ")}.${miss.length?" No history for "+miss.map(esc).join(", ")+".":""}</p>`};
}

window.PXBooks = { RULES, GOAL, normalise, compute, strip, heat, streak, metrics, council, chair, lenses, projection, goal, correlation, corrOf, fmt:{pfUsd,pfUsdS,pfPct,pfRS,pfXN} };
})();
