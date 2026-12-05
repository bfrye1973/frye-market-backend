// Engine 18 FREE STRUCTURAL LEVELS for the confluence scorecard (owner GO Dec 4, Engine 1 Manager request).
// All computed from ES bars we already have (Polygon front month via /api/v1/futures/ohlc provider), point-in-time:
// only bars that CLOSED at or before `nowMs` are used.
//   ROUND_100 / ROUND_50   round numbers (00 / 50) within +/-120 pts of price
//   PRIOR_SETTLE           prior CME session's settlement proxy = close of the 13:59 AZ 1m bar (ES settles 13:59:30-14:00 AZ)
//   PRIOR_HIGH / PRIOR_LOW prior CME session (15:00 AZ -> 14:00 AZ) high / low
//   ON_HIGH / ON_LOW       overnight of the current session: session start -> 07:30 AZ (cash open); developing until then
//   WEEK_OPEN / MONTH_OPEN first bar of the week's first session (Sunday 16:00 AZ) / of the month's first session
//   VWAP                   current CME session VWAP from completed 1m bars (typical price x volume)
// In the scorecard they are ONE source type (STRUCTURAL), so several of them at one price never inflate a cluster;
// the labels keep which ones were there, and summary buckets split by kind.
export const STRUCTURAL_KINDS=['ROUND_100','ROUND_50','PRIOR_SETTLE','PRIOR_HIGH','PRIOR_LOW','ON_HIGH','ON_LOW','WEEK_OPEN','MONTH_OPEN','VWAP'];
const r2=x=>Math.round(x*100)/100;
const AZ=-7*3600;
const azParts=tSec=>{const d=new Date((tSec+AZ)*1000);return {y:d.getUTCFullYear(),mo:d.getUTCMonth(),d:d.getUTCDate(),dow:d.getUTCDay(),h:d.getUTCHours(),mi:d.getUTCMinutes()}};
// CME session date (YYYY-MM-DD): bars from 15:00 AZ belong to the next date.
export function sessionDate(tSec){const d=new Date((tSec+AZ)*1000);if(d.getUTCHours()>=15)d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)}
const norm=b=>{let t=Number(b?.time??b?.t);if(t>1e12)t=Math.floor(t/1000);const o=Number(b.open??b.o),h=Number(b.high??b.h),l=Number(b.low??b.l),c=Number(b.close??b.c),v=Number(b.volume??b.v??0);
 return [t,o,h,l,c].every(Number.isFinite)?{t,o,h,l,c,v:Number.isFinite(v)?v:0}:null};

export function structuralLevels({bars1m=[],bars1h=[],nowMs=Date.now(),price=null,roundWithinPts=120}={}){
 const nowS=Math.floor(nowMs/1000);
 const m1=bars1m.map(norm).filter(b=>b&&b.t+60<=nowS).sort((a,b)=>a.t-b.t);
 const h1=bars1h.map(norm).filter(b=>b&&b.t+3600<=nowS).sort((a,b)=>a.t-b.t);
 const px=Number.isFinite(price)?price:m1.at(-1)?.c??h1.at(-1)?.c??null;
 const out=[];const add=(kind,p,extra={})=>{if(Number.isFinite(p))out.push({kind,price:r2(p),...extra})};
 if(Number.isFinite(px)){const lo=Math.ceil((px-roundWithinPts)/50)*50;for(let p=lo;p<=px+roundWithinPts;p+=50)add(p%100===0?'ROUND_100':'ROUND_50',p)}
 const cur=sessionDate(nowS);
 const bySess=new Map();for(const b of m1){const s=sessionDate(b.t);(bySess.get(s)||bySess.set(s,[]).get(s)).push(b)}
 const prevSess=[...bySess.keys()].filter(s=>s<cur).sort().at(-1);
 if(prevSess){const xs=bySess.get(prevSess);
  add('PRIOR_HIGH',Math.max(...xs.map(b=>b.h)),{session:prevSess});add('PRIOR_LOW',Math.min(...xs.map(b=>b.l)),{session:prevSess});
  const st=xs.filter(b=>{const p=azParts(b.t);return p.h===13&&p.mi===59});
  if(st.length)add('PRIOR_SETTLE',st.at(-1).c,{session:prevSess,proxy:'close of the 13:59 AZ 1m bar'})}
 const today=bySess.get(cur)||[];
 if(today.length){
  const on=today.filter(b=>{const p=azParts(b.t);return p.h>=15||p.h<7||(p.h===7&&p.mi<30)});
  if(on.length){const done=azParts(nowS);const final=!(done.h>=15||done.h<7||(done.h===7&&done.mi<30));
   add('ON_HIGH',Math.max(...on.map(b=>b.h)),{developing:!final});add('ON_LOW',Math.min(...on.map(b=>b.l)),{developing:!final})}
  let pv=0,vv=0;for(const b of today){pv+=(b.h+b.l+b.c)/3*b.v;vv+=b.v}if(vv>0)add('VWAP',pv/vv,{developing:true})}
 // week / month opens from 1h bars: first bar of the first session of the week (Sunday open) / month
 if(h1.length){
  const sess=b=>sessionDate(b.t);
  const weekKey=s=>{const d=new Date(s+'T00:00:00Z');const dow=d.getUTCDay();d.setUTCDate(d.getUTCDate()-((dow+6)%7));return d.toISOString().slice(0,10)}; // Monday of the session week
  const curWeek=weekKey(cur),curMonth=cur.slice(0,7);
  const wk=h1.find(b=>weekKey(sess(b))===curWeek);if(wk)add('WEEK_OPEN',wk.o,{at:new Date(wk.t*1000).toISOString()});
  const mo=h1.find(b=>sess(b).slice(0,7)===curMonth);if(mo)add('MONTH_OPEN',mo.o,{at:new Date(mo.t*1000).toISOString()});
 }
 return {asOfMs:nowMs,session:cur,price:px,levels:out};
}

export function makeStructuralInputs({fetchBars,now=()=>Date.now(),log=console.log,everyMs=5*60e3,everyMs1h=30*60e3}={}){
 let b1=[],bh=[],at1=0,ath=0;
 return {async get(price){const n=now();
  if(n-at1>everyMs){at1=n;try{const r=await fetchBars({symbol:'ES',timeframe:'1m',limit:5000});b1=r?.bars||[]}catch(e){log('[engine18-structural] 1m fetch failed: '+String(e?.message||e).slice(0,120))}}
  if(n-ath>everyMs1h){ath=n;try{const r=await fetchBars({symbol:'ES',timeframe:'1h',limit:2000});bh=r?.bars||[]}catch(e){log('[engine18-structural] 1h fetch failed: '+String(e?.message||e).slice(0,120))}}
  return structuralLevels({bars1m:b1,bars1h:bh,nowMs:n,price})}};
}
