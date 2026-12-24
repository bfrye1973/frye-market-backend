// Engine 18 — Liquidity Story, step 1: LIQUIDITY MAP + SWEEP STATES (owner GO Dec 23 2026, "i agree build this").
// SHADOW / research only. Confirmation only: never says buy or sell, never trades, never edits owner zones.
//
// What it does, point in time (only completed 1-minute bars up to t are ever used):
//   1. Keeps a list of the places resting stops / orders usually sit ("liquidity"):
//        PDH / PDL   prior regular-session high / low
//        ONH / ONL   overnight high / low (fixed at the regular-session open)
//        ORH / ORL   opening range (first 5 regular-session minutes)
//        SWING_HIGH / SWING_LOW      completed 5m swing points
//        REJECTED_POKE_HIGH / _LOW   a swing point whose wick was sold / bought back (>= pokeWickPts)
//        EQUAL_HIGHS / EQUAL_LOWS    two swing points within equalTolPts (stops stack above / below)
//        FVG_UP / FVG_DOWN           unfilled 5m fair value gaps
//        ZONE_TOP / ZONE_BOTTOM / ZONE_MID   owner zones (read-only input)
//        EXTERNAL                    levels from another engine (e.g. Engine 22), read-only input
//   2. Marks each level UNTAKEN -> TAKEN when price trades beyond it, then judges the take on completed 5m closes:
//        REJECTED  a 5m close back on the original side within resolveBars5m  (grab-and-reverse / trap / upthrust / spring)
//        ACCEPTED  acceptBars5m 5m closes in a row beyond the level         (a real break)
//        UNRESOLVED neither within expireBars5m
//        FAILED_BREAK an ACCEPTED level that gets a 5m close back on the original side within failWindowBars5m (late trap)
//      and counts TESTS (price came within testPts without taking it: double tops / bottoms).
// Noise filter (owner Dec 24): FVGs only if >= minFvgPts wide; swings only if >= minSwingPts from the
// opposite extreme of the swing window; levels within equalTolPts merge into one CLUSTER under the strongest name.
// Owner zones and external levels are never merged into or removed.
//   3. Measures what traded beyond the level while it was taken: contracts in minutes fully beyond it, and,
//      when the bars carry Engine 18 flow (buyAtAsk / sellAtBid, flowValid), buyers vs sellers in those minutes.
//      A missing flow field is "no data", never zero.
// Time basis: bar.t = minute CLOSE (unix s), same as the Engine 18 level record. Arizona = UTC-7 all year.
// CME session: opens 16:00 AZ (23:00 UTC); regular session 07:30-14:00 AZ (14:30-21:00 UTC).

export const LIQUIDITY_MAP_SCHEMA='engine18.liquidityMap.v1';
export const LIQUIDITY_MAP_DEFAULTS={
 tick:0.25,
 swingBars:2,          // 5m bars each side for a swing point
 pokeWickPts:2,        // wick beyond the body that makes a swing a rejected poke
 equalTolPts:1,        // two swing points this close = equal highs / lows
 testPts:1,            // came within this many points without taking it = a test
 resolveBars5m:3,      // a 5m close back inside within this many bars = REJECTED
 acceptBars5m:2,       // this many 5m closes in a row beyond = ACCEPTED
 expireBars5m:6,       // otherwise UNRESOLVED
 failWindowBars5m:6,   // ACCEPTED then a 5m close back inside within this many bars = FAILED_BREAK
 minFvgPts:2,          // noise filter: smallest FVG kept
 minSwingPts:3,        // noise filter: smallest swing kept
 orMinutes:5,          // opening range length
 maxSwingLevels:40,    // keep the newest swing / poke / FVG levels per side
 maxEvents:200,
};

const DAY=86400;
const RTH_START=14*3600+30*60,RTH_END=21*3600;   // UTC seconds of day
const tradeDate=startSec=>new Date((startSec+3600)*1000).toISOString().slice(0,10); // 23:00 UTC -> next date
const sod=s=>((s%DAY)+DAY)%DAY;
const isRth=startSec=>{const x=sod(startSec);return x>=RTH_START&&x<RTH_END};
const fin=x=>Number.isFinite(x);
const HIGH_KINDS=new Set(['PDH','ONH','ORH','SWING_HIGH','REJECTED_POKE_HIGH','EQUAL_HIGHS']);
const LOW_KINDS=new Set(['PDL','ONL','ORL','SWING_LOW','REJECTED_POKE_LOW','EQUAL_LOWS']);
const TWO_SIDED=new Set(['ZONE_TOP','ZONE_BOTTOM','ZONE_MID','EXTERNAL']);
// Cluster naming: the strongest name wins (lower = stronger).
const STRENGTH={PDH:1,PDL:1,ONH:2,ONL:2,ORH:3,ORL:3,EQUAL_HIGHS:4,EQUAL_LOWS:4,REJECTED_POKE_HIGH:5,REJECTED_POKE_LOW:5,SWING_HIGH:6,SWING_LOW:6,FVG_DOWN:7,FVG_UP:7};

export function createLiquidityMap(params={}){
 const P={...LIQUIDITY_MAP_DEFAULTS,...params};
 const round=p=>Math.round(p/P.tick)*P.tick;
 const levels=new Map();let seq=0;const events=[];
 let last=null,lastClose=null;
 let session=null;          // {date, hi, lo, rthHi, rthLo, onHi, onLo, orHi, orLo, orCount, rthSeen}
 let priorRth=null;         // {date, hi, lo}
 let five=null;const bars5=[];    // completed 5m bars
 const event=(type,lv,extra={})=>{const e={t:last?.t??null,type,id:lv.id,kind:lv.kind,price:lv.price,...extra};events.push(e);if(events.length>P.maxEvents)events.shift();return e};

 function addLevel(kind,price,{lo=null,hi=null,label=null,source='PRICE',createdT,sessionDate=session?.date??null}={}){
  if(!fin(price))return null;
  price=round(price);
  const key=`${kind}|${price}|${sessionDate??''}`;
  for(const lv of levels.values())if(lv.key===key&&lv.state==='UNTAKEN')return lv;
  const side=HIGH_KINDS.has(kind)||kind==='FVG_DOWN'?'HIGH':LOW_KINDS.has(kind)||kind==='FVG_UP'?'LOW':'TWO_SIDED';
  if(side!=='TWO_SIDED'&&source==='PRICE'){
   // any level at that price that is not mid-take; a broken (ACCEPTED / FAILED_BREAK / UNRESOLVED) one is re-armed:
   // new stops have formed there, the old result stays in its history.
   const near=[...levels.values()].filter(l=>l.source==='PRICE'&&l.side===side&&l.state!=='TAKEN'&&Math.abs(l.price-price)<=P.equalTolPts)
    .sort((x,y)=>Math.abs(x.price-price)-Math.abs(y.price-price))[0];
   if(near){
    if(near.state!=='UNTAKEN'&&near.state!=='REJECTED'){near.state='UNTAKEN';near.watch=null;near.createdT=createdT??last?.t??near.createdT}
    near.members=[...new Set([...(near.members||[near.kind]),kind])];
    if((STRENGTH[kind]??9)<(STRENGTH[near.kind]??9)){near.kind=kind;near.price=price;if(lo!=null){near.lo=lo;near.hi=hi}}
    near.cluster=near.members.length>1;
    return null;   // merged, no new level
   }
  }
  const lv={id:'LQ'+(++seq),key,kind,price,lo,hi,label,source,side,
   createdT:createdT??last?.t??null,sessionDate,state:'UNTAKEN',tests:0,lastTestT:null,takes:0,members:[kind],cluster:false,watch:null,
   take:null,history:[]};
  levels.set(lv.id,lv);return lv;
 }
 // Cluster pass (owner Dec 24): price levels on the same side within equalTolPts of each other become one level,
 // named after the strongest member. Levels in the middle of a take are left alone until they resolve.
 function mergeClusters(){
  for(const side of ['HIGH','LOW']){
   const ls=[...levels.values()].filter(l=>l.source==='PRICE'&&l.side===side&&l.state!=='TAKEN').sort((a,b)=>a.price-b.price);
   for(let i=1;i<ls.length;i++){const a=ls[i-1],b=ls[i];if(!levels.has(a.id)||b.price-a.price>P.equalTolPts)continue;
    const [keep,drop]=(STRENGTH[a.kind]??9)<=(STRENGTH[b.kind]??9)?[a,b]:[b,a];
    keep.members=[...new Set([...(keep.members||[keep.kind]),...(drop.members||[drop.kind])])];keep.cluster=true;
    keep.tests+=drop.tests;keep.takes=Math.max(keep.takes,drop.takes);
    // stops sit beyond the outermost member
    keep.price=side==='HIGH'?Math.max(a.price,b.price):Math.min(a.price,b.price);
    if(drop.state==='UNTAKEN'||drop.state==='REJECTED')if(keep.state!=='UNTAKEN'&&keep.state!=='REJECTED'){keep.state=drop.state;keep.watch=null}
    keep.createdT=Math.min(keep.createdT??Infinity,drop.createdT??Infinity);
    levels.delete(drop.id);ls[i]=keep;
   }
  }
 }
 function prune(){
  mergeClusters();
  const swingish=[...levels.values()].filter(l=>/SWING|POKE|EQUAL|FVG/.test(l.kind));
  for(const side of ['HIGH','LOW']){const s=swingish.filter(l=>l.side===side).sort((a,b)=>a.createdT-b.createdT);
   while(s.length>P.maxSwingLevels){const x=s.shift();levels.delete(x.id)}}
 }

 // ---- owner zones + external levels (read-only inputs) ----
 function setZones(zones=[]){
  for(const [id,l] of levels)if(l.source==='OWNER_ZONE')levels.delete(id);
  for(const z of zones||[]){if(!fin(z?.lo)||!fin(z?.hi)||z.hi<=z.lo)continue;const lab=`${z.lo}-${z.hi}`;
   addLevel('ZONE_TOP',z.hi,{label:lab,source:'OWNER_ZONE',createdT:0,sessionDate:null});
   addLevel('ZONE_BOTTOM',z.lo,{label:lab,source:'OWNER_ZONE',createdT:0,sessionDate:null});
   addLevel('ZONE_MID',(z.lo+z.hi)/2,{label:lab,source:'OWNER_ZONE',createdT:0,sessionDate:null})}
 }
 function setExternal(list=[],source='EXTERNAL'){
  for(const [id,l] of levels)if(l.source===source)levels.delete(id);
  for(const x of list||[])if(fin(x?.price))addLevel('EXTERNAL',x.price,{label:x.label??null,source,createdT:fin(x.createdT)?x.createdT:last?.t??0,sessionDate:null});
 }

 // ---- take / test / resolve ----
 function checkTakes(b){
  for(const lv of levels.values()){
   if(lv.createdT!=null&&lv.createdT>=b.t)continue;            // never use a level before it existed
   if(lv.state!=='UNTAKEN'&&lv.state!=='REJECTED'&&lv.state!=='FAILED_BREAK')continue; // REJECTED / FAILED_BREAK levels are back in play
   let dir=null;
   if(lv.side==='HIGH'){ if(b.h>lv.price)dir='UP'; else if(lv.price-b.h<=P.testPts)test(lv,b) }
   else if(lv.side==='LOW'){ if(b.l<lv.price)dir='DOWN'; else if(b.l-lv.price<=P.testPts)test(lv,b) }
   else { // two-sided: direction from where the previous close was
    if(lastClose==null)continue;
    if(lastClose<lv.price&&b.h>lv.price)dir='UP'; else if(lastClose>lv.price&&b.l<lv.price)dir='DOWN';
   }
   if(lv.kind==='FVG_DOWN'||lv.kind==='FVG_UP'){ // a gap is taken when it is fully filled
    if(lv.kind==='FVG_DOWN'&&b.h>=lv.hi)dir='UP';else if(lv.kind==='FVG_UP'&&b.l<=lv.lo)dir='DOWN';else dir=null;
   }
   if(!dir)continue;
   const retest=lv.state==='REJECTED'||lv.state==='FAILED_BREAK';
   const fromState=lv.state;lv.state='TAKEN';lv.takes++;
   lv.take={dir,t:b.t,fromState,maxBeyondPts:0,minutes:0,volFullyBeyond:0,volAll:0,
    buy:null,sell:null,flowMinutes:0,bars5m:0,beyond5m:0};
   event(retest?'RETAKEN':'TAKEN',lv,{dir});
  }
 }
 function test(lv,b){if(lv.lastTestT!=null&&b.t-lv.lastTestT<300)return;lv.tests++;lv.lastTestT=b.t;event('TESTED',lv,{tests:lv.tests})}
 function trackTaken(b){
  for(const lv of levels.values()){if(lv.state!=='TAKEN'||lv.take.t>b.t)continue;const k=lv.take;
   const beyond=k.dir==='UP'?b.h-lv.price:lv.price-b.l;if(beyond>k.maxBeyondPts)k.maxBeyondPts=beyond;
   k.minutes++;if(fin(b.v))k.volAll+=b.v;
   const fully=k.dir==='UP'?b.l>lv.price:b.h<lv.price;
   if(fully&&fin(b.v))k.volFullyBeyond+=b.v;
   if(fully&&b.flowValid===true&&fin(b.buyAtAsk)&&fin(b.sellAtBid)){k.buy=(k.buy??0)+b.buyAtAsk;k.sell=(k.sell??0)+b.sellAtBid;k.flowMinutes++}
  }
 }
 function resolveOn5m(b5){
  for(const lv of levels.values()){if(lv.state!=='TAKEN'||lv.take.t>b5.t)continue;const k=lv.take;k.bars5m++;
   const beyond=k.dir==='UP'?b5.c>lv.price:b5.c<lv.price;
   k.beyond5m=beyond?k.beyond5m+1:0;
   let out=null;
   if(!beyond&&k.bars5m<=P.resolveBars5m)out='REJECTED';
   else if(k.beyond5m>=P.acceptBars5m)out='ACCEPTED';
   else if(k.bars5m>=P.expireBars5m)out='UNRESOLVED';
   if(!out)continue;
   lv.state=out;const rec={...k,result:out,resolvedT:b5.t,maxBeyondPts:+k.maxBeyondPts.toFixed(2)};lv.history.push(rec);if(lv.history.length>6)lv.history.shift();
   event(out,lv,{dir:k.dir,maxBeyondPts:rec.maxBeyondPts,volFullyBeyond:k.volFullyBeyond,buy:k.buy,sell:k.sell});
   if(out==='ACCEPTED')lv.watch={dir:k.dir,sinceT:b5.t,bars5m:0};
   lv.take=null;
  }
  // FAILED_BREAK watch: an accepted level that price closes back through on a 5m bar within the window
  for(const lv of levels.values()){if(lv.state!=='ACCEPTED'||!lv.watch||lv.watch.sinceT>=b5.t)continue;const w=lv.watch;w.bars5m++;
   const back=w.dir==='UP'?b5.c<lv.price:b5.c>lv.price;
   if(back){lv.state='FAILED_BREAK';const h=lv.history.at(-1);if(h){h.result='FAILED_BREAK';h.failedT=b5.t}
    event('FAILED_BREAK',lv,{dir:w.dir,acceptedT:w.sinceT,minutesHeld:(b5.t-w.sinceT)/60});lv.watch=null}
   else if(w.bars5m>=P.failWindowBars5m)lv.watch=null;   // held: the break stands
  }
 }

 // ---- 5m bars, swings, FVGs ----
 function on5m(b5){
  bars5.push(b5);if(bars5.length>400)bars5.shift();
  resolveOn5m(b5);
  const n=P.swingBars,i=bars5.length-1-n;if(i<n)return;
  const c=bars5[i];const win=bars5.slice(i-n,i+n+1);
  const winLo=Math.min(...win.map(x=>x.l)),winHi=Math.max(...win.map(x=>x.h));
  if(win.every((x,j)=>j===n||x.h<c.h)&&c.h-winLo>=P.minSwingPts){
   const wick=c.h-Math.max(c.o,c.c);
   let kind=wick>=P.pokeWickPts?'REJECTED_POKE_HIGH':'SWING_HIGH';
   const eq=[...levels.values()].find(l=>l.state==='UNTAKEN'&&/SWING_HIGH|POKE_HIGH|EQUAL_HIGHS/.test(l.kind)&&Math.abs(l.price-c.h)<=P.equalTolPts);
   if(eq){eq.kind='EQUAL_HIGHS';eq.price=round(Math.max(eq.price,c.h));eq.tests++;event('EQUAL_FORMED',eq,{with:c.h})}
   else{const lv=addLevel(kind,c.h,{createdT:b5.t});if(lv)event('LEVEL_ADDED',lv)}
  }
  if(win.every((x,j)=>j===n||x.l>c.l)&&winHi-c.l>=P.minSwingPts){
   const wick=Math.min(c.o,c.c)-c.l;
   let kind=wick>=P.pokeWickPts?'REJECTED_POKE_LOW':'SWING_LOW';
   const eq=[...levels.values()].find(l=>l.state==='UNTAKEN'&&/SWING_LOW|POKE_LOW|EQUAL_LOWS/.test(l.kind)&&Math.abs(l.price-c.l)<=P.equalTolPts);
   if(eq){eq.kind='EQUAL_LOWS';eq.price=round(Math.min(eq.price,c.l));eq.tests++;event('EQUAL_FORMED',eq,{with:c.l})}
   else{const lv=addLevel(kind,c.l,{createdT:b5.t});if(lv)event('LEVEL_ADDED',lv)}
  }
  // FVG on the last three completed 5m bars
  if(bars5.length>=3){const [a,,z]=bars5.slice(-3);
   if(z.l>a.h&&z.l-a.h>=P.minFvgPts){const lv=addLevel('FVG_UP',(a.h+z.l)/2,{lo:a.h,hi:z.l,createdT:b5.t});if(lv)event('LEVEL_ADDED',lv)}
   if(z.h<a.l&&a.l-z.h>=P.minFvgPts){const lv=addLevel('FVG_DOWN',(z.h+a.l)/2,{lo:z.h,hi:a.l,createdT:b5.t});if(lv)event('LEVEL_ADDED',lv)}}
  prune();
 }

 // ---- sessions ----
 function onSession(b,start){
  const d=tradeDate(start);
  if(!session||session.date!==d){
   if(session&&fin(session.rthHi))priorRth={date:session.date,hi:session.rthHi,lo:session.rthLo};
   session={date:d,hi:b.h,lo:b.l,rthHi:null,rthLo:null,onHi:null,onLo:null,orHi:null,orLo:null,orCount:0,rthSeen:false};
   if(priorRth){const h=addLevel('PDH',priorRth.hi,{createdT:b.t-60,label:priorRth.date});const l=addLevel('PDL',priorRth.lo,{createdT:b.t-60,label:priorRth.date});
    if(h)event('LEVEL_ADDED',h);if(l)event('LEVEL_ADDED',l)}
  }
  if(isRth(start)){
   if(!session.rthSeen){session.rthSeen=true;session.onHi=session.hi;session.onLo=session.lo;
    const h=addLevel('ONH',session.onHi,{createdT:b.t-60});const l=addLevel('ONL',session.onLo,{createdT:b.t-60});
    if(h)event('LEVEL_ADDED',h);if(l)event('LEVEL_ADDED',l)}
   session.rthHi=fin(session.rthHi)?Math.max(session.rthHi,b.h):b.h;session.rthLo=fin(session.rthLo)?Math.min(session.rthLo,b.l):b.l;
   if(session.orCount<P.orMinutes){session.orHi=fin(session.orHi)?Math.max(session.orHi,b.h):b.h;session.orLo=fin(session.orLo)?Math.min(session.orLo,b.l):b.l;session.orCount++;
    if(session.orCount===P.orMinutes){const h=addLevel('ORH',session.orHi,{createdT:b.t});const l=addLevel('ORL',session.orLo,{createdT:b.t});if(h)event('LEVEL_ADDED',h);if(l)event('LEVEL_ADDED',l)}}
  }
 }

 // ---- main step: one completed 1-minute bar ----
 function step(b){
  if(!b||!Number.isSafeInteger(b.t)||b.t%60!==0||![b.o,b.h,b.l,b.c].every(fin)||b.h<b.l)return snapshot();
  if(last&&b.t<=last.t)return snapshot();                     // strictly increasing, no re-use
  const start=b.t-60;
  last=b;
  onSession(b,start);
  checkTakes(b);trackTaken(b);
  session.hi=Math.max(session.hi,b.h);session.lo=Math.min(session.lo,b.l);
  // 5m aggregation (bars close at t%300===0)
  const k=Math.floor(start/300)*300;
  if(!five||five.k!==k)five={k,t:k+300,o:b.o,h:b.h,l:b.l,c:b.c,v:b.v??0};
  else{five.h=Math.max(five.h,b.h);five.l=Math.min(five.l,b.l);five.c=b.c;five.v+=b.v??0}
  if(b.t===five.t){on5m({...five});five=null}
  lastClose=b.c;
  return snapshot();
 }

 function view(l,price){return {id:l.id,kind:l.kind,price:l.price,lo:l.lo,hi:l.hi,label:l.label,source:l.source,side:l.side,state:l.state,
  distPts:price!=null?+(l.price-price).toFixed(2):null,tests:l.tests,takes:l.takes,createdT:l.createdT,members:l.members,cluster:l.cluster,
  take:l.take?{dir:l.take.dir,t:l.take.t,maxBeyondPts:+l.take.maxBeyondPts.toFixed(2),volFullyBeyond:l.take.volFullyBeyond,buy:l.take.buy,sell:l.take.sell,flowMinutes:l.take.flowMinutes}:null,
  lastResult:l.history.at(-1)?{result:l.history.at(-1).result,dir:l.history.at(-1).dir,t:l.history.at(-1).resolvedT,maxBeyondPts:l.history.at(-1).maxBeyondPts}:null}}
 function snapshot({near=8}={}){
  const price=last?.c??null;const all=[...levels.values()];
  const open=all.filter(l=>l.state==='UNTAKEN'||l.state==='REJECTED'||l.state==='FAILED_BREAK');
  const above=open.filter(l=>price!=null&&l.price>price).sort((a,b)=>a.price-b.price).slice(0,near).map(l=>view(l,price));
  const below=open.filter(l=>price!=null&&l.price<price).sort((a,b)=>b.price-a.price).slice(0,near).map(l=>view(l,price));
  return {schema:LIQUIDITY_MAP_SCHEMA,shadow:true,confirmationOnly:true,t:last?.t??null,price,
   session:session?{date:session.date,phase:last&&isRth(last.t-60)?'RTH':'OVERNIGHT',high:session.hi,low:session.lo,onHigh:session.onHi,onLow:session.onLo,orHigh:session.orHi,orLow:session.orLo}:null,
   priorRth,untakenAbove:above,untakenBelow:below,
   taken:all.filter(l=>l.state==='TAKEN').map(l=>view(l,price)),
   recentEvents:events.slice(-25)};
 }
 return {step,setZones,setExternal,snapshot,events:()=>events.slice(),levels:()=>[...levels.values()].map(l=>view(l,last?.c??null))};
}
