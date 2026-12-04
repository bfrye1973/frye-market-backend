// Engine 18 IN-ZONE minute read (owner GO Dec 3 2026; contract agreed with Engine 3 Lead and Engine 4 Lead).
// While price is in an owner SMZ zone visit, every COMPLETED 1m bar adds one record. Engines 3/4 watch it every
// minute (WATCH / AT RISK) but still decide on completed 5m/10m bars. Evidence only: tags never say buy/sell/long/short.
//
// Per completed 1m bar (no lookahead; the bar being built is display only, never stored as a final bar):
//   tag DEFENSE_IN_PROGRESS = a level test is active (touch within 0.5 pt or a sweep), the minute closes back on the
//       defender side, and the defender is >= 55% of aggressive volume.
//   tag DEFENSE_FAILING     = 1m FULL-BODY close through the level toward the attacker (owner rule: warning only).
//   tag NEUTRAL             = otherwise.
//   absorption = aggressor >= 60% of aggressive volume, pace >= 1.5x (time-of-day if >= 5 sessions, else session),
//       move in the aggressor's direction <= max(0.5, 0.25 x ATR14 of 1m bars), and no close beyond the level that way.
//   SHADOW_EARLY_FORMING / SHADOW_EARLY_FAILING = 2 straight minutes DEFENSE_IN_PROGRESS / DEFENSE_FAILING at the same
//       level, average pace >= 1.5x, once per test. Logged for Zone Lab / Volume Lab; never pushed, never a decision.
// Tests (Engine 3 v7): a completed 5m/10m bar touches or crosses the level; held = close on the defender side or within
//   +/-0.5 pt. currentHolder: 3 held tests in 60 min (confidence 0.4 / 0.7 / 1.0 for 1 / 2 / 3+); "held N of last M".
// Volume pace: session = vol / median of the prior 20 completed bars (needs 10); time-of-day = vol / median of the same
//   AZ clock slot over the last 10 valid CME sessions (needs 5; session date rolls at 15:00 AZ; holiday sessions skipped).
// Buy/sell = Rithmic trade aggressor (RITHMIC_AGGRESSOR); dataMode LIVE or HISTORY (warm start / rebuild).
export const IN_ZONE_SCHEMA='engine18.inZone.v1';
export const IN_ZONE_DEFAULTS=Object.freeze({touchPts:0.5,holdBandPts:0.5,defenderShare:0.55,absorbShare:0.6,absorbPace:1.5,
 absorbAtrFrac:0.25,absorbMinPts:0.5,earlyPace:1.5,earlyMinutes:2,testEndAwayMin:2,holderTests:3,holderWindowMin:60,
 paceBars:20,paceMinBars:10,todSessions:10,todMinSessions:5,maxMinutes:400,maxTests:80,maxBars5:90,atrBars:14,
 excludedSessions:['2026-11-27','2026-11-28','2026-12-24','2026-12-25','2026-12-31','2027-01-01']});
const r2=x=>x==null||!Number.isFinite(x)?null:Math.round(x*100)/100;
const median=a=>{const v=a.filter(Number.isFinite).sort((x,y)=>x-y);if(!v.length)return null;const k=v.length>>1;return v.length%2?v[k]:(v[k-1]+v[k])/2};
// CME session date: bars at or after 15:00 AZ belong to the next date.
export function cmeSessionDate(tSec){const az=new Date((tSec-7*3600)*1000);if(az.getUTCHours()>=15)az.setUTCDate(az.getUTCDate()+1);return az.toISOString().slice(0,10)}
const slotKey=(tSec,sec)=>{const az=Math.floor(((tSec-7*3600)%86400+86400)%86400/sec)*sec;return `${String(Math.floor(az/3600)).padStart(2,'0')}:${String(Math.floor(az%3600/60)).padStart(2,'0')}`};

// Time-of-day + session pace for one bar size.
export function createPace(sec,P=IN_ZONE_DEFAULTS){
 const hist=new Map();const recent=[];
 return {
  rate(b){ // b: {t (start s), v}; uses only bars before b
   const prior=recent.slice(-P.paceBars);const ms=prior.length>=P.paceMinBars?median(prior):null;
   const sess=cmeSessionDate(b.t);const h=(hist.get(slotKey(b.t,sec))||[]).filter(x=>x.s!==sess).slice(-P.todSessions);
   const mt=h.length>=P.todMinSessions?median(h.map(x=>x.v)):null;
   return {paceSession:ms?r2(b.v/ms):null,paceTod:mt?r2(b.v/mt):null,todSessions:h.length};
  },
  add(b){recent.push(b.v);if(recent.length>200)recent.shift();
   const sess=cmeSessionDate(b.t);if(P.excludedSessions.includes(sess))return;
   const k=slotKey(b.t,sec);const h=hist.get(k)||[];const last=h.at(-1);
   if(!(last&&last.s===sess))h.push({s:sess,v:b.v});if(h.length>12)h.shift();hist.set(k,h)},
 };
}
const pace=x=>x?.paceTod??x?.paceSession??null;

// One tracker per zone visit.
export function createVisitRead({zone,visitId,approachSide,buf,startS,P=IN_ZONE_DEFAULTS}){
 const L={BOTTOM:zone.lo,MIDLINE:zone.mid,TOP:zone.hi};
 const expectedDefender=approachSide==='ABOVE'?'BUYERS':approachSide==='BELOW'?'SELLERS':'NONE';
 const minutes=[],tests=[],bars5=[],events=[];
 const active={};          // level -> 1m test in progress
 const early={};           // level -> {forming:bool, failing:bool} once per test
 const counters={DEFENSE_IN_PROGRESS:0,DEFENSE_FAILING:0,NEUTRAL:0,buy:0,sell:0,maxSweepDepth:{BOTTOM:0,MIDLINE:0,TOP:0}};
 const width=zone.hi-zone.lo;const reach=Math.max(2,0.1*width);
 function onMinute(m,{prevClose,atr,rate,mode}){
  const closeMs=(m.t+60)*1000;const vol=m.v||0;const tb=(m.buyAtAsk||0)+(m.sellAtBid||0);
  const buyPct=tb?m.buyAtAsk/tb:null;counters.buy+=m.buyAtAsk||0;counters.sell+=m.sellAtBid||0;
  // start / update / end 1m tests per level
  for(const k of Object.keys(L)){const p=L[k];const t=active[k];
   const touches=m.l<=p+P.touchPts&&m.h>=p-P.touchPts;
   if(!t){if(touches){const before=Number.isFinite(prevClose)?prevClose:m.o;
     const defender=before>p?'BUYERS':before<p?'SELLERS':(k==='MIDLINE'?expectedDefender:k==='BOTTOM'?'BUYERS':'SELLERS');
     active[k]={level:k,price:p,defender,startMs:m.t*1000,extreme:defender==='BUYERS'?m.l:m.h,minutes:0,buy:0,sell:0,away:0,paces:[],closedBack:false,wasBeyond:false};early[k]={}}}
   const a=active[k];if(!a)continue;
   a.minutes++;a.buy+=m.buyAtAsk||0;a.sell+=m.sellAtBid||0;const pr=pace(rate);if(pr!=null)a.paces.push(pr);
   if(a.defender==='BUYERS'){a.extreme=Math.min(a.extreme,m.l);if(m.l<p)a.wasBeyond=true;if(a.wasBeyond&&m.c>=p)a.closedBack=true}
   else{a.extreme=Math.max(a.extreme,m.h);if(m.h>p)a.wasBeyond=true;if(a.wasBeyond&&m.c<=p)a.closedBack=true}
   const depth=Math.max(0,a.defender==='BUYERS'?p-a.extreme:a.extreme-p);a.depthPts=r2(depth);
   counters.maxSweepDepth[k]=Math.max(counters.maxSweepDepth[k],r2(depth));
   a.away=Math.abs(m.c-p)>reach?a.away+1:0;
   if(a.away>=P.testEndAwayMin){finishTest(a,'1m',closeMs,m.c);delete active[k]}
  }
  // tag: the active test nearest to the close
  const act=Object.values(active).sort((x,y)=>Math.abs(m.c-x.price)-Math.abs(m.c-y.price))[0]||null;
  let tag='NEUTRAL',tagReason='no level test in progress';
  if(act){
   const p=act.price;const defShare=tb?(act.defender==='BUYERS'?m.buyAtAsk:m.sellAtBid)/tb:null;
   const fullThrough=act.defender==='BUYERS'?Math.max(m.o,m.c)<p:Math.min(m.o,m.c)>p;
   const back=act.defender==='BUYERS'?m.c>=p:m.c<=p;
   if(fullThrough){tag='DEFENSE_FAILING';tagReason=`1m full-body close through ${act.level} ${p} (defender ${act.defender})`}
   else if(back&&defShare!=null&&defShare>=P.defenderShare){tag='DEFENSE_IN_PROGRESS';
    tagReason=`${act.wasBeyond?`swept ${act.depthPts} pts beyond`:'touched'} ${act.level} ${p}, 1m close back on the ${act.defender} side, ${act.defender} ${Math.round(defShare*100)}%${pace(rate)!=null?`, pace ${pace(rate)}x`:''}`}
   else tagReason=`${act.level} ${p} test: no clear winner this minute`;
  }
  counters[tag]++;
  // absorption
  let absorption=null;const atrPts=Number.isFinite(atr)?atr:null;
  if(tb){const aggBuy=m.buyAtAsk>=m.sellAtBid;const share=(aggBuy?m.buyAtAsk:m.sellAtBid)/tb;const mv=aggBuy?m.c-m.o:m.o-m.c;
   const lim=Math.max(P.absorbMinPts,P.absorbAtrFrac*(atrPts??0));const pr=pace(rate);
   const beyondLevel=act?(aggBuy?m.c>act.price&&act.defender==='SELLERS':m.c<act.price&&act.defender==='BUYERS'):false;
   const raw={aggressor:aggBuy?'BUYERS':'SELLERS',aggressorPct:Math.round(share*100),pace:pr,movePts:r2(mv),limitPts:r2(lim),atr14:r2(atrPts)};
   absorption={...raw,flag:share>=P.absorbShare&&pr!=null&&pr>=P.absorbPace&&mv<=lim&&!beyondLevel?`${raw.aggressor}_ABSORBED`:null}}
  const rec={t:closeMs,o:m.o,h:m.h,l:m.l,c:m.c,vol,buy:m.buyAtAsk||0,sell:m.sellAtBid||0,buyPct:buyPct==null?null:Math.round(buyPct*100),
   aggressorSource:'RITHMIC_AGGRESSOR',dataMode:mode,paceSession:rate?.paceSession??null,paceTod:rate?.paceTod??null,todSessions:rate?.todSessions??0,
   atr14:r2(atrPts),level:act?.level??null,levelPrice:act?.price??null,distFromLevelPts:act?r2(m.c-act.price):null,
   sweepDepthPts:act?.depthPts??null,tag,tagReason,absorption};
  minutes.push(rec);if(minutes.length>P.maxMinutes)minutes.shift();
  // shadow early signals (2 straight minutes, same level)
  if(act){const prev=minutes.at(-2);const e=early[act.level]||(early[act.level]={});
   const two=prev&&prev.level===act.level&&prev.tag===tag;
   const pp=two?((pace({paceTod:prev.paceTod,paceSession:prev.paceSession})??0)+(pace(rate)??0))/2:null;
   if(two&&pp!=null&&pp>=P.earlyPace){
    if(tag==='DEFENSE_IN_PROGRESS'&&!e.forming){e.forming=true;events.push({type:'SHADOW_EARLY_FORMING',level:act.level,price:act.price,defender:act.defender,closePrice:m.c,barCloseMs:closeMs,avgPace:r2(pp),shadow:true})}
    if(tag==='DEFENSE_FAILING'&&!e.failing){e.failing=true;events.push({type:'SHADOW_EARLY_FAILING',level:act.level,price:act.price,defender:act.defender,closePrice:m.c,barCloseMs:closeMs,avgPace:r2(pp),shadow:true})}}
  }
  return rec;
 }
 function finishTest(a,tf,endMs,close){
  const p=a.price;const held=a.defender==='BUYERS'?close>=p-P.holdBandPts:close<=p+P.holdBandPts;const tb=a.buy+a.sell;
  tests.push({level:a.level,price:p,tf,defender:a.defender,startMs:a.startMs,endMs,sweepExtreme:a.extreme,depthPts:a.depthPts??0,
   closedBack:a.closedBack,held,buyPct:tb?Math.round(a.buy/tb*100):null,volPace:r2(median(a.paces))});
  if(tests.length>P.maxTests)tests.shift();
 }
 // Completed 5m / 10m bars: Engine 3 tests (+ the 5m bar list for Engine 4's comparison).
 function onBar(b,tf,rate){
  if(tf==='5m'){const tb=b.buy+b.sell;bars5.push({startMs:b.startS*1000,closeMs:b.closeS*1000,o:b.o,h:b.h,l:b.l,c:b.c,vol:b.v,buy:b.buy,sell:b.sell,
   buyPct:tb?Math.round(b.buy/tb*100):null,aggressorSource:'RITHMIC_AGGRESSOR',relVol20:rate?.paceSession??null,paceTod:rate?.paceTod??null,todSessions:rate?.todSessions??0});
   if(bars5.length>P.maxBars5)bars5.shift()}
  for(const k of Object.keys(L)){const p=L[k];if(!(b.l<=p+P.holdBandPts&&b.h>=p-P.holdBandPts))continue;
   const defender=k==='MIDLINE'?(b.o>=p?'BUYERS':'SELLERS'):k==='BOTTOM'?(b.o>=p?'BUYERS':'SELLERS'):(b.o<=p?'SELLERS':'BUYERS');
   const held=defender==='BUYERS'?b.c>=p-P.holdBandPts:b.c<=p+P.holdBandPts;const tb=b.buy+b.sell;
   const extreme=defender==='BUYERS'?b.l:b.h;
   tests.push({level:k,price:p,tf,defender,startMs:b.startS*1000,endMs:b.closeS*1000,sweepExtreme:extreme,
    depthPts:r2(Math.max(0,defender==='BUYERS'?p-extreme:extreme-p)),closedBack:defender==='BUYERS'?b.c>=p:b.c<=p,held,
    buyPct:tb?Math.round(b.buy/tb*100):null,volPace:rate?(rate.paceTod??rate.paceSession):null});
   if(tests.length>P.maxTests)tests.shift()}
 }
 function holder(level,nowMs){
  const xs=tests.filter(t=>t.level===level&&(t.tf==='5m'||t.tf==='10m')&&nowMs-t.endMs<=P.holderWindowMin*60e3);
  const held=s=>xs.filter(t=>t.held&&t.defender===s).length;const hb=held('BUYERS'),hs=held('SELLERS');
  const side=hb>=P.holderTests&&hb>hs?'BUYERS':hs>=P.holderTests&&hs>hb?'SELLERS':'NONE';
  const lead=hb>hs?'BUYERS':hs>hb?'SELLERS':null;const n=lead?Math.max(hb,hs):0;
  return {side,leader:lead,heldBuyers:hb,heldSellers:hs,ofTests:xs.length,
   text:lead?`${lead.toLowerCase()} held ${n} of the last ${xs.length} (${level.toLowerCase()}, ${P.holderWindowMin} min)`:`no held tests (${level.toLowerCase()}, ${P.holderWindowMin} min)`,
   confidence:n>=3?1:n===2?0.7:n===1?0.4:0}
 }
 return {onMinute,onBar,events:()=>events.slice(),
  out({nowMs,price,barSoFar,sinceMs=null,limit=P.maxMinutes}){
   const last=minutes.at(-1)||null;
   const act=Object.values(active).sort((x,y)=>Math.abs((price??0)-x.price)-Math.abs((price??0)-y.price))[0]||null;
   const ms=minutes.filter(x=>sinceMs==null||x.t>sinceMs).slice(-limit);
   const defSide=expectedDefender==='BUYERS'?1:expectedDefender==='SELLERS'?-1:0;
   return {schema:IN_ZONE_SCHEMA,version:1,zoneId:zone.id,engine18VisitId:visitId,visitStartMs:startS*1000,
    price,lo:zone.lo,mid:zone.mid,hi:zone.hi,bufferPts:r2(buf),approachSide,approachRule:'last completed 10m close outside zone + buffer (Engine 3 zoneBuffer)',
    expectedDefender,currentHolder:{MIDLINE:holder('MIDLINE',nowMs),TOP:holder('TOP',nowMs),BOTTOM:holder('BOTTOM',nowMs)},
    distFromMidPts:Number.isFinite(price)?r2((price-zone.mid)*(defSide||1)):null,
    sweep:act?{level:act.level,price:act.price,defender:act.defender,active:true,extreme:act.extreme,depthPts:act.depthPts??0,minutes:act.minutes,closedBack:act.closedBack}:null,
    minute:last?{t:last.t,vol:last.vol,buyPct:last.buyPct,paceSession:last.paceSession,paceTod:last.paceTod,todSessions:last.todSessions}:null,
    minuteCloseMs:last?.t??null,tag:last?.tag??'NEUTRAL',tagLevel:last?.level??null,tagReason:last?.tagReason??null,absorption:last?.absorption??null,
    shadowEarlyForming:events.some(e=>e.type==='SHADOW_EARLY_FORMING'&&e.barCloseMs===last?.t),
    shadowEarlyFailing:events.some(e=>e.type==='SHADOW_EARLY_FAILING'&&e.barCloseMs===last?.t),
    counters:{...counters,maxSweepDepth:{...counters.maxSweepDepth},minutes:minutes.length,buyPct:counters.buy+counters.sell?Math.round(counters.buy/(counters.buy+counters.sell)*100):null},
    barSoFar,tests:tests.slice(),bars5:bars5.slice(),shadowEvents:events.slice(-20),
    minutes:ms,minutesTotal:minutes.length,
    rules:{tags:'DEFENSE_IN_PROGRESS = test active, 1m close back on the defender side, defender >= 55%; DEFENSE_FAILING = 1m full-body close through (warning only); NEUTRAL otherwise',
     absorption:'aggressor >= 60%, pace >= 1.5x (time-of-day if >= 5 sessions else session), move <= max(0.5, 0.25 x 1m ATR14) toward the aggressor, no close beyond the level',
     tests:'completed 5m/10m bar touches the level (+/-0.5); held = close on the defender side or within 0.5; 1m tests end after 2 minutes away',
     holder:'3 held 5m/10m tests in 60 min = that side; confidence 0.4/0.7/1.0',
     early:'SHADOW only: 2 straight minutes same tag at the same level, average pace >= 1.5x',
     decisions:'unchanged: Engine 3 / Engine 4 decide on completed 5m / 10m bars; barSoFar is display only'},
    guarantees:{confirmationOnly:true,noOrders:true,engine6KeepsPermission:true}};
  }};
}
