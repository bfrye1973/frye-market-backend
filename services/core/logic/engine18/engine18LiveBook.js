// Engine 18 — LIVE order book (Plan B) for the live worker. Owner GO Dec 4 2026. NOT ACTIVE until Engine 18D audits
// the exact SHA and the owner approves: gated by ENGINE18_ORDER_BOOK_ENABLED=YES (default off).
//
// What it does (read-only market data, TICKER plant only; no order plant, no recording, no raw book persisted):
//  - on the live ticker session: subscribe DBO updates (117) and request a full DBO snapshot (115) every 60 s through the
//    Plan B refresh book (engine18RithmicRefreshBook.js, 18D rulings 1-5: content-based reconciliation, never VERIFIED in
//    unsequenced mode, best label EMPIRICALLY_RECONCILED_UNVERIFIED, hard minimum 15 s cadence, one snapshot in flight);
//  - restingAt(levels): resting quantity / order count at each Liquidity Map line and owner-zone edge / midline
//    (MIXED_ESTIMATE view), suppressed with a reason whenever the book is UNSEEDED / STALE / INVALID / not two-sided;
//  - HUGE flag (provisional, shadow): resting qty at the level >= max(3 x median, 90th percentile) of the non-zero
//    quantities at every tick within +/-8 pts of the touch (same snapshot);
//  - wall tracker per level (one-minute steps, completed minutes only): RESTING (no test yet) / HELD (traded at the
//    price and qty still >= 50% of its peak, or reloaded) / PULLED (qty fell >= 50% from peak with traded volume at the
//    price < 25% of the drop) / SWEPT (qty fell >= 50% and traded volume >= 50% of the drop, price traded through).
//    Labels carry the book label; nothing here is VERIFIED.
import {createAutoSyncBook} from './engine18RithmicRefreshBook.js';
import {encodeDboSnapshotRequest,encodeDboUpdatesRequest,parseSnapshotPart,parseUpdate,parseUpdatesAck,templateOf} from './engine18RithmicDboBook.js';
import {parseExchangeTime} from './engine18RithmicRefreshBook.js';

export const LIVE_BOOK_TEMPLATES=Object.freeze({snapshotRequest:115,snapshotPart:116,updatesRequest:117,updatesAck:118,update:160,endEvent:161});
export function orderBookEnabled(env=process.env){return env.ENGINE18_ORDER_BOOK_ENABLED==='YES'}
export const BOOK_DEFAULTS=Object.freeze({hugeX:3,hugePct:0.9,refBandPts:8,wallDropFrac:0.5,pulledTradeFrac:0.25,sweptTradeFrac:0.5,wallWindowMin:15,maxLevels:48});
const r2=x=>Math.round(x*100)/100;
const median=a=>{const v=[...a].sort((x,y)=>x-y);if(!v.length)return null;const k=v.length>>1;return v.length%2?v[k]:(v[k-1]+v[k])/2};
const pct=(a,p)=>{const v=[...a].sort((x,y)=>x-y);return v.length?v[Math.min(v.length-1,Math.floor(p*v.length))]:null};

export function createLiveBook({symbol,exchange='CME',now=Date.now,params={}}={}){
 const P={...BOOK_DEFAULTS,...params};
 let book=createAutoSyncBook({symbol,exchange,now});let snapN=0,subscribed=null,rejected=null;
 const st={snapshotsRequested:0,updates:0,snapshotParts:0,acks:0,reseeds:0,lastError:null};
 return {
  // frames to send right after the market-data subscription is accepted
  startFrames(){const id=`e18-snap-${++snapN}`;const out=[encodeDboUpdatesRequest({symbol,exchange,subscribe:true,requestId:'e18-dbo-sub'})];
   if(book.beginRefresh(id)){st.snapshotsRequested++;out.push(encodeDboSnapshotRequest({symbol,exchange,requestId:id}))}return out},
  // called every few seconds by the session; returns a 115 frame when a refresh is due (Plan B decides cadence)
  tickFrame(){if(rejected||!book.refresh.refreshDue())return null;const id=`e18-snap-${++snapN}`;
   if(!book.beginRefresh(id))return null;st.snapshotsRequested++;return encodeDboSnapshotRequest({symbol,exchange,requestId:id})},
  stopFrame(){return encodeDboUpdatesRequest({symbol,exchange,subscribe:false,requestId:'e18-dbo-unsub'})},
  // returns true when the frame was a DBO frame (the session then skips its own parsing)
  onFrame(data){let id;try{id=templateOf(data)}catch{return false}
   try{
    if(id===116){st.snapshotParts++;book.onSnapshotPart(parseSnapshotPart(data));return true}
    if(id===160){st.updates++;let et=null;try{et=parseExchangeTime(data)}catch{}book.onUpdate(parseUpdate(data),{exchangeTime:et});return true}
    if(id===118){st.acks++;const a=parseUpdatesAck(data);if(a.userMsg==='e18-dbo-unsub')return true;subscribed=!!a.accepted;if(!a.accepted)rejected=a.rpCode??'REJECTED';return true}
    if(id===161)return true;
   }catch(e){st.lastError=String(e?.message||e).slice(0,120);book.refresh.noteFailure('PARSE_ERROR');return true}
   return false},
  onDisconnect(reason='RECONNECT'){book.refresh.forceReseed(reason);st.reseeds++;subscribed=null},
  status(){return {enabled:true,subscribed,rejected,...st,sync:book.status(),quality:book.refresh.quality(),label:book.refresh.label()}},
  // resting size at named levels + HUGE flag
  restingAt(levels){
   const lv=(levels||[]).filter(l=>l&&Number.isFinite(l.price)).slice(0,P.maxLevels);
   const base=book.refresh.liquidity({keyLevels:[]});
   if(base.suppressed)return {suppressed:true,reason:base.reason,label:base.label,quality:base.quality,levels:[]};
   const mid=base.midpoint;const grid=[];for(let p=Math.round((mid-P.refBandPts)*4)/4;p<=mid+P.refBandPts;p+=0.25)grid.push({name:'ref',price:r2(p)});
   const ref=[];for(let i=0;i<grid.length;i+=64){const g=book.refresh.liquidity({keyLevels:grid.slice(i,i+64)});
    for(const k of g.keyLevels||[]){const q=(k.bidQty||0)+(k.askQty||0);if(q>0)ref.push(q)}}
   const med=median(ref),p90=pct(ref,P.hugePct);const hugeMin=med!=null?Math.max(P.hugeX*med,p90??0):null;
   const out=[];for(let i=0;i<lv.length;i+=64){const g=book.refresh.liquidity({keyLevels:lv.slice(i,i+64).map(l=>({name:l.id??l.name??String(l.price),price:l.price}))});
    for(const k of g.keyLevels||[]){const q=(k.bidQty||0)+(k.askQty||0);
     out.push({id:k.name,price:k.price,where:k.where,distanceFromTouchPts:k.distanceFromTouchPts,side:k.bidQty?'BID':k.askQty?'ASK':null,
      qty:q||0,orders:(k.bidOrders||0)+(k.askOrders||0),observation:k.observation,huge:hugeMin!=null&&q>=hugeMin&&q>0})}}
   return {suppressed:false,label:base.label,quality:base.quality,verified:false,evidence:'MIXED_ESTIMATE',midpoint:mid,lastRefreshAgeMs:base.lastRefreshAgeMs,
    ambiguousOverlapOrders:base.ambiguousOverlap?.orders??0,hugeRule:{refMedianQty:med,refP90Qty:p90,hugeMinQty:hugeMin,refLevels:ref.length,
     text:`HUGE = resting qty >= max(${P.hugeX} x median, p${Math.round(P.hugePct*100)}) of non-zero ticks within +/-${P.refBandPts} pts of the touch (provisional)`},levels:out};
  },
 };
}

// Wall status per level over completed minutes. tradedAt(price, fromT, toT) = contracts traded at that price in the interval.
export function createWallTracker(params={}){
 const P={...BOOK_DEFAULTS,...params};const walls=new Map();
 return {
  // obs = restingAt() result; minuteT = close time (s) of the completed minute; tradedAt(price) = traded volume at price this minute;
  // lastPrice = last trade price of the minute
  update(obs,{minuteT,tradedAt=()=>0,lastPrice=null}={}){
   if(!obs||obs.suppressed)return;
   for(const l of obs.levels){const k=String(l.id);const w=walls.get(k)||{id:k,price:l.price,side:l.side,hist:[],peak:0,status:'RESTING',statusAtT:null,traded:0};
    w.price=l.price;if(l.side)w.side=l.side;const tv=Number(tradedAt(l.price))||0;w.traded+=tv;
    w.hist.push({t:minuteT,qty:l.qty,traded:tv});while(w.hist.length&&minuteT-w.hist[0].t>P.wallWindowMin*60)w.hist.shift();
    w.peak=Math.max(...w.hist.map(h=>h.qty));const drop=w.peak-l.qty;const tradedWin=w.hist.reduce((a,h)=>a+h.traded,0);
    const through=Number.isFinite(lastPrice)&&(w.side==='BID'?lastPrice<l.price:w.side==='ASK'?lastPrice>l.price:false);
    let s='RESTING';
    if(w.peak>0&&drop>=P.wallDropFrac*w.peak){s=tradedWin>=P.sweptTradeFrac*drop&&through?'SWEPT':tradedWin<P.pulledTradeFrac*drop?'PULLED':'THINNING'}
    else if(tradedWin>0&&l.qty>0)s='HELD';
    if(s!==w.status){w.status=s;w.statusAtT=minuteT}
    w.qty=l.qty;w.huge=!!l.huge;w.label=obs.label;walls.set(k,w)}
  },
  get(id){const w=walls.get(String(id));return w?{status:w.status,statusAtT:w.statusAtT,qty:w.qty,peakQty:w.peak,side:w.side??null,huge:w.huge,
   tradedAtPriceWindow:w.hist.reduce((a,h)=>a+h.traded,0),windowMin:P.wallWindowMin,label:w.label,verified:false}:null},
  all(){return [...walls.keys()].map(k=>({id:k,...this.get(k)}))},
 };
}

// Snapshot enrichment (called on every /engine18/live read; the wall tracker steps once per new completed minute).
// keys: every Liquidity Map line + owner-zone TOP / MIDLINE / BOTTOM within +/-windowPts of price.
export function createBookEnricher({liveBook,wall=createWallTracker(),sp=null,windowPts=40}={}){
 let lastMinute=null;const cum=new Map();
 const tradedAt=p=>{if(!sp)return 0;const b=sp.rangeBins({lo:p,hi:p,sessions:1,stepPts:0.25});const c=b.reduce((a,x)=>a+x.volume,0);
  const prev=cum.get(p);cum.set(p,c);return prev==null?0:Math.max(0,c-prev)};
 return function enrich(s){
  if(!s)return s;const price=s.price;const keys=[];
  for(const l of s.lines||[])if(Number.isFinite(l.price)&&(!Number.isFinite(price)||Math.abs(l.price-price)<=windowPts))keys.push({id:`LINE:${l.id}`,price:l.price});
  for(const z of s.zoneFeed?.zones||[])for(const k of ['TOP','MIDLINE','BOTTOM']){const L=z.levels?.[k];
   if(L&&Number.isFinite(L.price)&&(!Number.isFinite(price)||Math.abs(L.price-price)<=windowPts))keys.push({id:`ZONE:${z.zoneId}:${k}`,price:L.price})}
  const obs=liveBook.restingAt(keys);
  const t=s.t??s.minuteT??null;if(t!=null&&t!==lastMinute){lastMinute=t;try{wall.update(obs,{minuteT:t,tradedAt,lastPrice:price})}catch{}}
  const at=id=>{if(obs.suppressed)return {available:false,reason:obs.reason,label:obs.label};
   const x=obs.levels.find(v=>v.id===id);if(!x)return null;const w=wall.get(id);
   return {available:true,qty:x.qty,orders:x.orders,side:x.side,huge:x.huge,where:x.where,wall:w?.status??'RESTING',wallSinceT:w?.statusAtT??null,
    peakQty:w?.peakQty??x.qty,label:obs.label,verified:false}};
  for(const l of s.lines||[]){const r=at(`LINE:${l.id}`);if(r)l.restingSize=r}
  for(const z of s.zoneFeed?.zones||[])for(const k of ['TOP','MIDLINE','BOTTOM']){const L=z.levels?.[k];if(!L)continue;const r=at(`ZONE:${z.zoneId}:${k}`);if(r)L.restingSize=r}
  const iz=s.zoneFeed?.inZone;if(iz&&Array.isArray(iz.levels))for(const l of iz.levels){const r=l.id?at(`LINE:${l.id}`):null;if(r)l.restingSize=r}
  s.orderBook={...liveBook.status(),suppressed:!!obs.suppressed,reason:obs.reason??null,hugeRule:obs.hugeRule??null,midpoint:obs.midpoint??null,
   lastRefreshAgeMs:obs.lastRefreshAgeMs??null,ambiguousOverlapOrders:obs.ambiguousOverlapOrders??null,
   walls:wall.all().filter(w=>w.status!=='RESTING'||w.huge).slice(0,20),
   rule:'resting size = Plan B MIXED_ESTIMATE, EMPIRICALLY_RECONCILED_UNVERIFIED at best, never VERIFIED; HUGE and wall status are provisional (shadow)'};
  return s;
 };
}
