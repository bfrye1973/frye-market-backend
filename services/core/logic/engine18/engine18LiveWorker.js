// Engine 18 LIVE WORKER v1 (master plan §6c/§6d). Pure core: no sockets, no timers, no persistence.
// Input: Rithmic LastTrade/BBO messages as returned by parseInbound() (engine18RithmicPaperProbe.js).
// Output: a snapshot JSON for the real-time Engine 18 panel: the current read (warning/confirmation),
// fixed liquidity lines with level cards, the last 15 min of price vs flow, volume vs normal, the
// trend in lows/highs, and air pockets.
//
// Confirmation only. Never buy/sell instructions. Evidence counts are descriptive, not probabilities.
//
// Session hours: runs on every minute, overnight and Sunday open included (the owner trades all hours).
// Only two things need a session anchor:
//  - the volume profile and "session open" reference: profileSession 'SESSION' (default, live) uses the
//    CME session, anchored at the first minute after a gap of >= sessionGapMin (the daily halt / weekend);
//    'RTH' (parity with replayLiquidityMap) uses RTH minutes only;
//  - the flow reader's quiet-zone volume baseline keeps its own RTH rule (engine18FlowReader.js).
//
// Owner break rule (owner-locked Nov 30): a level BREAKS only on a COMPLETED 5-minute candle with a full body
// beyond it (matches Engine 3). A completed 1-minute full-body close beyond = DEFENSE_FAILING (early warning;
// may block new entries; not a break). See engine18BreakRule.js. Each line/watched level carries a vote for
// Engine 6: DEFENDED / UNDEFENDED / BROKEN. Detector evidence (Track B) is unchanged.
import {rankLevels} from './engine18MajorLevels.js';
import {createFlowReader} from './engine18FlowReader.js';
import {createLevelEventDetector} from './engine18LevelEventDetector.js';
import {createWatchedLevels} from './engine18WatchedLevels.js';
import {createSessionProfile,sessionStartFor} from './engine18SessionProfile.js';
import {levelVote,BREAK_RULE_TEXT} from './engine18BreakRule.js';
import {createZoneWatcher,zoneRecordRows} from './engine18ZoneWatcher.js';

// Engine 3 / Engine 4 contract (Dec 3):
// - midline vote BROKEN only when the feed's Engine 3 rule says so (completed 10m close beyond mid +/- 15% width, held by
//   the next 10m close); a 5m full-body close through the midline alone = FAILING. Edges keep the 5m full-body rule.
// - zones[].sizeClass and zones[].levels.<K>.vote for Engine 4; inZone gets contract, size class, votes and the
//   liquidity-map levels inside the zone + buffer (the same objects the chart labels, e.g. "7,338.5 · BUY FLOOR · held 10x").
// Engine 1 zone history (Dec 4): in-zone volume profile for each owner NEG zone within +/-150 pts of price,
// current session, 1-pt bins over zone +/- buffer (max(15% width, 2)). POC in the zone; edge drop-off = the first price
// from the in-zone POC toward each edge where volume falls below 30% of the POC's (the profile "falls off").
export function zoneProfiles({zones,sp,price,contract=null,windowPts=150,dropFrac=0.3}){
 const out=[];if(!sp||!Number.isFinite(price))return out;
 for(const c of zones?.neg||[]){const lo=c.low??c.lo,hi=c.high??c.hi;if(!Number.isFinite(lo)||!Number.isFinite(hi))continue;
  const mid=Math.round((lo+hi)/2*100)/100;if(Math.abs(mid-price)>windowPts)continue;
  const buf=Math.max(0.15*(hi-lo),2);const bins=sp.rangeBins({lo:lo-buf,hi:hi+buf,sessions:1,stepPts:1});
  const inZ=bins.filter(b=>b.price>=lo-1e-9&&b.price<=hi+1e-9);const tot=inZ.reduce((a,b)=>a+b.volume,0);
  let poc=null;for(const b of inZ)if(!poc||b.volume>poc.volume)poc=b;
  const drop=dir=>{if(!poc)return null;const xs=inZ.filter(b=>dir>0?b.price>poc.price:b.price<poc.price).sort((a,b)=>dir>0?a.price-b.price:b.price-a.price);
   const f=xs.find(b=>b.volume<dropFrac*poc.volume);return f?f.price:null};
  const buy=inZ.reduce((a,b)=>a+b.buy,0),sell=inZ.reduce((a,b)=>a+b.sell,0),approx=inZ.reduce((a,b)=>a+b.approx,0);
  out.push({zoneId:c.id,lo,hi,mid,bufferPts:Math.round(buf*100)/100,contract,session:'current',stepPts:1,
   bins:bins.map(b=>({p:b.price,v:Math.round(b.volume),b:Math.round(b.buy),s:Math.round(b.sell)})),
   totalVol:Math.round(tot),buyPct:buy+sell?Math.round(buy/(buy+sell)*100):null,approxShare:tot?Math.round(approx/tot*100)/100:null,
   poc:poc?poc.price:null,pocVsMidPts:poc?Math.round((poc.price-mid)*100)/100:null,dropOff:{top:drop(1),bottom:drop(-1)}})}
 return out;
}

export function enrichZoneFeed({zoneFeed,zones,lines=[],majorLevels=null,profile=null,contract=null,price=null}){
 const cards=new Map((zones?.neg||[]).map(c=>[c.id,c]));
 const map={MIDLINE:'mid',TOP:'high',BOTTOM:'low'};
 for(const z of zoneFeed.zones||[]){const c=cards.get(z.zoneId);if(!c)continue;
  const e3mid=z.levels?.MIDLINE?.e3?.state;const mid=c.edges?.mid;
  if(mid&&mid.vote==='BROKEN'&&e3mid!=='BROKEN'){mid.voteBefore10mRule='BROKEN';mid.vote='FAILING';mid.voteRule='MIDLINE_BROKEN_NEEDS_HELD_10M_CLOSE'}
  else if(mid&&e3mid==='BROKEN'&&mid.vote!=='BROKEN'){mid.voteBefore10mRule=mid.vote;mid.vote='BROKEN';mid.voteRule='HELD_10M_CLOSE_BEYOND_BAND'}
  z.sizeClass=c.sizeClass??null;z.sizeClassReason=c.sizeClassReason??null;
  for(const k of Object.keys(map)){const l=z.levels?.[k];const e=c.edges?.[map[k]];if(l)l.vote=e?.vote??null}}
 const iz=zoneFeed.inZone;if(!iz)return zoneFeed;
 const zf=(zoneFeed.zones||[]).find(z=>z.zoneId===iz.zoneId);
 iz.contract=contract;iz.source='RITHMIC';iz.sizeClass=zf?.sizeClass??null;iz.sizeClassReason=zf?.sizeClassReason??null;
 iz.votes={TOP:zf?.levels?.TOP?.vote??null,MIDLINE:zf?.levels?.MIDLINE?.vote??null,BOTTOM:zf?.levels?.BOTTOM?.vote??null};
 const lo=iz.lo-iz.bufferPts,hi=iz.hi+iz.bufferPts;
 const ranked=new Map((majorLevels?.ranked||[]).map(r=>[r.id,r]));const majors=[majorLevels?.above,majorLevels?.below].filter(Boolean);
 const lv=[];
 for(const l of lines){if(!Number.isFinite(l.price)||l.price<lo||l.price>hi)continue;const r=ranked.get(l.id);const mj=majors.find(m=>m.id===l.id);
  const kind=(l.sources||[]).includes('MIDLINE_ABSORPTION')?(l.side==='SELL'?'SELL_WALL':'BUY_FLOOR'):l.side==='BUY'?'BUY_FLOOR':l.side==='SELL'?'SELL_WALL':'LINE';
  lv.push({price:l.price,kind,id:l.id??null,strength:l.strength??null,heldCount:r?.parts?.held??null,state:l.vote??l.state??null,
   major:!!mj,label:mj?.shortLabel??(l.labels||[])[0]??null,sources:l.sources||[]})}
 for(const k of ['poc','vah','val'])if(Number.isFinite(profile?.[k])&&profile[k]>=lo&&profile[k]<=hi)lv.push({price:profile[k],kind:k.toUpperCase(),label:`${k.toUpperCase()} ${profile[k]}`,sources:['PROFILE']});
 iz.levels=lv.sort((a,b)=>b.price-a.price);
 return zoneFeed;
}
import {createZoneFeed} from './engine18ZoneFeed.js';
import {createLiquidityMap,referenceCandidates,profileCandidates,provenCandidates,sweepCandidates,
 ownerZoneCandidates,zonesContaining} from './engine18LiquidityMap.js';

export const LIVE_DEFAULTS=Object.freeze({
 tick:0.25,
 evaluateEveryMin:1,       // map evaluation cadence (live). Parity with replay: 30.
 profileEveryMin:5,        // volume profile refresh cadence. Parity with replay: 30.
 profileMinMinutes:30,     // minutes of session data before a profile is used
 profileWarmStart:true,    // build the first profile as soon as there is enough data (live). Parity: false.
 profileSession:'SESSION', // 'SESSION' | 'RTH'
 rthOpenUtcMin:14*60+30,
 sessionGapMin:30,         // a gap this long starts a new session (daily halt, weekend)
 ownerBreakRule:true,
 cardNearPts:10,           // show the live flow read on a card when price is this close
 readMemoryMin:5,          // keep a read on the panel for this long after it fired
 historyPerLevel:10,
});
const mst=t=>new Date((t-7*3600)*1000).toISOString().slice(11,16);
const READ_KIND={
 NO_DEFENSE:['WARNING','BUY_SIDE'],NO_DEFENSE_CLUSTER:['WARNING','BUY_SIDE'],ZONE_BREAKDOWN:['WARNING','BUY_SIDE'],
 ABSORPTION_BUYERS:['CONFIRMATION','BUY_SIDE'],ABSORPTION_CLUSTER:['CONFIRMATION','BUY_SIDE'],
 QUIET_ACCUMULATION:['CONFIRMATION','BUY_SIDE'],FLOOR_DEFENDED:['CONFIRMATION','BUY_SIDE'],ZONE_BREAKOUT_UP:['CONFIRMATION','BUY_SIDE'],
 CEILING_DEFENDED:['CONFIRMATION','SELL_SIDE'],QUIET_DISTRIBUTION:['CONFIRMATION','SELL_SIDE'],
};
const PRIORITY=['NO_DEFENSE_CLUSTER','NO_DEFENSE','ZONE_BREAKDOWN','ZONE_BREAKOUT_UP','ABSORPTION_CLUSTER',
 'ABSORPTION_BUYERS','QUIET_ACCUMULATION','QUIET_DISTRIBUTION','CEILING_DEFENDED','FLOOR_DEFENDED'];

// ---------- 1-minute bars from LastTrade / BBO ----------
// Trades: only LastTrade with presence bit 1 (actual trade); snapshot trades excluded. Aggressor 1 = buyer
// (lifts the offer -> buyAtAsk), 2 = seller (hits the bid -> sellAtBid). Unknown aggressor: classified by
// price vs the latest BBO (>= ask buyer, <= bid seller), otherwise volume only. Minute = trade timestamp.
// Completed minute -> public flow bar (Dec 13, Engine 29 ask; 18D findings Dec 15 applied).
// t = minute CLOSE (unix s). delta = buyAtAsk - sellAtBid.
// Provenance: src LIVE (built from live trades) or HISTORY (warm-start minutes from the history plant).
// LIVE minutes split the classified volume into exchange-flagged aggressor (aggressorQty) and an ESTIMATE
// inferred from the latest bid/ask when the exchange flag was missing (inferredQty); unclassifiedQty had
// neither. coverage: FULL, or PARTIAL_START for the first minute after start or after a gap of >1 minute
// (reconnect / feed gap): that minute may be missing trades. A reconnect inside one minute is not visible
// here; consumers also check the record's health.reconnects.
// Inconsistent totals are REJECTED, never hidden: flowValid=false and the flow fields are null.
const fin=x=>Number.isFinite(x)?x:null;
const nonneg=x=>x==null||x>=0;
export function minuteFlowBars(ms){
 return (ms||[]).filter(m=>m&&Number.isSafeInteger(m.t)&&m.t>0&&m.t%60===0).map(m=>{
  const src=m.src==='HISTORY'?'HISTORY':'LIVE';
  const v=fin(m.v),b=fin(m.buyAtAsk),a=fin(m.sellAtBid);
  const agg=src==='LIVE'?fin(m.aggressorQty):null,inf=src==='LIVE'?fin(m.inferredQty):null,unc=src==='LIVE'?fin(m.unclassifiedQty):null;
  let reason=null;
  if(v==null||b==null||a==null)reason='MISSING_TOTALS';
  else if(!(v>=0&&b>=0&&a>=0&&nonneg(agg)&&nonneg(inf)&&nonneg(unc)))reason='NEGATIVE_QTY';
  else if(b+a>v)reason='CLASSIFIED_EXCEEDS_TOTAL';
  else if(src==='LIVE'&&agg!=null&&inf!=null&&unc!=null&&agg+inf+unc!==v)reason='SPLIT_MISMATCH';
  const ok=reason==null;
  return {t:m.t+60,o:fin(m.o),h:fin(m.h),l:fin(m.l),c:fin(m.c),v,src,coverage:src==='LIVE'?(m.partialStart?'PARTIAL_START':'FULL'):'FULL',
   flowValid:ok,flowInvalidReason:reason,
   buyAtAsk:ok?b:null,sellAtBid:ok?a:null,delta:ok?b-a:null,
   unclassified:ok?(src==='LIVE'&&unc!=null?unc:v-b-a):null,
   aggressorQty:ok?agg:null,inferredQty:ok?inf:null}});
}
export function createMinuteBuilder({tick=0.25,onTrade=null}={}){
 let cur=null,bid=null,ask=null,lastMinute=null;const stats={trades:0,unknownAggressor:0,unclassified:0,skippedSnapshot:0,lateTrades:0};
 const close=()=>{const m=cur;cur=null;lastMinute=m.t;return {t:m.t,o:m.o,h:m.h,l:m.l,c:m.c,v:m.v,sellAtBid:m.sellAtBid,buyAtAsk:m.buyAtAsk,trades:m.trades,
  src:'LIVE',aggressorQty:m.aggressorQty,inferredQty:m.inferredQty,unclassifiedQty:m.unclassifiedQty,partialStart:m.partialStart}};
 return {
  // Returns an array of completed minutes (usually empty or one).
  ingest(msg){
   const out=[];
   if(msg?.kind==='BBO'){
    if(msg.clear&1)bid=null;if(msg.clear&2)ask=null;
    if(msg.bid!=null&&(msg.presence==null||(msg.presence&1)))bid=msg.bid;
    if(msg.ask!=null&&(msg.presence==null||(msg.presence&2)))ask=msg.ask;
    return out;
   }
   if(msg?.kind!=='TRADE')return out;
   if(msg.presence==null||(msg.presence&1)===0)return out;
   if(msg.snapshot){stats.skippedSnapshot++;return out}
   if(!Number.isFinite(msg.price)||!Number.isFinite(msg.size)||!Number.isFinite(msg.ts))return out;
   if(Math.abs(msg.price/tick-Math.round(msg.price/tick))>1e-6)return out;
   const t=Math.floor(msg.ts/1e6/60)*60;
   if(lastMinute!==null&&t<=lastMinute&&!cur){stats.lateTrades++;return out}
   if(cur&&t<cur.t){stats.lateTrades++;return out}
   if(cur&&t>cur.t)out.push(close());
   if(!cur)cur={t,o:msg.price,h:msg.price,l:msg.price,c:msg.price,v:0,sellAtBid:0,buyAtAsk:0,trades:0,
    aggressorQty:0,inferredQty:0,unclassifiedQty:0,partialStart:lastMinute===null||t-lastMinute>60};
   cur.h=Math.max(cur.h,msg.price);cur.l=Math.min(cur.l,msg.price);cur.c=msg.price;cur.v+=msg.size;cur.trades++;stats.trades++;
   let side=msg.aggressor===1?'B':msg.aggressor===2?'S':null;
   if(side)cur.aggressorQty+=msg.size;
   else{stats.unknownAggressor++;side=ask!=null&&msg.price>=ask?'B':bid!=null&&msg.price<=bid?'S':null;if(side)cur.inferredQty+=msg.size;else{stats.unclassified++;cur.unclassifiedQty+=msg.size}}
   if(side==='B')cur.buyAtAsk+=msg.size;else if(side==='S')cur.sellAtBid+=msg.size;
   if(onTrade)try{onTrade({tsSec:msg.ts/1e6,minute:t,price:msg.price,size:msg.size,side})}catch{}
   return out;
  },
  // Close the open minute once wall time has passed its end (+grace). nowSec = Unix seconds.
  tick(nowSec,graceSec=2){return cur&&nowSec>=cur.t+60+graceSec?[close()]:[]},
  stats(){return {...stats,openMinute:cur?.t??null,bid,ask}},
 };
}

// ---------- live core ----------
export function createLiveCore(params={}){
 const P={...LIVE_DEFAULTS,...params};
 const ownerZones=params.ownerZones||[];
 const reader=createFlowReader(params.flow||{});
 const map=createLiquidityMap({staleSec:{PROFILE:P.profileEveryMin*60+60}});
 const det=createLevelEventDetector({reclaimHoldSec:60});
 const armed=new Set();let sweepSince=-Infinity;
 let session=[],rth=[],sessionOpen=null,prevMinute=null,zonesAdded=false,lastProfile=null;
 let sessionId=null,sessionCount=0; // CME Globex session (17:00 Chicago open) of the current session
 let priorDay=params.priorDay&&Number.isFinite(params.priorDay.high)&&Number.isFinite(params.priorDay.low)?{...params.priorDay}:null;
 const minutes=[];const recentReads=[];const levelLog=new Map();const bodyBeyond=new Map();
 const checkpoints=[];let last=null;let lastEval=null;
 // Owner / Engine 22 watched levels (separate channel; not subject to the map's 2+2 / 8-pt rules).
 const watched=createWatchedLevels({tick:P.tick,flipOnBreak:true}); // Engine 22 / owner watched levels flip after a confirmed break (Dec 3); zone edges do not
 // Zone Watcher (issue #483): owner NEG + parent zones, edges and midline. Read-only zones; off when no zone text.
 const zoneWatcher=params.zoneWatcher===false||!(params.ownerZoneText||params.ownerZonePairs)?null
  :createZoneWatcher({...(params.zoneWatcherParams||{}),tick:P.tick,text:params.ownerZoneText||'',pairs:params.ownerZonePairs||null});
 // Zone feed + siren (Dec 3, owner GO): e3/e4 statuses per NEG zone level, absorption, two-stage siren. Never blocks the core.
 let zoneFeed=null;
 if(zoneWatcher&&params.zoneFeed!==false){try{zoneFeed=createZoneFeed({zones:zoneWatcher.pairs().neg,params:{tick:P.tick,...(params.zoneFeedParams||{})}})}catch{zoneFeed=null}}
 const watchedErrors=[];for(const w of params.watchedLevels||[]){try{watched.add(w)}catch(e){watchedErrors.push(String(e.message).slice(0,120))}}
 const key=p=>Math.round(p/P.tick);
 const logAt=(price,item)=>{const k=key(price);const a=levelLog.get(k)||[];a.push(item);if(a.length>P.historyPerLevel)a.shift();levelLog.set(k,a)};
 const historyNear=price=>{const out=[];for(const [k,a] of levelLog)if(Math.abs(k*P.tick-price)<=2)out.push(...a);return out.sort((x,y)=>x.t-y.t)};
 const arm=(price,source,t,ref)=>{const k=price.toFixed(2);if(armed.has(k))return;armed.add(k);
  det.arm({id:'A'+k,price,side:price<=ref?'SUPPORT':'RESISTANCE',source,armedAt:t})};
 const inRth=m=>Math.floor((m.t%86400)/60)>=P.rthOpenUtcMin;
 function newSession(m){
  if(session.length){const hi=Math.max(...session.map(x=>x.h)),lo=Math.min(...session.map(x=>x.l));priorDay={high:hi,low:lo,derived:true}}
  session=[];rth=[];sessionOpen=null;lastProfile=null;
 }
 function onMinute(m){
  for(const k of ['t','o','h','l','c','v','sellAtBid','buyAtAsk'])if(!Number.isFinite(m[k]))throw Error('bad minute field '+k);
  if(prevMinute&&m.t<=prevMinute.t)throw Error('minutes must be strictly increasing');
  // Session rollover (Dec 3 fix): TIME-based on the CME Globex open (17:00 Chicago = 16:00 MST), so a worker that
  // stays connected across the daily halt still rolls. A long gap (>= sessionGapMin) also rolls (legacy rule).
  const sid=sessionStartFor(m.t);
  const timeRoll=sessionId!==null&&sid!==sessionId;
  const gapRoll=P.profileSession==='SESSION'&&prevMinute&&m.t-prevMinute.t>=P.sessionGapMin*60;
  if(sessionId===null){sessionId=sid;sessionCount=1;if(zoneFeed)try{zoneFeed.newSession(sid)}catch{}}
  else if(timeRoll||gapRoll){newSession(m);watched.newSession();zoneWatcher?.newSession();if(zoneFeed)try{zoneFeed.newSession(sid)}catch{};if(timeRoll){sessionId=sid;sessionCount++}}
  prevMinute=m;minutes.push(m);if(minutes.length>600)minutes.shift();
  const snap=reader.onMinute(m);
  watched.onMinute(m);
  if(zoneWatcher)try{zoneWatcher.onMinute(m,snap.reads)}catch{} // never blocks the core
  if(zoneFeed)try{zoneFeed.onMinute(m)}catch{}
  for(const r of snap.reads)recentReads.push({t:m.t,...r});
  while(recentReads.length&&recentReads[0].t<m.t-P.readMemoryMin*60)recentReads.shift();
  session.push(m);
  if(inRth(m))rth.push(m);
  const profileBars=P.profileSession==='RTH'?rth:session;
  if(sessionOpen===null&&(P.profileSession==='RTH'?inRth(m):true))sessionOpen=m.o;
  const t=m.t+60;
  det.onBar({t,o:m.o,h:m.h,l:m.l,c:m.c,v:m.v,bid:m.sellAtBid,ask:m.buyAtAsk});
  for(const {kind,...c} of sweepCandidates(det.events(),{since:sweepSince})){
   if(kind==='HELD')map.add('PROVEN',c);else if(kind==='BROKEN')map.markBroken(c);
   logAt(c.price,{t:c.t,time:mst(c.t),type:c.label,state:c.state,penetrationPts:c.detail?.penetrationPts??null,
    ...(kind==='POKE'?{poke:true,countReason:c.countReason}:{})});
   sweepSince=Math.max(sweepSince,c.t)}
  for(const c of provenCandidates(snap)){map.add('PROVEN',{...c,t});
   logAt(c.price,{t,time:mst(t),type:c.label,touches:c.detail?.touches??null})}
  if(!zonesAdded&&ownerZones.length){for(const c of ownerZoneCandidates(ownerZones,{t}))map.add('OWNER_ZONE',c);zonesAdded=true}
  // Owner full-body rule (descriptive): remember the last full-body close below/above each known level.
  for(const k of armed){const lv=Number(k);
   if(Math.max(m.o,m.c)<lv)bodyBeyond.set(k+'|below',m.t);
   if(Math.min(m.o,m.c)>lv)bodyBeyond.set(k+'|above',m.t)}
  // arm for the NEXT bars (armedAt = this bar's close); point-in-time sources only
  const refs=referenceCandidates({t,price:m.c,sessionOpen,priorHigh:priorDay?.high,priorLow:priorDay?.low});
  for(const c of refs)arm(c.price,c.label,t,m.c);
  for(const z of ownerZones){arm(z.lo,'OWNER_'+z.kind+'_LOW',t,m.c);arm(z.hi,'OWNER_'+z.kind+'_HIGH',t,m.c)}
  // profile refresh
  const profileDue=(t%(P.profileEveryMin*60)===0)||(P.profileWarmStart&&lastProfile===null);
  let pockets=lastProfile?.airPockets||[];
  if(profileDue&&profileBars.length>=P.profileMinMinutes){
   const pc=profileCandidates(profileBars,{t});
   for(const c of pc.candidates)map.add('PROFILE',{...c,t});
   for(const c of refs)map.add('REFERENCE',{...c,t});
   lastProfile={t,airPockets:pc.airPockets,profile:pc.profile};pockets=pc.airPockets;
  }
  const evalDue=t%(P.evaluateEveryMin*60)===0;
  if(evalDue&&profileBars.length>=P.profileMinMinutes){
   lastEval=map.evaluate({t,price:m.c,airPockets:pockets});
   checkpoints.push({t,time:mst(t)+' MST',price:m.c,lines:lineSummary(lastEval),noLineReason:lastEval.noLineReason});
   if(checkpoints.length>200)checkpoints.shift();
  }
  last=buildSnapshot(m,snap);
  return last;
 }
 function lineSummary(ev){
  return ev.drawn.map(d=>({side:d.side,price:d.price,strength:d.strength,sources:d.sourceTypes,
   labels:Object.values(d.evidence).flatMap(e=>e.labels),state:d.state,airPocketsBetween:d.airPocketsBetween,
   insideOwnerZones:zonesContaining(ownerZones,d.price),...(d.flippedFrom?{flippedFrom:d.flippedFrom}:{})}));
 }
 function card(d,m){
  const dist=Math.abs(d.price-m.c);const near=dist<=P.cardNearPts;
  const k=d.price.toFixed(2);const wordBeyond=d.side==='BUY'?'below':'above';
  const lastBody=bodyBeyond.get(k+'|'+wordBeyond)??null;
  const provenT=d.evidence.PROVEN?.lastT??null;
  const homeSide=d.flippedFrom?(d.side==='BUY'?'SELL':'BUY'):d.side;
  const homeBeyond=homeSide==='BUY'?'below':'above';
  const invalidation=`Break = completed 5-min full-body close ${homeBeyond} ${d.price}; 1-min full-body close ${homeBeyond} = defense failing (early warning)`;
  const noDef=homeSide==='BUY'&&recentReads.some(r=>/^NO_DEFENSE/.test(r.type)&&Math.abs((r.level??m.c)-d.price)<=P.cardNearPts);
  const vote=levelVote({price:d.price,homeSide,hasProof:d.sourceTypes.includes('PROVEN')||d.state==='FLIPPED',
   lastProofT:d.lastProofT??null,bars1:minutes.map(b=>({t:b.t+60,o:b.o,h:b.h,l:b.l,c:b.c})),now:m.t+60,noDefenseRead:noDef});
  const flowNow=near?recentReads.filter(r=>r.t>=m.t-P.readMemoryMin*60).map(r=>({type:r.type,time:mst(r.t),read:r.read})):[];
  const hist=historyNear(d.price).map(h=>({time:h.time,type:h.type,...(h.state?{state:h.state}:{}),
   ...(h.penetrationPts!=null?{penetrationPts:h.penetrationPts}:{}),...(h.touches!=null?{touches:h.touches}:{})}));
  const near2=det.events().filter(e=>e.classification==='SWEEP_RECLAIMED'&&Math.abs(e.level-d.price)<=2);
  const sweepsCounted=near2.filter(e=>e.counted!==false).length,pokes=near2.filter(e=>e.counted===false).length;
  const proofT=d.lastProofT??d.evidence.PROVEN?.lastT??null;
  const priorSession=sessionId!==null&&proofT!=null&&proofT<=sessionId;
  return {id:d.id,side:d.side,price:d.price,strength:d.strength,distancePts:Math.round(dist*100)/100,
   priorSession,...(priorSession?{priorSessionNote:'PRIOR SESSION: proof is from an earlier session'}:{}),
   independentSourceTypes:d.independentSourceTypes,strengthExOwnerZone:d.strengthExOwnerZone,
   underTest:!!d.underTest,firstSeenT:d.firstSeenT??null,lastProofT:d.lastProofT??null,
   homeSide,vote:vote.vote,voteWarnings:vote.warnings,voteEvidence:vote.evidence,
   sweepsCounted,pokes,
   sources:d.sourceTypes,labels:Object.values(d.evidence).flatMap(e=>e.labels),state:d.state,
   ...(d.flippedFrom?{flippedFrom:d.flippedFrom}:{}),insideOwnerZones:zonesContaining(ownerZones,d.price),
   defenseHistory:hist,
   currentFlowRead:near?(flowNow.length?flowNow:[{type:'NONE',read:'No notable flow read at this level right now'}]):null,
   currentFlowNote:near?null:`Price ${Math.round(dist*4)/4} pts away`,
   airPocketsBetween:d.airPocketsBetween,
   ownerBreakRule:P.ownerBreakRule?{fullBodyCloseBeyondAt:lastBody?mst(lastBody):null,
    sinceLastProof:lastBody!=null&&(provenT==null||lastBody+60>provenT)}:null,
   invalidation,
   title:`${d.side} ${d.price}: ${d.sourceTypes.join(' + ')}${d.state?` · ${d.state}`:''}${priorSession?' · PRIOR SESSION':''}`};
 }
 function trend(){
  const w=minutes.slice(-15);if(w.length<15)return {lows:'NOT_ENOUGH_DATA',highs:'NOT_ENOUGH_DATA'};
  const blocks=[w.slice(0,5),w.slice(5,10),w.slice(10)];
  const lows=blocks.map(b=>Math.min(...b.map(x=>x.l))),highs=blocks.map(b=>Math.max(...b.map(x=>x.h)));
  const dir=a=>a[0]<a[1]&&a[1]<a[2]?'RISING':a[0]>a[1]&&a[1]>a[2]?'FALLING':'MIXED';
  return {lows:dir(lows),highs:dir(highs),lowsByBlock:lows,highsByBlock:highs};
 }
 // WATCH lines (Dec 3, owner): when no drawn map line exists on a side of price, show the nearest owner zone
 // edge on that side as an untested WATCH line. Not proof; not counted anywhere.
 function watchLines(ev,price){
  const out=[];const drawn=ev?ev.drawn:[];
  const edges=[];for(const z of ownerZones){edges.push({price:z.lo,edge:'bottom',z});edges.push({price:z.hi,edge:'top',z})}
  const seen=new Set();
  for(const side of ['BELOW','ABOVE']){
   const has=drawn.some(d=>side==='BELOW'?d.price<price:d.price>price);
   if(has)continue;
   const cands=edges.filter(e=>side==='BELOW'?e.price<price:e.price>price)
    .sort((a,b)=>side==='BELOW'?b.price-a.price:a.price-b.price);
   const e=cands.find(x=>!seen.has(x.price));if(!e)continue;seen.add(e.price);
   out.push({kind:'WATCH',side:side==='BELOW'?'BUY':'SELL',price:e.price,edge:e.edge,zone:`${e.z.kind} ${e.z.lo}-${e.z.hi}`,
    distancePts:Math.round(Math.abs(e.price-price)*100)/100,untested:true,countsAsProof:false,
    label:`WATCH ${e.price} · zone ${e.edge} · untested`});
  }
  return out;
 }
 function buildSnapshot(m,snap){
  const active=[...recentReads].reverse();
  const top=PRIORITY.map(p=>active.find(r=>r.type===p)).find(Boolean)||null;
  const [tone,side]=top?READ_KIND[top.type]||['INFO',null]:['NEUTRAL',null];
  const ev=lastEval;
  const voteList=(ev,m)=>[
   ...(ev?ev.drawn.map(d=>card(d,m)):[]).map(c=>({kind:'MAP_LINE',id:c.id,price:c.price,homeSide:c.homeSide,vote:c.vote,warnings:c.voteWarnings,asOf:m.t+60})),
   ...watched.snapshot().filter(w=>w.vote).map(w=>({kind:'WATCHED',id:w.id,price:w.price,homeSide:w.side==='RESISTANCE'?'SELL':'BUY',vote:w.vote,warnings:w.voteWarnings,asOf:m.t+60}))];
  return {schema:'engine18.live.v2',t:m.t+60,time:mst(m.t+60)+' MST',price:m.c,
   dataSource:'RITHMIC_TRADES_BBO',orderBook:'NOT_CONNECTED_V1',
   currentRead:{tone,side,type:top?.type??null,line:top?top.read:'No notable flow read right now',since:top?mst(top.t):null,
    activeReads:active.slice(0,6).map(r=>({type:r.type,time:mst(r.t),read:r.read,kind:READ_KIND[r.type]?.[0]??'INFO'}))},
   lines:ev?ev.drawn.map(d=>card(d,m)):[],
   watchedLevels:watched.snapshot(),
   watchLines:watchLines(ev,m.c),
   votes:voteList(ev,m),
   ...(watchedErrors.length?{watchedLevelErrors:watchedErrors}:{}),
   noLineReason:ev?ev.noLineReason:'WARMING_UP',
   last15:{changePts:snap.context.change15,delta:snap.context.delta15,
    minutes:minutes.slice(-15).map(b=>({time:mst(b.t),c:b.c,movePts:b.c-b.o,delta:b.buyAtAsk-b.sellAtBid,v:b.v}))},
   volumeVsNormal:{ratio:snap.context.volumeVsPrior45,basis:'median 1-min volume, last 15 min vs prior 45 min'},
   trend:trend(),
   airPockets:(lastProfile?.airPockets||[]).map(a=>({lo:a.lo,hi:a.hi})),
   profile:lastProfile?.profile??null,
   session:{mode:P.profileSession,open:sessionOpen,minutes:(P.profileSession==='RTH'?rth:session).length,priorDay,
    start:sessionId,startMst:sessionId!=null?new Date((sessionId-7*3600)*1000).toISOString().slice(0,16).replace('T',' '):null,
    sessionsSeen:sessionCount},
   rules:{ownerBreakRule:P.ownerBreakRule,breakRule:BREAK_RULE_TEXT,minSources:2,minDistancePts:8,maxPerSide:2,
    stickyUnderTest:'lines already drawn stay through their test; minDistance blocks only new lines; no bumping mid-test',
    vote:'DEFENDED / UNDEFENDED / BROKEN per level; warnings DEFENSE_FAILING (1-min full-body), NO_DEFENSE_READ'},
   note:'Confirmation only. Evidence counts are descriptive, not probabilities. Never buy/sell instructions.'};
 }
 return {onMinute,watched,addWatchedLevel:x=>{const id=watched.add(x);if(last)last={...last,watchedLevels:watched.snapshot()};return id},
  removeWatchedLevel:id=>{const r=watched.remove(id);if(last)last={...last,watchedLevels:watched.snapshot()};return r},
  zoneWatcher,zoneFeed,snapshot:()=>last,recentMinutes:(n=5)=>minutes.slice(-n),checkpoints:()=>checkpoints.slice(),sweeps:()=>det.events().filter(e=>e.classification),
  // used to rebuild the core when the owner zones file changes (replays this session's minutes)
  sessionMinutes:()=>session.slice(),priorDayInfo:()=>priorDay?{...priorDay}:null};
}

// Convenience: wire a minute builder to a core. ingest(msg) and tick(nowSec) return the latest snapshot
// when a minute closed, else null.
export function createLiveWorker(params={}){
 params={...params};
 // Session volume profile (price-by-volume): exact live trades + approximate warm-start minutes.
 const sp=createSessionProfile(params.sessionProfile||{});let warmLastT=null;
 const builder=createMinuteBuilder({tick:params.tick??0.25,onTrade:tr=>{if(warmLastT!==null&&tr.minute<=warmLastT)return;sp.addTrade(tr);if(params.onLiveTrade)try{params.onLiveTrade(tr)}catch{}}});
 let core=createLiveCore(params);let ownerZonesInfo=params.ownerZonesInfo||null;
 let lastT=null,dropped=0,errors=0;
 // Minutes must reach the core strictly increasing; a live minute that overlaps the warm-start history
 // (or arrives late) is dropped, never re-applied.
 const feed=ms=>{let s=null;for(const m of ms){if(lastT!==null&&m.t<=lastT){dropped++;continue}try{s=core.onMinute(m)}catch{errors++}lastT=m.t}return s};
 return {ingest:msg=>feed(builder.ingest(msg)),tick:now=>feed(builder.tick(now)),
  // Warm start: complete minutes from the HISTORY plant, oldest first.
  warm:minutes=>{const ms=[...minutes].sort((a,b)=>a.t-b.t).map(m=>({t:m.t,o:m.o,h:m.h,l:m.l,c:m.c,v:m.v,
   sellAtBid:m.sellAtBid,buyAtAsk:m.buyAtAsk,trades:m.trades??0,src:'HISTORY'}));
   for(const m of ms){if(warmLastT===null||m.t>warmLastT){sp.addMinuteApprox(m);warmLastT=m.t}}
   return feed(ms)},
  // `profile` = session volume profile (fixed bins + POC/VAH/VAL/HVN/air pockets). The map's own 120-row
  // profile used for line evidence stays available as `mapProfile`.
  // `zones` = Zone Watcher cards (issue #483); `zoneRecord` = their compact rows for the per-minute level record.
  snapshot:()=>{const s=core.snapshot();if(!s)return s;
   const profile=sp.snapshot({contract:params.contract??null});
   const profile3d=sp.snapshot({contract:params.contract??null,sessions:3});
   let zones=null,zoneError=null;
   if(core.zoneWatcher){try{zones=core.zoneWatcher.cards({profile,book:params.zoneBook?params.zoneBook():null})}
    catch(e){zoneError=String(e?.message||e).slice(0,160)}}
   let zoneFeed=null,zoneFeedError=null;
   if(core.zoneFeed){try{
    const lines=[...(s.lines||[]).map(l=>({price:l.price,sources:l.sources||[],label:(l.labels||[])[0]??null,id:l.id})),
     ...(s.watchLines||[]).filter(l=>Number.isFinite(l?.price)).map(l=>({price:l.price,sources:['OWNER_ZONE'],label:l.label??'owner zone',id:l.id??null}))];
    zoneFeed=core.zoneFeed.snapshot({t:s.t,price:s.price,lines,profile});
    // Owner absorption fix: absorbed beyond an edge = ACCUMULATION / DISTRIBUTION, not BROKEN.
    if(zones){const st=core.zoneFeed.edgeStates();for(const c of (zones.neg||[])){if(!c||!c.edges)continue;const f=st[c.id];if(!f)continue;
     for(const k of ['low','high']){const e=c.edges[k];const fs=f[k];if(!e)continue;e.flowState=fs;
      if(/^(ACCUMULATION|DISTRIBUTION)/.test(fs)&&e.vote==='BROKEN'){e.voteBeforeAbsorption='BROKEN';e.vote=fs;e.absorptionOverride=true}}}}
   }catch(e){zoneFeedError=String(e?.message||e).slice(0,160)}}
   // SHADOW (owner, Dec 3): repeated midline absorption = a seller / buyer wall line on the map (Engine 18 missed 7432.75)
   const absLines=(zoneFeed?.absorptionLines||[]).filter(w=>!(s.lines||[]).some(l=>Math.abs(l.price-w.price)<=1&&l.side===w.side)).map(w=>({
    id:`ABS_${w.zoneId}`,side:w.side,homeSide:w.side,price:w.price,state:null,vote:null,warnings:[],strength:2,strengthExOwnerZone:1,
    sources:['MIDLINE_ABSORPTION','OWNER_ZONE'],independentSourceTypes:['MIDLINE_ABSORPTION'],
    labels:[`${w.side==='SELL'?'seller':'buyer'} wall · midline absorption x${w.tests}`],underTest:false,shadow:true,absorption:{tests:w.tests,lastMs:w.lastMs,zoneId:w.zoneId},
    distancePts:Number.isFinite(s.price)?Math.round(Math.abs(w.price-s.price)*100)/100:null}));
   const linesOut=absLines.length?[...(s.lines||[]),...absLines]:s.lines;
   let majorLevels=null;try{const rk=rankLevels({lines:linesOut||[],price:s.price,profile});
    majorLevels={...rk.majors,ranked:rk.ranked}}catch(e){majorLevels={error:String(e?.message||e).slice(0,160)}}
   // Engine 3 / Engine 4 alignment (Dec 3): one meaning of BROKEN, size class + votes in the feed, inZone context.
   if(zoneFeed){try{enrichZoneFeed({zoneFeed,zones,lines:linesOut||[],majorLevels,profile,contract:params.contract??null,price:s.price})}catch(e){zoneFeed.enrichError=String(e?.message||e).slice(0,160)}}
   if(zoneFeed){try{zoneFeed.zoneProfiles=zoneProfiles({zones,sp,price:s.price,contract:params.contract??null})}catch(e){zoneFeed.zoneProfilesError=String(e?.message||e).slice(0,160)}}
   // Per-minute aggressor flow (Dec 13, Engine 29 ask): the last completed minutes, t = minute CLOSE (unix s),
   // matching snapshot t. Point in time: only completed minutes. Consumers dedupe by t.
   const recentBars=minuteFlowBars(core.recentMinutes?.(5)||[]).filter(b=>Number.isSafeInteger(s.t)&&b.t<=s.t);
   return {...s,bar:recentBars.find(b=>b.t===s.t)??null,recentBars,lines:linesOut,mapProfile:s.profile,profile,profile3d,majorLevels,...(core.zoneFeed?{zoneFeed,...(zoneFeedError?{zoneFeedError}:{})}:{}),...(ownerZonesInfo?{ownerZones:ownerZonesInfo}:{}),
    ...(core.zoneWatcher?{zones,zoneRecord:zones?zoneRecordRows(zones):null,...(zoneError?{zoneError}:{})}:{})}},
  // Owner zones file changed (owner's current file on main): rebuild the core with the new zones and replay
  // this session's minutes. Owner-zone evidence for the replayed minutes therefore uses the new file;
  // `ownerZones.appliedAt` marks when it was applied (Zone Lab: treat OWNER_ZONE evidence before that time as
  // not point-in-time).
  setOwnerZones({zones,text,info=null}){
   const mins=core.sessionMinutes();const pd=core.priorDayInfo();
   params={...params,ownerZones:zones,ownerZoneText:text};
   const nc=createLiveCore({...params,...(pd?{priorDay:pd}:{})});
   let replayErrors=0;for(const m of mins){try{nc.onMinute(m)}catch{replayErrors++}}
   core=nc;ownerZonesInfo=info?{...info,appliedAt:Date.now(),replayedMinutes:mins.length,replayErrors}:null;
   return {replayedMinutes:mins.length,replayErrors}},
  sessionProfile:sp,stats:()=>({...builder.stats(),droppedOverlapMinutes:dropped,minuteErrors:errors,lastMinuteT:lastT}),
  get core(){return core}};
}
