// Engine 18 WATCHED LEVELS (owner / Engine 22 levels; issue #460). Pure: no sockets, timers or persistence.
//
// A separate channel from the Liquidity Map: watched levels are NOT subject to the map's 2+2 limit or the
// 8-pt minimum distance. Each level runs its own Track B level-event detector (re-arm after an event closes),
// so sweeps / reclaims / acceptance beyond are reported on exactly the price Engine 22 or the owner gave.
//
// Input per level: {id, price (tick-aligned), side: 'SUPPORT'|'RESISTANCE', source, armedAt (unix s or ISO,
// recorded BEFORE the touch), expiresAt? (unix s or ISO), degree?, label?}
// No lookahead: a level only sees minutes that close AFTER armedAt. Levels added late are replayed over the
// session minutes kept in memory (recomputed from the warm start after a restart; nothing is recorded).
//
// Confirmation only. Never buy/sell wording. Order-book size ("huge order level") is designed below but
// stays null until the Plan B order book (PR #415) is accepted and live.
import {createLevelEventDetector} from './engine18LevelEventDetector.js';

export const WATCHED_DEFAULTS=Object.freeze({
 tick:0.25,maxLevels:40,maxSessionMinutes:1600,reclaimHoldSec:60,acceptanceSec:300,approachPts:5,
 // Order-book design (used once the Plan B book is live):
 hugeMultiple:3,          // relative size >= 3x the median resting qty at the same distance from the touch
 hugePersistMin:3,        // ...and it persists for >= 3 minutes
});
export const WATCHED_SIDES=Object.freeze(['SUPPORT','RESISTANCE']);
const mst=t=>new Date((t-7*3600)*1000).toISOString().slice(11,16);
const toSec=v=>v==null||v===''?null:Number.isFinite(v)?Math.floor(v):Number.isFinite(Date.parse(v))?Math.floor(Date.parse(v)/1000):NaN;

export function validateWatchedLevel(x,{tick=0.25}={}){
 if(!x||typeof x!=='object')throw Error('watched level must be an object');
 const id=String(x.id??'');if(!/^[A-Za-z0-9_.:-]{1,64}$/.test(id))throw Error('watched level id invalid');
 const price=Number(x.price);if(!Number.isFinite(price)||price<=0)throw Error(`level ${id}: price invalid`);
 if(Math.abs(price/tick-Math.round(price/tick))>1e-9)throw Error(`level ${id}: price must be tick-aligned`);
 if(!WATCHED_SIDES.includes(x.side))throw Error(`level ${id}: side must be SUPPORT or RESISTANCE`);
 const source=String(x.source??'');if(!/^[A-Za-z0-9_.:-]{1,48}$/.test(source))throw Error(`level ${id}: source invalid`);
 const armedAt=toSec(x.armedAt);if(!Number.isSafeInteger(armedAt))throw Error(`level ${id}: armedAt required (before the touch)`);
 const expiresAt=toSec(x.expiresAt);if(expiresAt!==null&&(!Number.isSafeInteger(expiresAt)||expiresAt<=armedAt))throw Error(`level ${id}: expiresAt invalid`);
 const degree=x.degree==null?null:String(x.degree).slice(0,32);
 const label=x.label==null?null:String(x.label).slice(0,64);
 return {id,price,side:x.side,source,armedAt,expiresAt,degree,label};
}
export function parseWatchedLevelsConfig(json,opts){
 const raw=typeof json==='string'?JSON.parse(json):json;const list=Array.isArray(raw)?raw:raw?.levels;
 if(!Array.isArray(list))throw Error('watched levels config needs a levels array');
 return list.map(x=>validateWatchedLevel(x,opts));
}

export function createWatchedLevels(params={}){
 const P={...WATCHED_DEFAULTS,...params};
 const levels=new Map();          // id -> {def, det, lastT}
 const minutes=[];                // session minutes (bar-close t = m.t+60), for late-added levels
 let price=null,lastT=null;
 const newDet=()=>createLevelEventDetector({reclaimHoldSec:P.reclaimHoldSec,acceptanceSec:P.acceptanceSec,approachPts:P.approachPts});
 const bar=m=>({t:m.t+60,o:m.o,h:m.h,l:m.l,c:m.c,v:m.v,bid:m.sellAtBid,ask:m.buyAtAsk});
 function feedLevel(L,m){
  const t=m.t+60;
  if(L.def.expiresAt!==null&&t>L.def.expiresAt)return;
  if(!L.armed){
   if(t<=L.def.armedAt)return;
   // arm at the later of armedAt and the previous bar close, so the detector never sees older bars
   const armT=Math.max(L.def.armedAt,L.lastT??L.def.armedAt);
   L.det.arm({id:L.def.id,price:L.def.price,side:L.def.side,source:L.def.source,armedAt:armT});L.armed=true;
   if(t<=armT){L.lastT=t;return}
  }
  L.det.onBar(bar(m));L.lastT=t;
  L.bars.push({t,o:m.o,c:m.c,h:m.h,l:m.l});if(L.bars.length>P.maxSessionMinutes)L.bars.shift();
 }
 function add(x){
  const def=validateWatchedLevel(x,{tick:P.tick});
  if(!levels.has(def.id)&&levels.size>=P.maxLevels)throw Error('too many watched levels');
  const L={def,det:newDet(),armed:false,lastT:null,bars:[]};
  levels.set(def.id,L);
  for(const m of minutes)feedLevel(L,m);   // replay the session minutes we hold (no lookahead: armedAt gate)
  return def.id;
 }
 function remove(id){return levels.delete(id)}
 function onMinute(m){
  if(lastT!==null&&m.t<=lastT)return;lastT=m.t;price=m.c;
  minutes.push(m);if(minutes.length>P.maxSessionMinutes)minutes.shift();
  for(const L of levels.values())feedLevel(L,m);
 }
 // A new CME session drops the minute buffer (levels and their detectors stay).
 function newSession(){minutes.length=0}

 function fullBodyBeyond(L,from,to){
  const beyond=b=>L.def.side==='RESISTANCE'?Math.min(b.o,b.c)>L.def.price:Math.max(b.o,b.c)<L.def.price;
  return L.bars.filter(b=>b.t>=from&&b.t<=to&&beyond(b)).map(b=>mst(b.t-60));
 }
 function describe(L){
  const d=L.def,ev=L.det.events();
  const word=d.side==='RESISTANCE'?'above':'below';
  const sweeps=ev.filter(e=>e.classification||e.state!=='ARMED').map(e=>{
   const hs=e.history;const first=hs.find(h=>h.state==='PENETRATED');const end=hs.find(h=>h.state==='RECLAIMED'||h.state==='ACCEPTED_BEYOND');
   const extreme=first?(d.side==='RESISTANCE'?d.price+e.penetration:d.price-e.penetration):null;
   const fb=first?fullBodyBeyond(L,first.t-60,(end?.t??L.lastT)):[];
   const flow=e.flow?.beyond||null;
   return {classification:e.classification||null,state:e.state,
    approachedAt:hs[0]?mst(hs[0].t-60):null,penetratedAt:first?mst(first.t-60):null,
    resolvedAt:end?mst(end.t-60):null,extreme,penetrationPts:e.penetration||0,
    secondsBeyond:end?.evidence?.secondsBeyondTotal??end?.evidence?.secondsBeyond??null,
    flowWhileBeyond:flow?{volume:flow.volume,buyAtAsk:flow.buyAtAsk,sellAtBid:flow.sellAtBid,delta:flow.delta}:null,
    ownerRule:fb.length?{fullBodyClosesBeyond:fb,reading:e.classification==='SWEEP_RECLAIMED'
      ?`Break by the owner's full-body rule (${fb.join(', ')}), then failed: reclaimed`
      :e.classification==='ACCEPTED_BEYOND'?`Break by the owner's full-body rule (${fb.join(', ')}), accepted beyond`
      :`Full-body close ${word} (${fb.join(', ')})`}
     :{fullBodyClosesBeyond:[],reading:first?`No full-body close ${word} ${d.price}: wick only`:null},
    outcomes:e.outcomes||{}};
  });
  const last=ev[ev.length-1]||null;const lastClassified=[...ev].reverse().find(e=>e.classification)||null;
  const onOriginalSide=price==null?null:d.side==='RESISTANCE'?price<=d.price:price>=d.price;
  let state='ARMED';
  if(!L.armed)state='PENDING_ARM';
  else if(d.expiresAt!==null&&lastT!==null&&lastT+60>d.expiresAt)state='EXPIRED';
  else if(last&&!last.classification&&last.state!=='ARMED'&&last.state!=='EXPIRED')state=last.state==='RECLAIM_PENDING'?'RECLAIM_PENDING':last.state;
  else if(lastClassified?.classification==='SWEEP_RECLAIMED')state=onOriginalSide===false?'PENETRATED':'SWEPT_AND_HELD';
  else if(lastClassified?.classification==='ACCEPTED_BEYOND')state=onOriginalSide?'ACCEPTED_BEYOND_THEN_BACK':'BROKEN_FLIP';
  const sweptExtreme=sweeps.filter(s=>s.extreme!=null).reduce((a,s)=>a==null?s.extreme:(d.side==='RESISTANCE'?Math.max(a,s.extreme):Math.min(a,s.extreme)),null);
  const bandHi=d.side==='RESISTANCE'?(sweptExtreme??d.price):d.price, bandLo=d.side==='RESISTANCE'?d.price:(sweptExtreme??d.price);
  return {id:d.id,price:d.price,side:d.side,source:d.source,degree:d.degree,label:d.label,
   armedAt:mst(d.armedAt),expiresAt:d.expiresAt?mst(d.expiresAt):null,state,
   distancePts:price==null?null:Math.round(Math.abs(price-d.price)*100)/100,
   sweepExtreme:sweptExtreme,sweepCount:sweeps.filter(s=>s.classification==='SWEEP_RECLAIMED').length,
   sweeps:sweeps.slice(-6),
   invalidation:d.side==='RESISTANCE'
    ?`Sweep fails if price holds above ${d.price}: full-body 1-min closes above for 5+ min (accepted beyond)`
    :`Sweep fails if price holds below ${d.price}: full-body 1-min closes below for 5+ min (accepted beyond)`,
   restingOrders:null,restingOrdersReason:'ORDER_BOOK_NOT_LIVE',
   restingOrdersBand:{lo:bandLo,hi:bandHi},
   title:`${d.label||d.id} ${d.price} · ${state.replace(/_/g,' ').toLowerCase()} (${d.source})`};
 }
 return {add,remove,onMinute,newSession,
  list:()=>[...levels.values()].map(L=>({...L.def})),
  snapshot:()=>[...levels.values()].map(describe),
  size:()=>levels.size};
}

// ---------- Order-book design for "huge order level" (inactive until the Plan B book is live) ----------
// bookLevels: [{price, qty, orders}] for ONE side (asks for RESISTANCE, bids for SUPPORT), from the Plan B
// refresh book. depthByDistance(distTicks) -> median resting qty at that distance from the touch (rolling).
// Returns the restingOrders object for a watched level, always carrying the book quality label.
export function restingOrdersAt({level,band,bookLevels,touch,depthByDistance,quality,history=[],tick=0.25,
 hugeMultiple=WATCHED_DEFAULTS.hugeMultiple,hugePersistMin=WATCHED_DEFAULTS.hugePersistMin}){
 if(!quality||quality.state==='INVALID'||quality.state==='STALE')return {value:null,reason:'BOOK_'+(quality?.state||'MISSING')};
 const inBand=bookLevels.filter(b=>b.price>=band.lo-1e-9&&b.price<=band.hi+1e-9);
 const qty=inBand.reduce((a,b)=>a+b.qty,0),orders=inBand.reduce((a,b)=>a+b.orders,0);
 const distTicks=Math.round(Math.abs(((band.lo+band.hi)/2)-touch)/tick);
 const normal=depthByDistance?depthByDistance(distTicks):null;
 const relative=normal&&normal>0?Math.round(qty/(normal*Math.max(1,inBand.length||1))*100)/100:null;
 const isBig=relative!=null&&relative>=hugeMultiple;
 const streak=isBig?[...history,1].reverse().findIndex(x=>!x):0;
 const persistedMin=isBig?(streak===-1?history.length+1:streak):0;
 return {value:{level,band,qty,orders,levelsInBand:inBand.length,distanceTicksFromTouch:distTicks,
  normalQtyAtDistance:normal,relativeSize:relative,persistedMin,
  hugeOrderLevel:isBig&&persistedMin>=hugePersistMin,
  quality:{state:quality.state,label:quality.label||'DIAGNOSTIC_NOT_VERIFIED'}},reason:null};
}
