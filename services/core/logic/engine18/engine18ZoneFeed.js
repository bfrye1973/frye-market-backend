// Engine 18 ZONE FEED + two-stage LIQUIDITY SIREN (owner GO, Dec 3 2026). Pure: no sockets, timers or disk.
//
// For every owner NEGOTIATED zone (read-only, owner's current zones file) this module watches the MIDLINE and
// both EDGES on completed bars and publishes, side by side:
//   e3 = Engine 3 v7 rules (completed 10m bars; owner rules §10): hold = completed 10m close at the level,
//        within ±0.5 pt, or back on the defender's side by >= 0.25 pt; 3+ defended 10m tests in the session =
//        that side owns the midline; flip/break = completed 10m close beyond midline ± 15% of zone width,
//        held by the next completed 10m close also beyond the band.
//   e4 = Engine 4 v8 rules (completed 5m bars): touch within 0.1×ATR; bar side by 2 of 3 (CLV ±0.2, opposite
//        wick >= 40%, progress from last close) with none against; volume >= 1.0× 20-bar median AND >= 0.75×
//        the same 5m slot over the last 10 sessions; defense = vol >= 1.5×, wick >= 50%, close back inside;
//        DEFENDED needs two adjacent completed 5m bars on the defender side in the same visit; FAILING = completed
//        5m close through the midline against the defender; BROKEN = completed 5m close outside the zone heading
//        out (WEAK_BREAK when that bar's volume < 1.0×).
// Owner edge rule (Dec 3 fix): price sitting BEYOND an edge while aggressive orders cannot make progress is
// ABSORBED -> ACCUMULATION (below the bottom) / DISTRIBUTION (above the top), not BROKEN. An edge is BROKEN only
// on a completed 5m full-body close through it that is ACCEPTED (next completed 5m bar also closes beyond, or
// price progresses >= acceptPts further) and not absorbed. A wick back inside = SWEPT.
//
// Siren (owner rules §10: a sweep is only "forming"; GO after the midline is defended, then the 2nd candle):
//   SIREN_FORMING_LONG  = sweep below the bottom edge or the midline + absorption + a COMPLETED 5m bar closing back
//                         inside (above the midline for a midline sweep) on volume >= 1.5× the 20-bar median.
//   SIREN_GO_LONG       = after FORMING in the same zone: a completed 10m midline test held for BUYERS (Engine 3
//                         hold rule), then the 2nd candle (next completed 10m bar) closes on the buyers' side.
//   APLUSPLUS_*         = GO + Engine 22 Submicro corrective wave completing at the zone. Computed where Engine 22
//                         data lives (main backend; only waves with a real publishedAtMs). See engine18ZoneRead.js.
//   Mirrored for SHORT (top edge / midline from above). A new extreme beyond the sweep extreme cancels FORMING.
//   SHADOW path MIDLINE_REJECTION (owner, Dec 3 10:50 case: price came up into NEG 7420.25-7445.25, stalled half a
//   point under the 7432.75 midline and fell 30 pts; no sweep, so the sweep path stayed quiet):
//     FORMING = completed 5m bar that opened on the inside of the midline, reached within 1 pt of it, and closed
//               >= 3 pts back, against the attacker, on vol >= 1.0x, with absorption (attacker >= 50% of the
//               aggressive volume yet price went the other way) or a defender-side bar (Engine 4 2-of-3) on vol >= 1.0x.
//     GO      = the 2nd candle: the next completed 5m bar closes beyond the midline on the defender side and at or
//               beyond the FORMING close. A close back through the midline cancels; no 2nd candle in 2 bars expires.
//   ZONE_EXIT = the visit ends after price had closed inside the zone (REJECTED = left on the side it came from;
//               THROUGH = left out the far side). MIDLINE ABSORPTION = 5m midline tests where the attacker was >= 50%
//               of aggressive volume and price did not progress; 2+ by the same defender (48 h) = an absorption line
//               (seller wall / buyer wall) on the map. midlineFirst = nearest midlines above/below price and whether
//               they were tested this session (for Engine 22: an untested midline before a fib target is tested first).
//
// No lookahead: every timestamp is a completed-bar close (ms) at or before the snapshot. Confirmation only:
// Engine 18 never places trades; Engine 6 keeps permission. restingSize stays null until the Plan B order book
// passes Engine 18D (PR #400 / #415).
import {createVisitRead,createPace,IN_ZONE_DEFAULTS} from './engine18InZone.js';
export const ZONE_FEED_SCHEMA='engine18.zoneFeed.v1';
export const FEED_DEFAULTS=Object.freeze({
 tick:0.25,
 bufferPct:0.15,bufferMinPts:2,exitConfirmBars1m:2, // Engine 3 v7 visit end: 2 completed 1m closes outside zone + buffer
 approachMaxBars10:200,
 // e3 (Engine 3 v7)
 e3HoldTolPts:0.5,e3DefenderPts:0.25,e3BiasTests:3,midBandPct:0.15,
 // e4 (Engine 4 v8)
 e4MedianBars:20,e4SlotSessions:10,e4SlotMinSessions:3,e4SlotMin:0.75,e4VolMin:1.0,
 e4DefenseVol:1.5,e4DefenseWick:0.5,e4OppWick:0.4,e4Clv:0.2,e4TouchAtr:0.1,atrBars:14,
 // edge absorption / acceptance
 absorbMinMin:10,absorbQuietMin:10,absorbSellShare:0.55,acceptPts:2,midAbsorbMinMin:5,midAbsorbQuietMin:5,
 quickSweepMaxMin:5,sweepMaxMin:180,
 // siren
 sirenReclaimVol:1.5,sirenMaxAgeMin:240,
 // shadow: midline rejection siren, zone exit, midline absorption line
 midRejectTouchPts:1,midRejectPts:3,midRejectVol:1.0,midRejectAggShare:0.5,midRejectSideVol:1.0,midRejectGoBars:2,
 absorbAggShare:0.5,absorbLineMinTests:2,absorbLineWindowS:48*3600,
 keepTests:6,keepFlow:6,maxEvents:300,fullDetailWithinPts:200,
});
const LEVELS=['MIDLINE','TOP','BOTTOM'];
const r2=x=>x==null||!Number.isFinite(x)?null:Math.round(x*100)/100;
const median=a=>{const v=a.filter(Number.isFinite).sort((x,y)=>x-y);if(!v.length)return null;const k=v.length>>1;return v.length%2?v[k]:(v[k-1]+v[k])/2};
const mst=s=>Number.isFinite(s)?new Date((s-7*3600)*1000).toISOString().slice(11,16):null;

// ---------- bar aggregation (clock-aligned; completed when its last minute closes) ----------
function createAgg(sec){
 let cur=null;const done=[];
 return {
  add(m){ // m: completed 1m bar {t(start s),o,h,l,c,v,buyAtAsk,sellAtBid}; returns completed bars (0..2)
   const out=[];const k=Math.floor(m.t/sec)*sec;
   if(cur&&cur.startS!==k){cur.partial=true;done.push(cur);out.push(cur);cur=null}
   if(!cur)cur={startS:k,closeS:k+sec,o:m.o,h:m.h,l:m.l,c:m.c,v:0,buy:0,sell:0,n:0};
   cur.h=Math.max(cur.h,m.h);cur.l=Math.min(cur.l,m.l);cur.c=m.c;cur.v+=m.v;cur.buy+=m.buyAtAsk;cur.sell+=m.sellAtBid;cur.n++;
   if(m.t+60>=k+sec){done.push(cur);out.push(cur);cur=null}
   if(done.length>600)done.splice(0,done.length-600);
   return out},
  bars:()=>done};
}
const clv=b=>b.h>b.l?((b.c-b.l)-(b.h-b.c))/(b.h-b.l):0;
const lowerWick=b=>b.h>b.l?(Math.min(b.o,b.c)-b.l)/(b.h-b.l):0;
const upperWick=b=>b.h>b.l?(b.h-Math.max(b.o,b.c))/(b.h-b.l):0;
const fullBodyBelow=(b,x)=>Math.max(b.o,b.c)<x;
const fullBodyAbove=(b,x)=>Math.min(b.o,b.c)>x;
const deltaVsPrice=(b)=>{const d=b.buy-b.sell,mv=b.c-b.o;if(!b.v||Math.abs(d)<0.05*b.v||mv===0)return 'FLAT';return Math.sign(d)===Math.sign(mv)?'ALIGNED':'DIVERGENT'};
// Engine 4 v8 bar side: 2 of 3 (CLV, opposite wick, progress), none against. Colour is never used.
export function e4BarSide(b,prevClose,P=FEED_DEFAULTS){
 const votes=[];const c=clv(b);votes.push(c>=P.e4Clv?'BUYERS':c<=-P.e4Clv?'SELLERS':null);
 const lw=lowerWick(b),uw=upperWick(b);votes.push(lw>=P.e4OppWick&&uw<P.e4OppWick?'BUYERS':uw>=P.e4OppWick&&lw<P.e4OppWick?'SELLERS':null);
 votes.push(!Number.isFinite(prevClose)?null:b.c>prevClose?'BUYERS':b.c<prevClose?'SELLERS':null);
 const buy=votes.filter(v=>v==='BUYERS').length,sell=votes.filter(v=>v==='SELLERS').length;
 return buy>=2&&!sell?'BUYERS':sell>=2&&!buy?'SELLERS':'NONE';
}

export function createZoneFeed({zones=[],params={}}={}){
 const P={...FEED_DEFAULTS,...params};
 const a1=[];const a5=createAgg(300),a10=createAgg(600);
 const IZ={...IN_ZONE_DEFAULTS,...(params.inZone||{})};const pace1=createPace(60,IZ),pace5=createPace(300,IZ);let rate1=null;
 const slotHist=new Map();let sessionKey=null;let seqUsed=new Map();
 const events=[];let lastT=null;
 const state=new Map(zones.map(z=>[z.id,newZoneState(z)]));
 function newZoneState(z){
  const width=z.hi-z.lo;const buf=Math.max(P.bufferPct*width,P.bufferMinPts);
  const lv=k=>({key:k,price:k==='MIDLINE'?z.mid:k==='TOP'?z.hi:z.lo,
   e3:{tests:[],held:{BUYERS:0,SELLERS:0},failCloseAtS:null,brokenAtS:null,lastStateS:null},
   e4:{status:'UNTESTED',barCloseS:null,touched:false,pendingDefense:null,weakBreak:false,flow:[],lastEvent:null},
   ep:null,lastEp:null});
  return {z,width,buf,midBand:P.midBandPct*width,turns:[],visit:null,lastOutside:null,lastOutside10:null,lastOutside10S:null,outsideCount:0,visitN:0,
   levels:Object.fromEntries(LEVELS.map(k=>[k,lv(k)])),siren:null,sirenHistory:[]};
 }
 function emit(ev){
  const k=ev.barCloseMs;const i=seqUsed.get(k)||0;seqUsed.set(k,i+1);if(seqUsed.size>3000)seqUsed=new Map([...seqUsed].slice(-1000));
  ev.seq=k+i;ev.eventId=[ev.zoneId,ev.level,ev.type,k].join('|');
  events.push(ev);if(events.length>P.maxEvents)events.splice(0,events.length-P.maxEvents);
 }
 const med5=()=>median(a5.bars().slice(-P.e4MedianBars-1,-1).map(b=>b.v));       // prior 20 completed 5m bars
 const med5Incl=b=>{const xs=a5.bars().filter(x=>x.closeS<b.closeS).slice(-P.e4MedianBars).map(x=>x.v);return median(xs)};
 const med10Prior=b=>median(a10.bars().filter(x=>x.closeS<b.closeS).slice(-20).map(x=>x.v));
 const atr5=b=>{const xs=a5.bars().filter(x=>x.closeS<=b.closeS).slice(-(P.atrBars+1));if(xs.length<2)return null;let s=0,n=0;
  for(let i=1;i<xs.length;i++){const p=xs[i-1].c,x=xs[i];s+=Math.max(x.h-x.l,Math.abs(x.h-p),Math.abs(x.l-p));n++}return s/n};
 const slotOf=b=>Math.floor(((b.startS-7*3600)%86400+86400)%86400/300);
 function slotRatio(b){const h=slotHist.get(slotOf(b))||[];const prior=h.filter(x=>x.session!==sessionKey).slice(-P.e4SlotSessions).map(x=>x.v);
  if(prior.length<P.e4SlotMinSessions)return {ratio:null,sessions:prior.length};const m=median(prior);return {ratio:m?b.v/m:null,sessions:prior.length}}
 function recordSlot(b){const k=slotOf(b);const h=slotHist.get(k)||[];h.push({session:sessionKey,v:b.v});if(h.length>12)h.shift();slotHist.set(k,h)}

 // ---------- candle turns at the zone (closed 5m / 10m only; Engine 1 zone history, Dec 4) ----------
 // WICK_REJECTION = a wick through a level (edge or midline) of >= max(1 pt, 25% of the bar range) and a close back on the
 // other side; MIDLINE_TEST = the bar touches the midline +/-0.5 (held = close on the open's side or within 0.5);
 // BODY_CLOSE_BEYOND_TOP / _BOTTOM = full body beyond the edge. Zones within +/-150 pts of the close only.
 function recordTurns(b,tf){
  for(const s of state.values()){const {z}=s;if(Math.abs(b.c-z.mid)>150)continue;
   if(!(b.l<=z.hi+s.buf&&b.h>=z.lo-s.buf))continue;
   const kinds=[];const rng=Math.max(b.h-b.l,0.25);const minW=Math.max(1,0.25*rng);
   for(const [k,L] of [['TOP',z.hi],['MIDLINE',z.mid],['BOTTOM',z.lo]]){
    if(b.h-L>=minW&&b.c<L&&Math.max(b.o,b.c)<=L+0.25)kinds.push({kind:'WICK_REJECTION',level:k,price:L,side:'ABOVE',wickPts:r2(b.h-Math.max(L,Math.max(b.o,b.c)))});
    if(L-b.l>=minW&&b.c>L&&Math.min(b.o,b.c)>=L-0.25)kinds.push({kind:'WICK_REJECTION',level:k,price:L,side:'BELOW',wickPts:r2(Math.min(L,Math.min(b.o,b.c))-b.l)})}
   if(b.l<=z.mid+0.5&&b.h>=z.mid-0.5){const def=b.o>=z.mid?'BUYERS':'SELLERS';kinds.push({kind:'MIDLINE_TEST',level:'MIDLINE',price:z.mid,defender:def,held:def==='BUYERS'?b.c>=z.mid-0.5:b.c<=z.mid+0.5})}
   if(Math.min(b.o,b.c)>z.hi)kinds.push({kind:'BODY_CLOSE_BEYOND_TOP',level:'TOP',price:z.hi});
   if(Math.max(b.o,b.c)<z.lo)kinds.push({kind:'BODY_CLOSE_BEYOND_BOTTOM',level:'BOTTOM',price:z.lo});
   if(!kinds.length)continue;const tb=b.buy+b.sell;
   s.turns.push({tf,startMs:b.startS*1000,closeMs:b.closeS*1000,o:b.o,h:b.h,l:b.l,c:b.c,vol:b.v,buyPct:tb?Math.round(b.buy/tb*100):null,kinds});
   if(s.turns.length>80)s.turns.shift()}
 }

 // ---------- in-zone minute read (engine18.inZone.v1) ----------
 function atr1(){const xs=a1.slice(-(IZ.atrBars+1));if(xs.length<2)return null;let s=0;for(let i=1;i<xs.length;i++){const p=xs[i-1].c,x=xs[i];s+=Math.max(x.h-x.l,Math.abs(x.h-p),Math.abs(x.l-p))}return s/(xs.length-1)}
 function finishVisits(){
  for(const s of state.values()){const ep=s.endPending;if(!ep)continue;s.endPending=null;const v=s.visit;if(!v)continue;const {z}=s;
   if(v.inside1m)emit({type:'ZONE_EXIT',zoneId:z.id,visitId:v.id,level:ep.exitSide==='BELOW'?'BOTTOM':'TOP',side:ep.exitSide==='BELOW'?'SELLERS':'BUYERS',
    price:ep.exitSide==='BELOW'?z.lo:z.hi,exitPrice:ep.m.c,exitType:ep.exitSide===v.approachSide?'REJECTED':'THROUGH',approachSide:v.approachSide,
    barCloseMs:ep.closeS*1000,shadow:true});
   v.endedS=ep.closeS;s.lastVisit=v;s.visit=null;s.outsideCount=0}}
 function inZoneMinute(s,m){const rd=s.visit?.read;if(!rd)return;
  const prev=a1.length>=2?a1[a1.length-2].c:null;
  const n0=rd.events().length;rd.onMinute(m,{prevClose:prev,atr:atr1(),rate:rate1,mode:m.src==='HISTORY'?'HISTORY':'LIVE'});
  for(const e of rd.events().slice(n0))emit({...e,zoneId:s.z.id,visitId:s.visit.id})}
 function barSoFar(sec,def,mid){if(lastT==null)return null;const k=Math.floor((lastT+60)/sec)*sec;const ms=a1.filter(x=>x.t>=k);if(!ms.length)return null;
  const b={startMs:k*1000,o:ms[0].o,h:Math.max(...ms.map(x=>x.h)),l:Math.min(...ms.map(x=>x.l)),c:ms.at(-1).c,vol:ms.reduce((a,x)=>a+x.v,0),
   buy:ms.reduce((a,x)=>a+x.buyAtAsk,0),sell:ms.reduce((a,x)=>a+x.sellAtBid,0),minutes:ms.length,complete:false};
  b.buyPct=b.buy+b.sell?Math.round(b.buy/(b.buy+b.sell)*100):null;b.closesDefenderSide=def==='BUYERS'?b.c>=mid:def==='SELLERS'?b.c<=mid:null;return b}
 function pickVisit(price){const act=[...state.values()].filter(s=>s.visit?.read);if(!act.length)return null;
  if(Number.isFinite(price)){const inside=act.find(s=>price>=s.z.lo&&price<=s.z.hi);if(inside)return inside;
   const d=s=>price<s.z.lo?s.z.lo-price:price>s.z.hi?price-s.z.hi:0;return act.sort((a,b)=>d(a)-d(b))[0]}
  return act[0]}

 // ---------- per 1m: visits + edge/midline "beyond" episodes (absorption) ----------
 function on1m(m){
  const closeS=m.t+60;
  for(const s of state.values()){
   const {z}=s;
   // visit (Engine 3 v7 style: zone or near-zone buffer on the approach side only)
   const side=m.c>z.hi?'ABOVE':m.c<z.lo?'BELOW':null;
   // approach side (Engine 3 zoneBuffer): last completed 10m close outside zone + buffer; none within 200 bars = UNKNOWN (no buffer)
   const a10s=s.lastOutside10&&closeS-s.lastOutside10S<=P.approachMaxBars10*600?s.lastOutside10:null;
   const appr=s.visit?s.visit.approachSide:(a10s||'UNKNOWN');
   const bandLo=appr==='BELOW'?z.lo-s.buf:z.lo,bandHi=appr==='ABOVE'?z.hi+s.buf:z.hi;
   const touches=m.l<=bandHi&&m.h>=bandLo;
   if(!s.visit){
    if(touches){s.visitN++;s.visit={id:`E18V:${z.id}:${m.t}`,number:s.visitN,startS:m.t,approachSide:appr,inside1m:m.c>=z.lo&&m.c<=z.hi,closedInside5m:false};s.outsideCount=0;
     s.visit.read=createVisitRead({zone:{id:z.id,lo:z.lo,hi:z.hi,mid:z.mid},visitId:s.visit.id,approachSide:appr,buf:s.buf,startS:m.t,P:IZ});
     for(const l of Object.values(s.levels)){l.e4.touched=false;l.e4.pendingDefense=null;if(l.e4.status!=='BROKEN'){l.e4.status='UNTESTED';l.e4.weakBreak=false}}}
   }else{
    const outside=m.c>bandHi||m.c<bandLo;s.outsideCount=outside?s.outsideCount+1:0;
    inZoneMinute(s,m);
    if(m.c>=z.lo&&m.c<=z.hi)s.visit.inside1m=true;
    // the visit ends after this minute's 5m / 10m bars are processed (a bar closing now still belongs to the visit)
    if(s.outsideCount>=P.exitConfirmBars1m)s.endPending={exitSide:m.c>bandHi?'ABOVE':'BELOW',m,closeS};
   }
   if(side)s.lastOutside=side;
   if(s.visit&&s.visit.startS===m.t)inZoneMinute(s,m);
   // beyond episodes: BOTTOM (below lo), TOP (above hi), MIDLINE (both directions; side recorded)
   episode(s,s.levels.BOTTOM,m,m.c<z.lo,'DOWN',P.absorbMinMin,P.absorbQuietMin);
   episode(s,s.levels.TOP,m,m.c>z.hi,'UP',P.absorbMinMin,P.absorbQuietMin);
   const midL=s.levels.MIDLINE;const midDir=midL.ep?midL.ep.dir:(m.c<z.mid?'DOWN':m.c>z.mid?'UP':null);
   episode(s,midL,m,midDir==='DOWN'?m.c<z.mid:midDir==='UP'?m.c>z.mid:false,midDir,P.midAbsorbMinMin,P.midAbsorbQuietMin);
   // cancel FORMING on a new extreme beyond the sweep extreme
   const sr=s.siren;
   if(sr&&sr.stage==='FORMING'&&((sr.side==='LONG'&&m.l<sr.sweepExtreme-P.tick)||(sr.side==='SHORT'&&m.h>sr.sweepExtreme+P.tick))){
    sr.stage='CANCELLED';sr.cancelledAtS=closeS;
    emit({type:`SIREN_CANCELLED_${sr.side}`,zoneId:z.id,visitId:s.visit?.id??null,level:sr.level,side:sr.side==='LONG'?'BUYERS':'SELLERS',
     price:sr.levelPrice,barCloseMs:closeS*1000,reason:'NEW_EXTREME_BEYOND_SWEEP'});
    s.sirenHistory.push(sr);s.siren=null}
   if(sr&&sr.stage!=='CANCELLED'&&closeS-sr.formedAtS>P.sirenMaxAgeMin*60&&sr.stage==='FORMING'){sr.stage='EXPIRED';s.sirenHistory.push(sr);s.siren=null}
  }
 }
 function episode(s,l,m,beyond,dir,minMin,quietMin){
  const closeS=m.t+60;
  if(!beyond&&!l.ep)l.insideBefore=dir!=null; // a sweep must start from the inside of the level
  if(beyond){
   if(!l.ep)l.ep={dir,fromInside:l.insideBefore===true,startS:m.t,extreme:dir==='DOWN'?m.l:m.h,lastNewExtremeS:m.t,minutes:0,buy:0,sell:0,quietBuy:0,quietSell:0,
    absorbed:false,absorbedAtS:null,fullBody5m:0,accepted:false,acceptedAtS:null,brokenAtS:null};
   const e=l.ep;e.minutes++;e.buy+=m.buyAtAsk;e.sell+=m.sellAtBid;
   const newX=dir==='DOWN'?m.l<e.extreme:m.h>e.extreme;
   if(newX){e.extreme=dir==='DOWN'?m.l:m.h;e.lastNewExtremeS=m.t;e.quietMins=[];if(e.absorbed){e.absorbed=false;e.absorbedAtS=null}}
   (e.quietMins||(e.quietMins=[])).push(m);if(e.quietMins.length>quietMin)e.quietMins.shift();
   if(!e.absorbed&&e.minutes>=minMin&&closeS-(e.lastNewExtremeS+60)>=quietMin*60&&e.quietMins.length>=quietMin){
    const qb=e.quietMins.reduce((a,x)=>a+x.buyAtAsk,0),qs=e.quietMins.reduce((a,x)=>a+x.sellAtBid,0);
    const aggShare=(dir==='DOWN'?qs:qb)/Math.max(1,qb+qs);
    if(aggShare>=P.absorbSellShare){e.absorbed=true;e.absorbedAtS=closeS;e.absorbedAggShare=r2(aggShare);e.brokenBeforeAbsorption=e.brokenAtS;e.brokenAtS=null}}
  }else if(l.ep){
   l.insideBefore=true;
   // back on the inside: the episode ends; remember it for the reclaim check on the next completed 5m bar
   l.lastEp={...l.ep,endedS:closeS,quietMins:undefined};l.ep=null;
  }
 }

 // ---------- per completed 5m bar: e4 statuses, edge acceptance, siren FORMING ----------
 function on5m(b){
  recordSlot(b);recordTurns(b,'5m');
  {const r=pace5.rate({t:b.startS,v:b.v});pace5.add({t:b.startS,v:b.v});for(const s of state.values())s.visit?.read?.onBar(b,'5m',r)}
  const md=med5Incl(b),atr=atr5(b),sr=slotRatio(b);
  const prev=a5.bars().filter(x=>x.closeS<b.closeS).at(-1);
  const sideBar=e4BarSide(b,prev?.c,P);
  const volX=md?b.v/md:null;
  const volOk=volX!=null&&volX>=P.e4VolMin&&(sr.ratio==null||sr.ratio>=P.e4SlotMin);
  for(const s of state.values()){
   const {z}=s;
   for(const k of LEVELS){
    const l=s.levels[k];const L=l.price;
    const defender=k==='BOTTOM'?'BUYERS':k==='TOP'?'SELLERS':(b.o>=L?'BUYERS':'SELLERS');
    const tol=atr!=null?P.e4TouchAtr*atr:P.tick*2;
    const touched=b.l<=L+tol&&b.h>=L-tol;
    // edge acceptance (owner 5m full-body rule)
    const e=l.ep;
    if(e&&k!=='MIDLINE'){
     const fb=e.dir==='DOWN'?fullBodyBelow(b,L):fullBodyAbove(b,L);
     if(fb){e.fullBody5m++;
      if(e.fullBody5m>=2||(e.dir==='DOWN'?e.extreme<=L-P.acceptPts:e.extreme>=L+P.acceptPts)&&e.fullBody5m>=1&&e.fb1S&&b.closeS>e.fb1S){e.accepted=true;e.acceptedAtS=e.acceptedAtS??b.closeS}
      e.fb1S=e.fb1S??b.closeS}
     if(e.accepted&&!e.absorbed&&!e.brokenAtS)e.brokenAtS=b.closeS;
    }
    if(!s.visit)continue;
    // midline absorption test (attacker >= 50% of aggressive volume, no progress for the attacker)
    if(k==='MIDLINE'&&touched&&b.v>0){
     const att=defender==='SELLERS'?b.buy:b.sell;const share=att/Math.max(1,b.buy+b.sell);
     const noProgress=defender==='SELLERS'?b.c<=b.o:b.c>=b.o;
     if(share>=P.absorbAggShare&&noProgress){(l.absorb||(l.absorb=[])).push({tMs:b.closeS*1000,defender,share:r2(share),movePts:r2(b.c-b.o)});if(l.absorb.length>12)l.absorb.shift()}}
    if(k==='MIDLINE'&&l.absorb?.length){ // wall taken out: completed 5m close beyond the midline band against the defender
     const d=l.absorb.at(-1).defender;if((d==='SELLERS'&&b.c>L+s.midBand)||(d==='BUYERS'&&b.c<L-s.midBand))l.absorb=[]}
    if(touched){
     l.e4.flow.push({barCloseMs:b.closeS*1000,buyAggressorVol:Math.round(b.buy),sellAggressorVol:Math.round(b.sell),totalVol:Math.round(b.v),priceMovePts:r2(b.c-b.o)});
     if(l.e4.flow.length>P.keepFlow)l.e4.flow.shift();
     if(!l.e4.touched){l.e4.touched=true;emit({type:'TOUCH',zoneId:z.id,visitId:s.visit.id,level:k,side:defender,price:L,barCloseMs:b.closeS*1000})}
     if(k==='MIDLINE')emit({type:'MIDLINE_TEST',zoneId:z.id,visitId:s.visit.id,level:k,side:defender,price:L,barCloseMs:b.closeS*1000});
    }
    // e4 DEFENDED: defense bar (touched, vol >= 1.5x, defender wick >= 50%, close back inside) + next adjacent bar
    // on the defender side with volume OK (two completed 5m bars; one candle never confirms)
    const inside=k==='MIDLINE'?(defender==='BUYERS'?b.c>=L:b.c<=L):b.c>=z.lo&&b.c<=z.hi;
    const wickOk=defender==='BUYERS'?lowerWick(b)>=P.e4DefenseWick:upperWick(b)>=P.e4DefenseWick;
    const pd=l.e4.pendingDefense;
    if(pd&&pd.closeS===prev?.closeS&&sideBar===pd.side&&volOk&&inside){
     setE4(s,l,'DEFENDED',b,pd.side)}
    l.e4.pendingDefense=touched&&volX!=null&&volX>=P.e4DefenseVol&&wickOk&&inside?{closeS:b.closeS,side:defender}:null;
    // e4 FAILING (midline): completed 5m close through the midline against the defender
    if(k==='MIDLINE'&&touched&&l.e4.status!=='FAILING'){
     const def=l.e4.defender||defender;
     if((def==='BUYERS'&&b.c<L-P.tick)||(def==='SELLERS'&&b.c>L+P.tick))setE4(s,l,'FAILING',b,def)}
    // e4 BROKEN (edges): completed 5m close outside the zone heading out
    if(k!=='MIDLINE'&&l.e4.status==='BROKEN'&&b.c>=z.lo&&b.c<=z.hi)l.e4.status='RECLAIMED'; // re-arm after a close back inside
    if(k==='BOTTOM'&&b.c<z.lo&&l.e4.status!=='BROKEN'&&(s.visit.closedInside5m||s.visit.approachSide==='ABOVE')){l.e4.weakBreak=!(volX>=P.e4VolMin);setE4(s,l,'BROKEN',b,'SELLERS')}
    if(k==='TOP'&&b.c>z.hi&&l.e4.status!=='BROKEN'&&(s.visit.closedInside5m||s.visit.approachSide==='BELOW')){l.e4.weakBreak=!(volX>=P.e4VolMin);setE4(s,l,'BROKEN',b,'BUYERS')}
    if(k==='MIDLINE'&&!l.e4.defender&&touched)l.e4.defender=defender;
   }
   if(s.visit&&b.c>=z.lo&&b.c<=z.hi)s.visit.closedInside5m=true;
   midlineRejection(s,b,volX,sideBar);
   // siren FORMING: reclaim of a swept edge / midline on a completed 5m bar with vol >= 1.5x
   if(!s.siren||s.siren.stage!=='FORMING'&&s.siren.stage!=='GO'){
    for(const k of ['BOTTOM','TOP','MIDLINE']){
     const l=s.levels[k];const ep=l.lastEp;if(!ep||!ep.fromInside||ep.minutes>P.sweepMaxMin||ep.endedS>b.closeS||ep.endedS<b.startS+60)continue; // episode ended inside this bar
     const side=ep.dir==='DOWN'?'LONG':'SHORT';
     const back=side==='LONG'?b.c>=l.price+(k==='MIDLINE'?P.e3DefenderPts:0):b.c<=l.price-(k==='MIDLINE'?P.e3DefenderPts:0);
     const quick=ep.minutes<=P.quickSweepMaxMin&&((side==='LONG'?ep.sell:ep.buy)/Math.max(1,ep.buy+ep.sell))>=0.5;
     const absorbed=ep.absorbed||quick;
     if(back&&absorbed&&volX!=null&&volX>=P.sirenReclaimVol){
      s.siren={stage:'FORMING',side,level:k,levelPrice:l.price,sweepExtreme:ep.extreme,sweepStartS:ep.startS,formedAtS:b.closeS,
       absorption:{volX:null,deltaVsPrice:'DIVERGENT',minutes:ep.minutes,aggressorShare:ep.absorbedAggShare??r2((side==='LONG'?ep.sell:ep.buy)/Math.max(1,ep.buy+ep.sell)),
        quickSweep:!ep.absorbed&&quick,absorbedAtMs:ep.absorbedAtS?ep.absorbedAtS*1000:null},
       reclaimBar:{startMs:b.startS*1000,closeMs:b.closeS*1000,close:b.c,volX:r2(volX)},defenseBar:null,goAtS:null};
      const absMin=a1.filter(x=>x.t>=ep.startS&&x.t+60<=ep.endedS);const mdv=median(a1.filter(x=>x.t<ep.startS).slice(-60).map(x=>x.v));
      if(absMin.length&&mdv)s.siren.absorption.volX=r2(median(absMin.map(x=>x.v))/mdv);
      emit({type:`SIREN_FORMING_${side}`,zoneId:z.id,visitId:s.visit?.id??null,level:k,side:side==='LONG'?'BUYERS':'SELLERS',
       price:l.price,barCloseMs:b.closeS*1000,siren:sirenOut(s.siren)});
      break}
    }
   }
  }
 }
 // ---------- SHADOW: midline rejection siren (5m) ----------
 function midlineRejection(s,b,volX,sideBar){
  const {z}=s;const M=z.mid;const sr=s.siren;
  if(sr&&sr.path==='MIDLINE_REJECTION'&&sr.stage==='FORMING'&&b.closeS>sr.formedAtS){
   const short=sr.side==='SHORT';sr.barsSince=(sr.barsSince||0)+1;
   const second=short?b.c<=M-P.e3DefenderPts&&b.c<=sr.formClose:b.c>=M+P.e3DefenderPts&&b.c>=sr.formClose;
   const back=short?b.c>M:b.c<M;
   if(second){sr.stage='GO';sr.goAtS=b.closeS;sr.secondBar={closeMs:b.closeS*1000,close:b.c};
    emit({type:`SIREN_GO_${sr.side}`,zoneId:z.id,visitId:s.visit?.id??null,level:'MIDLINE',side:short?'SELLERS':'BUYERS',price:M,barCloseMs:b.closeS*1000,path:sr.path,shadow:true,siren:sirenOut(sr)})}
   else if(back||sr.barsSince>=P.midRejectGoBars){sr.stage='CANCELLED';sr.cancelledAtS=b.closeS;
    emit({type:`SIREN_CANCELLED_${sr.side}`,zoneId:z.id,visitId:s.visit?.id??null,level:'MIDLINE',side:short?'SELLERS':'BUYERS',price:M,barCloseMs:b.closeS*1000,
     path:sr.path,shadow:true,reason:back?'MIDLINE_RECLAIMED':'NO_SECOND_CANDLE'});s.sirenHistory.push(sr);s.siren=null}
   return}
  if(!s.visit||(s.siren&&(s.siren.stage==='FORMING'||s.siren.stage==='GO'))||volX==null||volX<P.midRejectVol)return;
  const short=b.o<M&&b.h>=M-P.midRejectTouchPts&&b.c<=M-P.midRejectPts&&b.c<b.o;
  const long=b.o>M&&b.l<=M+P.midRejectTouchPts&&b.c>=M+P.midRejectPts&&b.c>b.o;
  if(!short&&!long)return;
  const ml=s.levels.MIDLINE;if(ml.ep&&ml.ep.dir===(short?'UP':'DOWN')&&ml.ep.minutes>P.quickSweepMaxMin)return; // accepted beyond the midline = not a rejection
  const side=short?'SHORT':'LONG';const att=short?b.buy:b.sell;const share=att/Math.max(1,b.buy+b.sell);
  const absorbed=share>=P.midRejectAggShare;const defenderBar=sideBar===(short?'SELLERS':'BUYERS')&&volX>=P.midRejectSideVol;
  if(!absorbed&&!defenderBar)return;
  s.siren={stage:'FORMING',side,level:'MIDLINE',path:'MIDLINE_REJECTION',shadow:true,levelPrice:M,
   sweepExtreme:short?Math.max(b.h,M):Math.min(b.l,M),sweepStartS:b.startS,formedAtS:b.closeS,formClose:b.c,barsSince:0,
   absorption:{kind:absorbed?'ABSORPTION':'DEFENDER_BAR',attackerShare:r2(share),volX:r2(volX),deltaVsPrice:deltaVsPrice(b),minutes:null,quickSweep:false,absorbedAtMs:b.closeS*1000},
   reclaimBar:{startMs:b.startS*1000,closeMs:b.closeS*1000,close:b.c,volX:r2(volX)},
   defenseBar:{closeMs:b.closeS*1000,close:b.c,low:b.l,high:b.h},goAtS:null};
  emit({type:`SIREN_FORMING_${side}`,zoneId:z.id,visitId:s.visit.id,level:'MIDLINE',side:short?'SELLERS':'BUYERS',price:M,barCloseMs:b.closeS*1000,
   path:'MIDLINE_REJECTION',shadow:true,siren:sirenOut(s.siren)});
 }
 function setE4(s,l,status,b,side){
  l.e4.status=status;l.e4.barCloseS=b.closeS;l.e4.statusSide=side;
  emit({type:status,zoneId:s.z.id,visitId:s.visit?.id??null,level:l.key,side,price:l.price,barCloseMs:b.closeS*1000,...(status==='BROKEN'?{weakBreak:l.e4.weakBreak}:{})});
 }

 // ---------- per completed 10m bar: e3 tests / bias / flip; siren GO ----------
 function on10m(b){
  const md=med10Prior(b);recordTurns(b,'10m');
  for(const s of state.values()){s.visit?.read?.onBar(b,'10m',null);
   const {z}=s;if(b.c>z.hi+s.buf){s.lastOutside10='ABOVE';s.lastOutside10S=b.closeS}else if(b.c<z.lo-s.buf){s.lastOutside10='BELOW';s.lastOutside10S=b.closeS}}
  for(const s of state.values()){
   const {z}=s;
   for(const k of LEVELS){
    const l=s.levels[k];const L=l.price;const T=P.e3HoldTolPts;
    if(!(b.l<=L+T&&b.h>=L-T))continue;
    const side=k==='BOTTOM'?'BUYERS':k==='TOP'?'SELLERS':(b.o>=L?'BUYERS':'SELLERS');
    const held=side==='BUYERS'?b.c>=L-T:b.c<=L+T;
    const test={tMs:b.closeS*1000,tf:'10m',side,held,extreme:side==='BUYERS'?b.l:b.h,volX:md?r2(b.v/md):null,
     buyerPct:b.v?Math.round(b.buy/b.v*100):null,deltaVsPrice:deltaVsPrice(b)};
    l.e3.tests.push(test);if(l.e3.tests.length>40)l.e3.tests.shift();
    if(held)l.e3.held[side]++;
   }
   // midline flip/break: completed 10m close beyond midline ± band against the owner side, held by the next close
   const ml=s.levels.MIDLINE;const owner=e3Defender(ml);
   const beyondDown=b.c<z.mid-s.midBand,beyondUp=b.c>z.mid+s.midBand;
   const against=owner==='BUYERS'?beyondDown:owner==='SELLERS'?beyondUp:false;
   if(against){if(ml.e3.failCloseAtS&&ml.e3.failSide===owner)ml.e3.brokenAtS=ml.e3.brokenAtS??b.closeS;else{ml.e3.failCloseAtS=b.closeS;ml.e3.failSide=owner}}
   else if(ml.e3.failCloseAtS&&!ml.e3.brokenAtS){ml.e3.failCloseAtS=null;ml.e3.failSide=null}
   // siren GO: midline defended (Engine 3 hold for the siren's side) + 2nd candle on that side
   const sr=s.siren;
   if(sr&&sr.stage==='FORMING'&&sr.path!=='MIDLINE_REJECTION'&&b.closeS>sr.formedAtS){
    const want=sr.side==='LONG'?'BUYERS':'SELLERS';const T=P.e3HoldTolPts;
    const tests=b.l<=z.mid+T&&b.h>=z.mid-T;
    const heldNow=want==='BUYERS'?b.c>=z.mid-T:b.c<=z.mid+T;
    if(!sr.defenseBar&&tests&&heldNow&&(want==='BUYERS'?b.o>=z.mid-T:b.o<=z.mid+T))sr.defenseBar={closeMs:b.closeS*1000,close:b.c,low:b.l,high:b.h};
    else if(sr.defenseBar&&b.closeS*1000>sr.defenseBar.closeMs){
     const second=want==='BUYERS'?b.c>=z.mid+P.e3DefenderPts:b.c<=z.mid-P.e3DefenderPts;
     if(second){sr.stage='GO';sr.goAtS=b.closeS;sr.secondBar={closeMs:b.closeS*1000,close:b.c};
      emit({type:`SIREN_GO_${sr.side}`,zoneId:z.id,visitId:s.visit?.id??null,level:'MIDLINE',side:want,price:z.mid,barCloseMs:b.closeS*1000,siren:sirenOut(sr)})}
     else if(!(tests&&heldNow))sr.defenseBar=null; // defense not confirmed; wait for a new test
    }
   }
   if(sr&&sr.stage==='GO'&&b.closeS-sr.goAtS>=3600){s.sirenHistory.push(sr);s.siren=null}
  }
 }
 function e3Defender(l){const h=l.e3.held;return h.BUYERS>=P.e3BiasTests&&h.BUYERS>h.SELLERS?'BUYERS':h.SELLERS>=P.e3BiasTests&&h.SELLERS>h.BUYERS?'SELLERS'
  :h.BUYERS>h.SELLERS?'BUYERS':h.SELLERS>h.BUYERS?'SELLERS':'NONE'}
 function e3State(s,k){
  const l=s.levels[k];
  if(k==='MIDLINE'){if(l.e3.brokenAtS)return 'BROKEN';if(l.e3.failCloseAtS)return 'DEFENSE_FAILING';
   return l.e3.held.BUYERS+l.e3.held.SELLERS>0?'DEFENDED':'NONE'}
  const e=l.ep;
  if(e){if(e.absorbed)return k==='BOTTOM'?'ACCUMULATION':'DISTRIBUTION';if(e.brokenAtS)return 'BROKEN';return 'DEFENSE_FAILING'}
  const le=l.lastEp;
  if(le&&le.endedS&&(le.absorbed||!le.brokenAtS))return le.absorbed?(k==='BOTTOM'?'ACCUMULATION_RECLAIMED':'DISTRIBUTION_RECLAIMED'):'SWEPT';
  if(le&&le.brokenAtS&&le.endedS)return 'RECLAIMED_AFTER_BREAK';
  return l.e3.held.BUYERS+l.e3.held.SELLERS>0?'DEFENDED':'NONE';
 }
 function absorbInfo(l){const now=lastT!=null?(lastT+60)*1000:0;const xs=(l.absorb||[]).filter(x=>now-x.tMs<=P.absorbLineWindowS*1000);if(!xs.length)return null;
  const d=xs.at(-1).defender;const same=xs.filter(x=>x.defender===d);return {defender:d,count:same.length,lastMs:same.at(-1).tMs,tests:same.slice(-4)}}
 function sirenOut(sr){if(!sr)return null;return {kind:sr.stage==='GO'?`SIREN_GO_${sr.side}`:sr.stage==='FORMING'?`SIREN_FORMING_${sr.side}`:`SIREN_${sr.stage}_${sr.side}`,
  stage:sr.stage,side:sr.side,level:sr.level,levelPrice:sr.levelPrice,sweepExtreme:sr.sweepExtreme,sweepStartMs:sr.sweepStartS*1000,
  absorption:sr.absorption,reclaimBar:sr.reclaimBar,defenseBar:sr.defenseBar,secondBar:sr.secondBar??null,
  formedAtMs:sr.formedAtS*1000,goAtMs:sr.goAtS?sr.goAtS*1000:null,path:sr.path??'SWEEP_RECLAIM',shadow:!!sr.shadow,e22:null}}

 // Same-time-of-day volume ratio for a window [startS,endS) (seconds, minute starts): per-minute volume vs the median
 // per-minute volume of the same 5m slot(s) in prior sessions (>= e4SlotMinSessions). null when not enough history.
 function todRatio({startS,endS,volume}){
  if(!Number.isFinite(startS)||!Number.isFinite(endS)||!Number.isFinite(volume)||endS<=startS)return null;
  const per=[];for(let t=startS-startS%300;t<endS;t+=300){const h=(slotHist.get(slotOf({startS:t}))||[]).filter(x=>x.session!==sessionKey).slice(-P.e4SlotSessions);
   if(h.length>=P.e4SlotMinSessions){const m=median(h.map(x=>x.v));if(m)per.push(m/5)}}
  if(!per.length)return null;const base=per.reduce((a,b)=>a+b,0)/per.length;const mins=(endS-startS)/60;
  return base>0?r2((volume/mins)/base):null}
 // Current approach side per zone (Engine 3 zoneBuffer rule): the visit's side, else the last completed 10m close outside
 // zone + buffer within approachMaxBars10, else UNKNOWN.
 function approachOf(s){if(s.visit)return s.visit.approachSide;if(lastT==null)return 'UNKNOWN';
  const ok=s.lastOutside10&&(lastT+60)-s.lastOutside10S<=P.approachMaxBars10*600;return ok?s.lastOutside10:'UNKNOWN'}
 return {
  todRatio,
  onMinute(m){
   for(const k of ['t','o','h','l','c','v','buyAtAsk','sellAtBid'])if(!Number.isFinite(m[k]))return;
   if(lastT!==null&&m.t<=lastT)return;lastT=m.t;
   a1.push(m);if(a1.length>900)a1.shift();
   rate1=pace1.rate({t:m.t,v:m.v});pace1.add({t:m.t,v:m.v});
   on1m(m);
   for(const b of a5.add(m))on5m(b);
   for(const b of a10.add(m))on10m(b);
   finishVisits();
  },
  newSession(sid){sessionKey=sid;for(const s of state.values())for(const l of Object.values(s.levels)){l.e3.tests=[];l.e3.held={BUYERS:0,SELLERS:0};l.e3.failCloseAtS=null;l.e3.brokenAtS=null}},
  edgeStates(){const out={};for(const s of state.values())out[s.z.id]={low:e3State(s,'BOTTOM'),mid:e3State(s,'MIDLINE'),high:e3State(s,'TOP')};return out},
  // lines/profile: from the live snapshot (point-in-time, same minute) for "liquidity at the line" + next liquidity
  snapshot({t,price,lines=[],profile=null,inZone:izOpts={}}={}){
   const asOfMs=lastT!=null?(lastT+60)*1000:null;
   const zones=[];
   for(const s of state.values()){
    const {z}=s;const far=Number.isFinite(price)&&Math.min(Math.abs(price-z.lo),Math.abs(price-z.hi))>P.fullDetailWithinPts;
    const lvOut=k=>{const l=s.levels[k];const L=l.price;
     const proven=lines.find(x=>Math.abs(x.price-L)<=1&&(x.sources||[]).includes('PROVEN'));
     const nearPOC=profile&&Number.isFinite(profile.poc)?Math.abs(profile.poc-L)<=2:null;
     const air=(profile?.airPockets||[]).some(a=>L>=a.lo&&L<=a.hi);
     const def=k==='MIDLINE'?e3Defender(l):k==='BOTTOM'?'BUYERS':'SELLERS';
     const ep=l.ep;
     return {level:k,price:L,
      e3:{state:e3State(s,k),defender:def,defendedCount:l.e3.held.BUYERS+l.e3.held.SELLERS,held:{...l.e3.held},
       tests:far?[]:l.e3.tests.slice(-P.keepTests),
       ...(k==='MIDLINE'?{band:{lo:r2(z.mid-s.midBand),hi:r2(z.mid+s.midBand)},failCloseAtMs:l.e3.failCloseAtS?l.e3.failCloseAtS*1000:null,brokenAtMs:l.e3.brokenAtS?l.e3.brokenAtS*1000:null}:{})},
      e4:{status:l.e4.status,defendingSide:l.e4.status==='UNTESTED'?(k==='MIDLINE'?(l.e4.defender||'NONE'):def):(l.e4.statusSide||def),
       barCloseMs:l.e4.barCloseS?l.e4.barCloseS*1000:null,weakBreak:l.e4.status==='BROKEN'?!!l.e4.weakBreak:false},
      flow:far?[]:l.e4.flow.slice(),
      beyond:ep?{dir:ep.dir,sinceMs:ep.startS*1000,minutes:ep.minutes,extreme:ep.extreme,absorbed:ep.absorbed,accepted:ep.accepted,
       brokenAtMs:ep.brokenAtS?ep.brokenAtS*1000:null,aggressorShare:r2((ep.dir==='DOWN'?ep.sell:ep.buy)/Math.max(1,ep.buy+ep.sell))}:null,
      liquidity:{provenLevel:proven?{price:proven.price,id:proven.id??null}:null,nearPOC,airPocket:air},
      ...(k==='MIDLINE'?{absorption:absorbInfo(l)}:{}),
      restingSize:null}};
    const above=lines.filter(x=>x.price>z.hi).sort((a,b)=>a.price-b.price)[0];
    const below=lines.filter(x=>x.price<z.lo).sort((a,b)=>b.price-a.price)[0];
    zones.push({zoneId:z.id,zone:{id:z.id,low:z.lo,high:z.hi,midline:z.mid},bufferPts:r2(s.buf),turns:s.turns.slice(-30),
     visit:s.visit?{id:s.visit.id,number:s.visit.number,startedAtMs:s.visit.startS*1000,approachSide:s.visit.approachSide}:null,
     approachSide:approachOf(s),
     levels:Object.fromEntries(LEVELS.map(k=>[k,lvOut(k)])),
     nextLiquidityBeyond:{above:above?{price:above.price,label:above.label??null}:null,below:below?{price:below.price,label:below.label??null}:null},
     siren:sirenOut(s.siren),lastSiren:sirenOut(s.sirenHistory.at(-1)),
     distancePts:Number.isFinite(price)?r2(price<z.lo?z.lo-price:price>z.hi?price-z.hi:0):null});
   }
   const absorptionLines=[];
   for(const s of state.values()){const a=absorbInfo(s.levels.MIDLINE);if(a&&a.count>=P.absorbLineMinTests)
    absorptionLines.push({zoneId:s.z.id,price:s.z.mid,side:a.defender==='SELLERS'?'SELL':'BUY',defender:a.defender,tests:a.count,lastMs:a.lastMs,shadow:true})}
   const mids=[...state.values()].map(s=>({zoneId:s.z.id,midline:s.z.mid,testedThisSession:s.levels.MIDLINE.e3.tests.length>0||s.levels.MIDLINE.e4.touched,
    distancePts:Number.isFinite(price)?r2(s.z.mid-price):null}));
   const midlineFirst=Number.isFinite(price)?{above:mids.filter(x=>x.midline>price).sort((a,b)=>a.midline-b.midline)[0]??null,
    below:mids.filter(x=>x.midline<price).sort((a,b)=>b.midline-a.midline)[0]??null,
    rule:'Engine 22: an untested owner-zone midline between price and a fib target is the first decision point; the fib target is live only after price gets through the midline and holds'}:null;
   const vs=pickVisit(price);let inZone=null;
   if(vs){const def=vs.visit.approachSide==='ABOVE'?'BUYERS':vs.visit.approachSide==='BELOW'?'SELLERS':'NONE';
    inZone=vs.visit.read.out({nowMs:asOfMs,price:Number.isFinite(price)?price:null,
     barSoFar:{m5:barSoFar(300,def,vs.z.mid),m10:barSoFar(600,def,vs.z.mid),note:'display only, never a final bar'},sinceMs:izOpts.sinceMs??null,limit:izOpts.limit??IZ.maxMinutes});
    inZone.asOfMs=asOfMs;inZone.midlineBand={lo:r2(vs.z.mid-vs.midBand),hi:r2(vs.z.mid+vs.midBand),rule:'midline +/- 15% of full zone width'}}
   const last=events.at(-1);
   return {schema:ZONE_FEED_SCHEMA,t:t??(lastT!=null?lastT+60:null),asOfMs,price:Number.isFinite(price)?price:null,
    zones,events:events.slice(),seq:last?last.seq:null,absorptionLines,midlineFirst,inZone,
    rules:{e3:'completed 10m: hold close within ±0.5 / defender side ≥0.25; 3+ held = bias; flip = 10m close beyond mid ± 15% width, held by next 10m close',
     e4:'completed 5m: touch 0.1×ATR; side 2-of-3 (CLV ±0.2, opp wick ≥40%, progress); vol ≥1.0× 20-bar median & ≥0.75× slot; DEFENDED = defense bar (vol ≥1.5×, wick ≥50%, close inside) + next bar same side; FAILING = 5m close through midline; BROKEN = 5m close outside zone (WEAK_BREAK vol <1.0×)',
     edge:'absorbed beyond an edge = ACCUMULATION/DISTRIBUTION; BROKEN only on accepted completed 5m full-body close through, not absorbed',
     siren:'FORMING = sweep + absorption + completed 5m reclaim on vol ≥1.5×; GO = midline defended (10m hold) + 2nd 10m candle; A++ = GO + Engine 22 Submicro wave end at zone (published)',
     midlineRejection:'SHADOW: FORMING = 5m bar from inside reaches within 1 pt of the midline, closes ≥3 pts back against the attacker on vol ≥1.0× with absorption (attacker ≥50%) or a defender bar (Engine 4 2-of-3) on ≥1.0×; GO = next 5m close beyond the midline at/beyond the FORMING close',
     zoneExit:'SHADOW: visit ends after a close inside the zone; REJECTED = left the way it came, THROUGH = out the far side',
     absorptionLine:'SHADOW: 2+ midline 5m tests in 48 h where the attacker was ≥50% of aggressive volume and price did not progress = seller/buyer wall at the midline'},
    guarantees:{confirmationOnly:true,noOrders:true,engine6KeepsPermission:true},
    restingSize:'null until PR #400 / Plan B passes Engine 18D'};
  },
 };
}
