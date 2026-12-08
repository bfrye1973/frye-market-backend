// Engine 18 — order-book ACCURACY measurement (Plan B). Owner GO Dec 8 2026; 18D accuracy-first standard (Dec 5).
//
// Descriptive measurement only: never changes the book, never feeds an engine vote, never stores raw book data.
// At every completed (non-seed) Plan B refresh the book hands over its FROZEN running estimate (before the merge)
// and the fresh full snapshot. We compare aggregated quantity per price tick and side at FIXED keys:
//  - KEYS: the owner zone TOP / MIDLINE / BOTTOM, Liquidity Map lines and watched levels near price (same keys the
//    owner view uses), and
//  - NEAR: every tick within +/-nearBandPts of the snapshot touch (a larger, unbiased population).
// Per population: abs error / reference (sum|est-ref| / sum ref), signed bias (sum(est-ref) / sum ref), p90 abs error,
// coverage (reference levels we also showed), MISSED levels (reference > 0, estimate 0: 18D addition, so levels we
// missed entirely are never excluded), phantom levels (estimate > 0, reference 0) and the ambiguous share (quantity on
// orders touched during the snapshot). Independent check: snapshot best bid / ask vs the separate BBO quote stream.
// Also refresh duration and process CPU / RSS. Rolled up per CME session day; only counts and sums are kept.
const r4=x=>x==null||!Number.isFinite(x)?null:Math.round(x*10000)/10000;
const p90=a=>{if(!a.length)return null;const v=[...a].sort((x,y)=>x-y);return v[Math.min(v.length-1,Math.floor(0.9*v.length))]};
// CME session date: the Globex session that opens 18:00 ET (16:00 Arizona) belongs to the next day; Arizona has no DST (UTC-7).
export function cmeSessionDay(ms){const az=new Date(ms-7*3600e3);const h=az.getUTCHours();
 const d=new Date(Date.UTC(az.getUTCFullYear(),az.getUTCMonth(),az.getUTCDate()+(h>=16?1:0)));return d.toISOString().slice(0,10)}

const emptyPop=()=>({levels:0,refLevels:0,sumRef:0,sumAbs:0,sumSigned:0,covered:0,missed:0,missedQty:0,phantom:0,phantomQty:0,ambiguousQty:0,absSample:[]});
function addPop(a,b){for(const k of Object.keys(b))if(k!=='absSample')a[k]+=b[k];a.absSample.push(...b.absSample);if(a.absSample.length>4000)a.absSample.splice(0,a.absSample.length-4000)}
function pubPop(p){return {levels:p.levels,refLevels:p.refLevels,refQty:p.sumRef,
 absErrorPct:p.sumRef?r4(p.sumAbs/p.sumRef):null,signedBiasPct:p.sumRef?r4(p.sumSigned/p.sumRef):null,p90AbsErrorQty:p90(p.absSample),
 coveragePct:p.refLevels?r4(p.covered/p.refLevels):null,missedLevels:p.missed,missedQty:p.missedQty,
 missedLevelPct:p.refLevels?r4(p.missed/p.refLevels):null,phantomLevels:p.phantom,phantomQty:p.phantomQty,
 ambiguousSharePct:p.sumRef?r4(p.ambiguousQty/p.sumRef):null}}
const emptyDay=day=>({day,refreshes:0,keyRefreshes:0,keys:emptyPop(),near:emptyPop(),bbo:{checks:0,exact:0,withinOneTick:0,unavailable:0},
 durationMs:[],cpuMsPerMin:[],rssMb:[],firstAtMs:null,lastAtMs:null});

export function createBookAccuracy({tick=0.25,nearBandPts=8,now=Date.now,keepDays=10,proc=globalThis.process}={}){
 let keys=[];let bbo=()=>null;const days=new Map();let last=null;let lastCpu=null;
 const nearTicks=Math.round(nearBandPts/tick);
 const agg=m=>{const o={bid:new Map(),ask:new Map()};for(const x of m.values()){const s=x.side===1?'bid':'ask';o[s].set(x.t,(o[s].get(x.t)||0)+x.q)}return o};
 const touch=a=>{let b=null,k=null;for(const t of a.bid.keys())if(b===null||t>b)b=t;for(const t of a.ask.keys())if(k===null||t<k)k=t;return {b,k}};
 const measure=(E,S,A,ticks)=>{const p=emptyPop();
  for(const [side,set] of ticks)for(const t of set){p.levels++;const e=E[side].get(t)||0,r=S[side].get(t)||0,am=A[side].get(t)||0;
   if(r>0){p.refLevels++;p.sumRef+=r;if(e>0)p.covered++;else{p.missed++;p.missedQty+=r}}
   else if(e>0){p.phantom++;p.phantomQty+=e}
   p.sumAbs+=Math.abs(e-r);p.sumSigned+=e-r;p.ambiguousQty+=am;if(r>0||e>0)p.absSample.push(Math.abs(e-r))}
  return p};
 return {
  // Fixed keys (prices) from the completed-minute step; same ids the owner view uses.
  setKeys(list){keys=(list||[]).map(k=>k?.price).filter(p=>Number.isFinite(p)&&Math.abs(p/tick-Math.round(p/tick))<1e-9).slice(0,96)},
  setBboSource(fn){bbo=typeof fn==='function'?fn:()=>null},
  // Called by the Plan B book at every completed non-seed refresh (estimate = frozen running book BEFORE the merge).
  onCompare({estimate,snapshot,touched,durationMs}){
   const at=now();const E=agg(estimate),S=agg(snapshot);
   const amb=new Map();for(const id of touched?.keys?.()||[]){const o=snapshot.get(id)||estimate.get(id);if(o)amb.set(id,o)}const A=agg(amb);
   const tc=touch(S);if(tc.b===null||tc.k===null)return;
   const near=[['bid',new Set()],['ask',new Set()]];for(let i=0;i<=nearTicks;i++){near[0][1].add(tc.b-i);near[1][1].add(tc.k+i)}
   const kt=keys.map(p=>Math.round(p/tick));
   const keyTicks=[['bid',new Set(kt.filter(t=>t<=tc.b))],['ask',new Set(kt.filter(t=>t>=tc.k))]];
   const pk=measure(E,S,A,keyTicks),pn=measure(E,S,A,near);
   const q=bbo();let b='UNAVAILABLE';
   if(q&&Number.isFinite(q.bid)&&Number.isFinite(q.ask)){const db=Math.abs(Math.round(q.bid/tick)-tc.b),da=Math.abs(Math.round(q.ask/tick)-tc.k);
    b=db===0&&da===0?'EXACT':db<=1&&da<=1?'WITHIN_ONE_TICK':'DIFFERENT'}
   let cpuMsPerMin=null,rssMb=null;
   try{const c=proc?.cpuUsage?.();if(c){if(lastCpu&&at>lastCpu.at)cpuMsPerMin=r4(((c.user+c.system)-(lastCpu.user+lastCpu.system))/1000/((at-lastCpu.at)/60000));lastCpu={...c,at}}
    const m=proc?.memoryUsage?.();if(m)rssMb=Math.round(m.rss/1048576)}catch{}
   const day=cmeSessionDay(at);if(!days.has(day))days.set(day,emptyDay(day));
   for(const k of [...days.keys()].sort().slice(0,Math.max(0,days.size-keepDays)))days.delete(k);
   const D=days.get(day);D.refreshes++;if(pk.levels)D.keyRefreshes++;addPop(D.keys,pk);addPop(D.near,pn);
   D.bbo.checks++;if(b==='EXACT'){D.bbo.exact++;D.bbo.withinOneTick++}else if(b==='WITHIN_ONE_TICK')D.bbo.withinOneTick++;else if(b==='UNAVAILABLE')D.bbo.unavailable++;
   if(Number.isFinite(durationMs))D.durationMs.push(durationMs);if(cpuMsPerMin!=null)D.cpuMsPerMin.push(cpuMsPerMin);if(rssMb!=null)D.rssMb.push(rssMb);
   for(const a of [D.durationMs,D.cpuMsPerMin,D.rssMb])if(a.length>2000)a.splice(0,a.length-2000);
   D.firstAtMs??=at;D.lastAtMs=at;
   last={atMs:at,keys:pubPop(pk),near:pubPop(pn),bbo:b,durationMs:durationMs??null,cpuMsPerMin,rssMb}},
  report(day=null){
   const pub=D=>{const bb=D.bbo,ok=bb.checks-bb.unavailable;
    return {day:D.day,refreshesCompared:D.refreshes,refreshesWithKeys:D.keyRefreshes,firstAtMs:D.firstAtMs,lastAtMs:D.lastAtMs,
     keys:pubPop(D.keys),nearTouch:{bandPts:nearBandPts,...pubPop(D.near)},
     bboCheck:{checks:bb.checks,unavailable:bb.unavailable,exactPct:ok?r4(bb.exact/ok):null,withinOneTickPct:ok?r4(bb.withinOneTick/ok):null,
      note:'snapshot best bid/ask vs the separate BBO quote stream at refresh completion; small timing differences expected'},
     refreshDurationMs:{median:D.durationMs.length?[...D.durationMs].sort((a,b)=>a-b)[D.durationMs.length>>1]:null,p90:p90(D.durationMs)},
     cpuMsPerMin:{median:D.cpuMsPerMin.length?[...D.cpuMsPerMin].sort((a,b)=>a-b)[D.cpuMsPerMin.length>>1]:null,p90:p90(D.cpuMsPerMin)},
     rssMb:{last:D.rssMb.at(-1)??null,max:D.rssMb.length?Math.max(...D.rssMb):null}}};
   const list=[...days.values()].sort((a,b)=>a.day<b.day?-1:1);
   return {schema:'engine18.bookAccuracy.v1',verified:false,descriptiveOnly:true,
    method:'frozen Plan B estimate vs the fresh full snapshot at each 60 s refresh; aggregated qty per tick and side',
    limits:'no vendor sequence numbers; snapshot itself is the reference; cancels vs fills not separable; hidden/iceberg size not visible',
    last,days:(day?list.filter(d=>d.day===day):list).map(pub)}},
 };
}
