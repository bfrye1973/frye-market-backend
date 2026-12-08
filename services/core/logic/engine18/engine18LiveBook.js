// Engine 18 — LIVE order book (Plan B) for the live worker. Owner GO Dec 4 2026. Engine 18D audit of 4946794b (Dec 5):
// ARCHITECTURE PASS, live activation HOLD pending the corrections implemented here. NOT ACTIVE until 18D passes the
// corrected SHA and the owner approves: gated by ENGINE18_ORDER_BOOK_ENABLED=YES (default off).
//
// Read-only market data, TICKER plant only; no order plant, no recording, no raw book persisted.
// 18D rulings honored:
//  - Lifecycle: no DBO request before the session is authenticated AND the market-data subscription is accepted
//    (`armed`); quantities are published only after the correlated DBO subscription ACK for this generation is accepted;
//    every disconnect starts a NEW book generation (new Plan B book, subscription state cleared) and the wall tracker
//    resets on a generation change.
//  - Unknown quantity: NOT_OBSERVED is null, never 0. Missing liquidity never produces PULL/SWEEP; every reading carries
//    observation, quality, label, freshness (lastRefreshAgeMs) and ambiguity.
//  - HUGE (provisional shadow): separate BID and ASK reference populations (non-zero ticks within +/-8 pts of the touch,
//    same snapshot); HUGE when qty >= max(3 x median, p90) of that side, only with >= 20 reference observations on that
//    side. Reports basis, median, p90, samples, freshness, ambiguity. Not institutional identity, not a probability.
//  - Wall tracking runs in the COMPLETED-MINUTE pipeline (never from dashboard GETs). Traded volume = exact live prints at
//    that price tick inside that completed minute only (no warm-start / approximate volume, no future prints), computed
//    once per unique price and minute, so a map line and a zone level at the same price get identical evidence.
//    Classes: RESTING / HELD_CANDIDATE / PULL_CANDIDATE / SWEEP_CANDIDATE / THINNING / UNKNOWN. Descriptive only: never
//    fed to Engine 3 / 4 / 6 votes. Reset on disconnect (generation), session rollover, side or price change; entries not
//    updated for 2 windows expire.
//  - Private access: the server strips resting quantities and wall readings from /engine18/live unless the request
//    carries the owner key (ENGINE18_OWNER_KEY, protected env var, >= 24 chars). CORS is not authentication.
// 18D re-audit of b21d5e10 (Dec 5), three focused corrections:
//  - Stale liquidity: every READ re-checks generation, subscription and freshness (book refresh age, independent DBO
//    frame age, observation age) and suppresses cached quantities and walls immediately; a level id is bound to one
//    price/side wall at a time, so a reused id never returns another price's history.
//  - Walls: depletion uses only trades AFTER the observed peak, and needs complete live tape for every minute from the
//    peak to now; a missing minute, an unknown observation or a gap resets the evidence (-> UNKNOWN). The book
//    observation time is kept separately from the candle close.
//  - Private access: owner enrichment works on a deep copy, never on the shared snapshot; DBO starts only after the
//    session is authenticated AND the market-data subscription is accepted; independent DBO freshness monitoring.
import {createAutoSyncBook,parseExchangeTime} from './engine18RithmicRefreshBook.js';
import {encodeDboSnapshotRequest,encodeDboUpdatesRequest,parseSnapshotPart,parseUpdate,parseUpdatesAck,templateOf} from './engine18RithmicDboBook.js';

export const LIVE_BOOK_TEMPLATES=Object.freeze({snapshotRequest:115,snapshotPart:116,updatesRequest:117,updatesAck:118,update:160,endEvent:161});
export function orderBookEnabled(env=process.env){return env.ENGINE18_ORDER_BOOK_ENABLED==='YES'}
// 18D (Dec 5, accuracy-first): wall candidates stay UNKNOWN in the first shadow rollout (complete tape not yet proven).
export function wallsEnabled(env=process.env){return env.ENGINE18_BOOK_WALLS_ENABLED==='YES'}
export const BOOK_DEFAULTS=Object.freeze({hugeX:3,hugePct:0.9,refBandPts:8,minRefPerSide:20,wallDropFrac:0.5,pulledTradeFrac:0.25,sweptTradeFrac:0.5,
 heldMinFrac:0.5,wallWindowMin:15,maxLevels:48,tick:0.25,dboStaleMs:150000,obsMaxAgeMs:150000,bookMaxAgeMs:150000});
export const WALL=Object.freeze({RESTING:'RESTING',HELD:'HELD_CANDIDATE',PULL:'PULL_CANDIDATE',SWEEP:'SWEEP_CANDIDATE',THINNING:'THINNING',UNKNOWN:'UNKNOWN'});
const r2=x=>Math.round(x*100)/100;
const median=a=>{const v=[...a].sort((x,y)=>x-y);if(!v.length)return null;const k=v.length>>1;return v.length%2?v[k]:(v[k-1]+v[k])/2};
const pct=(a,p)=>{const v=[...a].sort((x,y)=>x-y);return v.length?v[Math.min(v.length-1,Math.floor(p*v.length))]:null};
const tickKey=(p,tick=0.25)=>Math.round(p/tick);

export function createLiveBook({symbol,exchange='CME',now=Date.now,params={},accuracy=null}={}){
 const P={...BOOK_DEFAULTS,...params};
 // accuracy (optional, descriptive): receives the frozen estimate vs fresh snapshot at each completed refresh.
 const mk=()=>createAutoSyncBook({symbol,exchange,now,...(accuracy?{onCompare:x=>accuracy.onCompare(x)}:{})});
 let book=mk();let generation=1,snapN=0;
 let armed=false,subscribed=null,rejected=null; // armed = authenticated + market-data subscription accepted (this generation)
 const st={snapshotsRequested:0,updates:0,snapshotParts:0,acks:0,uncorrelatedAcks:0,reseeds:0,lastError:null,blockedRequests:0,ignoredBeforeArm:0};
 let lastDboAt=null,armedAt=null,dirtyAt=null;
 const next=()=>`e18-g${generation}-snap-${++snapN}`;
 return {
  get generation(){return generation},
  get accuracy(){return accuracy},
  // Called by the session ONLY after login accepted + market-data subscription accepted.
  startFrames(){if(armed)return [];armed=true;armedAt=now();const id=next();const out=[encodeDboUpdatesRequest({symbol,exchange,subscribe:true,requestId:`e18-g${generation}-dbo-sub`})];
   if(book.beginRefresh(id)){st.snapshotsRequested++;out.push(encodeDboSnapshotRequest({symbol,exchange,requestId:id}))}return out},
  // Periodic: a 115 only when armed, not rejected, and Plan B says a refresh is due (60 s default, 15 s floor, one in flight).
  tickFrame(){if(!armed){st.blockedRequests++;return null}if(rejected||!book.refresh.refreshDue())return null;const id=next();
   if(!book.beginRefresh(id))return null;st.snapshotsRequested++;return encodeDboSnapshotRequest({symbol,exchange,requestId:id})},
  stopFrame(){return armed?encodeDboUpdatesRequest({symbol,exchange,subscribe:false,requestId:`e18-g${generation}-dbo-unsub`}):null},
  onFrame(data){let id;try{id=templateOf(data)}catch{if(armed){st.malformed=(st.malformed||0)+1;dirtyAt=now()}return false} // an unreadable frame may be a lost DBO update
   if(![116,118,160,161].includes(id))return false;
   if(!armed){st.ignoredBeforeArm++;return true} // DBO frames before this generation is armed are ignored
   try{
    // freshness advances only AFTER a frame parsed and was handled; a 116 counts via the completed refresh (Plan B)
    if(id===116){st.snapshotParts++;book.onSnapshotPart(parseSnapshotPart(data));return true}
    if(id===160){st.updates++;let et=null;try{et=parseExchangeTime(data)}catch{}const u=parseUpdate(data);book.onUpdate(u,{exchangeTime:et});lastDboAt=now();return true}
    if(id===118){st.acks++;const a=parseUpdatesAck(data);
     if(a.userMsg===`e18-g${generation}-dbo-unsub`)return true;
     if(a.userMsg!==`e18-g${generation}-dbo-sub`){st.uncorrelatedAcks++;return true}  // correlated ACK only
     subscribed=!!a.accepted;if(!a.accepted)rejected=a.rpCode??'REJECTED';return true}
    return true;
   }catch(e){st.lastError=String(e?.message||e).slice(0,120);st.malformed=(st.malformed||0)+1;dirtyAt=now();book.refresh.noteFailure('PARSE_ERROR');return true}},
  // New generation on every disconnect: fresh Plan B book, subscription state cleared.
  onDisconnect(reason='RECONNECT'){generation++;book=mk();armed=false;subscribed=null;rejected=null;lastDboAt=null;armedAt=null;dirtyAt=null;st.reseeds++;st.lastDisconnect=String(reason).slice(0,40)},
  status(){return {enabled:true,generation,armed,subscribed,rejected,...st,lastDboFrameAgeMs:lastDboAt==null?null:now()-lastDboAt,
   sync:book.status(),quality:book.refresh.quality(),label:book.refresh.label()}},
  // Independent DBO freshness: armed + ACKed + a 116/160 frame within dboStaleMs (or since arming, a grace of dboStaleMs).
  liveness(){if(!armed)return {ok:false,reason:'NOT_ARMED',generation};if(subscribed!==true)return {ok:false,reason:rejected?'DBO_SUBSCRIPTION_REJECTED':'DBO_SUBSCRIPTION_NOT_ACKED',generation};
   const lr=book.refresh.liquidity({keyLevels:[]});const refreshAt=Number.isFinite(lr?.lastRefreshAgeMs)?now()-lr.lastRefreshAgeMs:null;
   if(dirtyAt!=null){if(refreshAt!=null&&refreshAt>dirtyAt)dirtyAt=null;else return {ok:false,reason:'MALFORMED_DBO_FRAME_AWAITING_CLEAN_REFRESH',generation}}
   const ref=Math.max(lastDboAt??-Infinity,refreshAt??-Infinity,armedAt??-Infinity);if(!Number.isFinite(ref)||now()-ref>P.dboStaleMs)return {ok:false,reason:'DBO_STALE',generation};
   const q=book.refresh.quality();if(q==='STALE'||q==='INVALID'||q==='UNSEEDED')return {ok:false,reason:'BOOK_'+q,generation};
   return {ok:true,generation}},
  // Resting size at named levels. Suppressed until the correlated DBO ACK was accepted for this generation.
  restingAt(levels){
   const lv=(levels||[]).filter(l=>l&&Number.isFinite(l.price)).slice(0,P.maxLevels);
   const live=this.liveness();if(!live.ok)return {suppressed:true,reason:live.reason,generation,levels:[],observedAtMs:now()};
   const base=book.refresh.liquidity({keyLevels:[]});
   if(base.suppressed)return {suppressed:true,reason:base.reason,label:base.label,quality:base.quality,generation,levels:[],observedAtMs:now()};
   const observedAtMs=base.computedAtMs??now();
   const common={label:base.label,quality:base.quality,lastRefreshAgeMs:base.lastRefreshAgeMs,ambiguousOverlapOrders:base.ambiguousOverlap?.orders??0,generation,bookObservedAtMs:observedAtMs};
   const mid=base.midpoint;const grid=[];for(let p=Math.round((mid-P.refBandPts)*4)/4;p<=mid+P.refBandPts+1e-9;p+=0.25)grid.push({name:'ref',price:r2(p)});
   const ref={BID:[],ASK:[]};
   for(let i=0;i<grid.length;i+=64){const g=book.refresh.liquidity({keyLevels:grid.slice(i,i+64)});
    for(const k of g.keyLevels||[]){if(k.bidQty)ref.BID.push(k.bidQty);if(k.askQty)ref.ASK.push(k.askQty)}}
   const rule={};for(const s of ['BID','ASK']){const xs=ref[s];const med=median(xs),p90=pct(xs,P.hugePct);
    rule[s]={samples:xs.length,median:med,p90,hugeMinQty:xs.length>=P.minRefPerSide&&med!=null?Math.max(P.hugeX*med,p90):null,enoughSamples:xs.length>=P.minRefPerSide}}
   const out=[];
   for(let i=0;i<lv.length;i+=64){const g=book.refresh.liquidity({keyLevels:lv.slice(i,i+64).map(l=>({name:l.id??String(l.price),price:l.price}))});
    for(const k of g.keyLevels||[]){const side=k.bidQty?'BID':k.askQty?'ASK':null;const observed=k.observation==='OBSERVED_ORDERS';
     const qty=observed?(k.bidQty||0)+(k.askQty||0):null; // NOT_OBSERVED stays null (18D: never 0)
     const hm=side?rule[side].hugeMinQty:null;
     out.push({id:k.name,price:k.price,where:k.where,distanceFromTouchPts:k.distanceFromTouchPts,side,observation:k.observation,
      qty,orders:observed?(k.bidOrders||0)+(k.askOrders||0):null,huge:hm!=null&&qty!=null?qty>=hm:null,...common})}}
   return {suppressed:false,verified:false,evidence:'MIXED_ESTIMATE',midpoint:mid,observedAtMs,...common,
    hugeRule:{basis:`non-zero ticks within +/-${P.refBandPts} pts of the MIXED_ESTIMATE midpoint, per side, same read (not a single raw snapshot)`,bid:rule.BID,ask:rule.ASK,
     text:`HUGE = qty >= max(${P.hugeX} x median, p${Math.round(P.hugePct*100)}) of that side; needs >= ${P.minRefPerSide} samples (provisional shadow; not institutional identity, not a probability)`},levels:out};
  },
 };
}

// Exact live prints per completed minute and price tick (no warm-start / approximate volume).
export function createMinuteTape({tick=0.25,keepMinutes=30}={}){
 const byMin=new Map();
 return {
  add(tr){if(!Number.isFinite(tr?.price)||!Number.isFinite(tr?.size)||!Number.isFinite(tr?.minute))return;
   const m=byMin.get(tr.minute)||new Map();const k=tickKey(tr.price,tick);m.set(k,(m.get(k)||0)+tr.size);byMin.set(tr.minute,m);
   for(const t of byMin.keys())if(t<tr.minute-keepMinutes*60)byMin.delete(t)},
  // traded contracts at price inside the completed minute starting at minuteStartT; null when that minute has no live tape
  at(minuteStartT,price){const m=byMin.get(minuteStartT);if(!m)return null;return m.get(tickKey(price,tick))||0},
  has(minuteStartT){return byMin.has(minuteStartT)},
 };
}

// Wall classification over completed minutes. Keyed by generation|side|price (a price or side change starts fresh).
// Evidence (18D re-audit): each minute needs an observed quantity AND complete live tape for that minute; otherwise the
// evidence resets (status UNKNOWN). A gap between minutes also resets. Depletion counts only trades AFTER the minute in
// which the peak quantity was observed. A level id is bound to exactly one wall at a time.
export function createWallTracker(params={}){
 const P={...BOOK_DEFAULTS,...params};let walls=new Map();const idToKey=new Map();let gen=null,session=null;
 const resetAll=()=>{walls=new Map();idToKey.clear()};
 return {
  // obs = restingAt(); minuteStartT = start (s) of the completed minute; tradedAt(price) -> exact prints that minute or null;
  // lastPrice = that minute's close; sessionKey = current session id
  update(obs,{minuteStartT,tradedAt=()=>null,lastPrice=null,sessionKey=null}={}){
   if(gen!==null&&obs?.generation!=null&&obs.generation!==gen)resetAll();
   if(session!==null&&sessionKey!==null&&sessionKey!==session)resetAll();
   if(obs?.generation!=null)gen=obs.generation;if(sessionKey!==null)session=sessionKey;
   for(const [k,w] of walls)if(minuteStartT-w.lastT>2*P.wallWindowMin*60){walls.delete(k);for(const id of w.ids)if(idToKey.get(id)===k)idToKey.delete(id)}
   if(!obs||obs.suppressed){for(const w of walls.values()){w.status=WALL.UNKNOWN;w.hist=[]}return}
   const tvCache=new Map();const tv=p=>{const k=tickKey(p,P.tick);if(!tvCache.has(k))tvCache.set(k,tradedAt(p));return tvCache.get(k)};
   const done=new Set();
   for(const l of obs.levels){
    const id=String(l.id);const key=`${obs.generation}|${l.side??'NONE'}|${l.price}`;
    const prevKey=idToKey.get(id);if(prevKey&&prevKey!==key){const old=walls.get(prevKey);if(old)old.ids.delete(id)}idToKey.set(id,key);
    const w=walls.get(key)||{key,ids:new Set(),price:l.price,side:l.side,hist:[],status:WALL.UNKNOWN,statusAtT:null,lastT:minuteStartT};
    w.ids.add(id);walls.set(key,w);
    if(done.has(key))continue;done.add(key); // one evaluation per unique price/side per minute
    const traded=tv(l.price);const last=w.hist.at(-1);
    if(last&&minuteStartT-last.t>60)w.hist=[];                                   // connection / data gap: evidence resets
    w.lastT=minuteStartT;
    let s;
    if(l.qty==null||traded==null){w.hist=[];s=WALL.UNKNOWN}                     // unknown observation or missing tape
    else{
     w.hist.push({t:minuteStartT,qty:l.qty,traded,bookObservedAtMs:l.bookObservedAtMs??obs.observedAtMs??null});
     while(w.hist.length&&minuteStartT-w.hist[0].t>=P.wallWindowMin*60)w.hist.shift();
     let pi=0;w.hist.forEach((h,i)=>{if(h.qty>=w.hist[pi].qty)pi=i});const peak=w.hist[pi].qty;
     const afterPeak=w.hist.slice(pi+1).reduce((a,h)=>a+h.traded,0);              // trades after the peak minute only
     const drop=peak-l.qty;
     const through=Number.isFinite(lastPrice)&&(w.side==='BID'?lastPrice<l.price:w.side==='ASK'?lastPrice>l.price:false);
     const heldTrades=w.hist.filter(h=>h.qty>=P.heldMinFrac*peak).reduce((a,h)=>a+h.traded,0);
     if(w.hist.length<2)s=l.qty>0?WALL.RESTING:WALL.UNKNOWN; // HELD needs two positive comparable observations
     else if(peak>0&&drop>=P.wallDropFrac*peak&&pi<w.hist.length-1)
      s=afterPeak>=P.sweptTradeFrac*drop&&through?WALL.SWEEP:afterPeak<P.pulledTradeFrac*drop?WALL.PULL:WALL.THINNING;
     else if(heldTrades>0&&l.qty>0&&l.qty>=P.heldMinFrac*peak&&w.hist.filter(h=>h.qty>0).length>=2)s=WALL.HELD;
     else s=l.qty>0?WALL.RESTING:WALL.UNKNOWN;
     Object.assign(w,{qty:l.qty,peakQty:peak,tradedAfterPeak:afterPeak,bookObservedAtMs:l.bookObservedAtMs??obs.observedAtMs??null})}
    if(s!==w.status){w.status=s;w.statusAtT=minuteStartT}
    Object.assign(w,{huge:l.huge,label:obs.label,quality:obs.quality,ageMs:obs.lastRefreshAgeMs,ambiguous:obs.ambiguousOverlapOrders,generation:obs.generation})}
  },
  // the wall currently bound to this id (and only if it is still at this price / side when given)
  forId(id,{price=null,side}={}){const k=idToKey.get(String(id));const w=k?walls.get(k):null;if(!w)return null;
   if(price!=null&&w.price!==price)return null;if(side!==undefined&&w.side!==side)return null;return pubWall(w,P)},
  all(){return [...walls.values()].map(w=>pubWall(w,P))},
  size(){return walls.size},
 };
}
const pubWall=(w,P)=>({price:w.price,side:w.side??null,status:w.status,statusAtT:w.statusAtT,qty:w.qty??null,peakQty:w.peakQty??null,
 tradedAfterPeak:w.tradedAfterPeak??null,evidenceMinutes:w.hist.length,bookObservedAtMs:w.bookObservedAtMs??null,generation:w.generation??null,windowMin:P.wallWindowMin,huge:w.huge??null,label:w.label??null,quality:w.quality??null,
 lastRefreshAgeMs:w.ageMs??null,ambiguousOverlapOrders:w.ambiguous??null,verified:false,descriptiveOnly:true});

// Keys for the book: every Liquidity Map line + owner-zone TOP / MIDLINE / BOTTOM within +/-windowPts of price.
export function bookKeys(s,{windowPts=40}={}){
 const price=s?.price;const keys=[];const near=p=>Number.isFinite(p)&&(!Number.isFinite(price)||Math.abs(p-price)<=windowPts);
 for(const l of s?.lines||[])if(near(l.price))keys.push({id:`LINE:${l.id}`,price:l.price});
 for(const z of s?.zoneFeed?.zones||[])for(const k of ['TOP','MIDLINE','BOTTOM']){const L=z.levels?.[k];if(L&&near(L.price))keys.push({id:`ZONE:${z.zoneId}:${k}`,price:L.price})}
 // Owner / Engine 22 watched levels (exact level price).
 for(const w of s?.watchedLevels||[])if(w&&w.id!=null&&near(w.price))keys.push({id:`WATCH:${w.id}`,price:w.price});
 return keys;
}

// Completed-minute step: call once per completed minute from the minute pipeline. Never from HTTP.
export function createBookMinuteStep({liveBook,wall=createWallTracker(),tape=createMinuteTape(),windowPts=40}={}){
 let lastStep=null;let lastObs=null;
 return {
  tape,wall,
  step(s,{sessionKey=null}={}){ // s = worker snapshot after a completed minute (s.t = minute close, s)
   if(!s||!Number.isFinite(s.t))return false;const minuteStartT=s.t-60;if(lastStep===minuteStartT)return false;lastStep=minuteStartT;
   const keys=bookKeys(s,{windowPts});try{liveBook.accuracy?.setKeys(keys)}catch{}
   const obs=liveBook.restingAt(keys);lastObs={...obs,minuteClose:s.t}; // book observation time stays obs.observedAtMs
   wall.update(obs,{minuteStartT,tradedAt:p=>tape.at(minuteStartT,p),lastPrice:s.price,sessionKey});return true},
  lastObservation(){return lastObs},
 };
}

// Read-side enrichment for an AUTHORIZED owner request only. Works on a DEEP COPY: the shared snapshot is never modified,
// so a later unauthorized request can never see quantities attached here. Every read re-checks generation, subscription,
// DBO freshness and observation age; anything stale is suppressed immediately (even with no new completed minute).
export function enrichSnapshotForOwner(shared,{liveBook,minuteStep,now=Date.now,params={},walls=wallsEnabled()}){
 if(!shared)return shared;const P={...BOOK_DEFAULTS,...params};const s=structuredClone(shared);
 const obs=minuteStep.lastObservation();const wall=minuteStep.wall;const live=liveBook.liveness();
 let block=null;
 if(!obs)block='NO_COMPLETED_MINUTE_YET';
 else if(!live.ok)block=live.reason;
 else if(obs.generation!==live.generation)block='OBSERVATION_FROM_OLD_GENERATION';
 else if(obs.suppressed)block=obs.reason;
 else if(obs.observedAtMs==null||now()-obs.observedAtMs>P.obsMaxAgeMs)block='OBSERVATION_STALE';
 else if(obs.lastRefreshAgeMs==null||obs.lastRefreshAgeMs>P.bookMaxAgeMs)block='BOOK_REFRESH_STALE';
 // 18D: the cached observation must be for the EXACT current price of the line / zone level (fixed 0.25 tick).
 const onTick=p=>Number.isFinite(p)&&Math.abs(p/0.25-Math.round(p/0.25))<1e-9;
 const at=(id,curPrice)=>{if(block)return {available:false,reason:block};
  if(!onTick(curPrice))return {available:false,reason:'OFF_TICK_PRICE'};
  const x=obs.levels.find(v=>v.id===id);if(!x)return null;
  if(x.price!==curPrice)return {available:false,reason:'PRICE_CHANGED_SINCE_OBSERVATION',observedPrice:x.price};
  if(x.qty==null)return {available:false,reason:'NOT_OBSERVED',observation:x.observation};
  const w=walls?wall.forId(id,{price:curPrice,side:x.side}):null;
  return {available:true,qty:x.qty,orders:x.orders,side:x.side,observation:x.observation,huge:x.huge,where:x.where,
   wall:walls?(w?.status??WALL.UNKNOWN):WALL.UNKNOWN,wallReason:walls?null:'WALLS_DISABLED_TAPE_COMPLETENESS_NOT_PROVEN',wallSinceMinuteT:w?.statusAtT??null,peakQty:w?.peakQty??null,tradedAfterPeak:w?.tradedAfterPeak??null,
   label:x.label,quality:x.quality,lastRefreshAgeMs:x.lastRefreshAgeMs,ambiguousOverlapOrders:x.ambiguousOverlapOrders,generation:x.generation,
   bookObservedAtMs:x.bookObservedAtMs??obs.observedAtMs,stepMinuteClose:obs.minuteClose,verified:false,descriptiveOnly:true}};
 for(const l of s.lines||[]){const r=at(`LINE:${l.id}`,l.price);if(r)l.restingSize=r}
 for(const z of s.zoneFeed?.zones||[])for(const k of ['TOP','MIDLINE','BOTTOM']){const L=z.levels?.[k];if(!L)continue;const r=at(`ZONE:${z.zoneId}:${k}`,L.price);if(r)L.restingSize=r}
 // Watched levels: exact level price; the swept band is reported separately and not summed here.
 for(const w of s.watchedLevels||[]){if(!w||w.id==null)continue;const r=at(`WATCH:${w.id}`,w.price);if(r){w.restingOrders=r;w.restingOrdersReason=r.available?null:r.reason}
  else{w.restingOrders=null;w.restingOrdersReason=block||'OUTSIDE_BOOK_WINDOW'}}
 const iz=s.zoneFeed?.inZone;if(iz&&Array.isArray(iz.levels))for(const l of iz.levels){const r=l.id?at(`LINE:${l.id}`,l.price):null;if(r)l.restingSize=r}
 s.orderBook={...liveBook.status(),access:'OWNER',wallsEnabled:!!walls,suppressed:!!block,reason:block,hugeRule:block?null:obs.hugeRule??null,midpoint:block?null:obs.midpoint??null,
  bookObservedAtMs:obs?.observedAtMs??null,stepMinuteClose:obs?.minuteClose??null,lastRefreshAgeMs:obs?.lastRefreshAgeMs??null,
  ambiguousOverlapOrders:obs?.ambiguousOverlapOrders??null,
  accuracyLast:(()=>{try{return liveBook.accuracy?.report().last??null}catch{return null}})(),
  walls:block||!walls?[]:wall.all().filter(w=>w.generation===live.generation&&(w.status!==WALL.RESTING||w.huge)).slice(0,20),
  rule:'Plan B MIXED_ESTIMATE, EMPIRICALLY_RECONCILED_UNVERIFIED at best, never VERIFIED; HUGE and wall classes are provisional descriptive evidence, not engine votes'};
 return s;
}
// Public (unauthorized) snapshot: a shallow copy with no resting quantities or wall readings (shared object untouched).
export function publicOrderBookStub(shared,liveBook){if(!shared)return shared;return {...shared,orderBook:{enabled:true,access:'OWNER_KEY_REQUIRED',generation:liveBook.status().generation}}}
export function ownerAuthorized(req,env=process.env){const key=env.ENGINE18_OWNER_KEY;if(typeof key!=='string'||key.length<24)return false;
 const h=req?.headers?.['x-engine18-owner-key'];if(typeof h!=='string'||h.length!==key.length)return false;
 let d=0;for(let i=0;i<h.length;i++)d|=h.charCodeAt(i)^key.charCodeAt(i);return d===0}
