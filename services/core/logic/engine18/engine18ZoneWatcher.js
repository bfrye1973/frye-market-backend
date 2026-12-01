// Engine 18 ZONE WATCHER v1 (issue #483; charter docs/engines/ZONE_AI_TEAM.md). Pure: no sockets, timers or persistence.
//
// For every owner NEGOTIATED (NEG) zone and its parent zone (read-only from es-smz-manual-zones.txt; never moved,
// created or edited) it watches the two EDGES and the MIDLINE and builds a plain-English zone card:
//  - liquidity in the zone NOW (trades + best bid/ask): session volume-profile volume inside the zone (POC/HVN/LVN
//    inside), volume x normal while price is in the zone, aggressive buy vs sell, absorption / no-defense reads;
//  - per edge and midline: today's sweeps / pokes / breaks and a vote DEFENDED / UNDEFENDED / BROKEN
//    (owner rule Nov 30: BROKEN = completed 5-min full-body close beyond; 1-min full-body close = DEFENSE_FAILING);
//  - size class SMALL / NORMAL / BIG / HUGE with the evidence that drove it. Trade flow + profile can reach BIG at
//    most; HUGE needs the order book (resting size >= 3x median depth at the same distance, persisting >= 3 min),
//    which stays OFF until Engine 18D passes the Plan B book (PR #415). The book quality label is always shown.
//
// Price basis: owner zones are drawn on MESZ26 (same price scale as the ESZ6 outright; not back-adjusted).
// No lookahead: every reading carries `asOf` (bar close, unix s); only completed minutes at or before it are used.
// Confirmation only: never buy/sell wording, no orders. Evidence counts are descriptive, not probabilities.
import {createWatchedLevels,restingOrdersAt} from './engine18WatchedLevels.js';
import {BREAK_RULE_TEXT} from './engine18BreakRule.js';

export const ZONE_SCHEMA='engine18.zoneWatcher.v1';
export const BOOK_QUALITY_LABEL='not verified';
export const ZONE_DEFAULTS=Object.freeze({
 tick:0.25,
 nearPts:2,               // a flow read / minute within this distance of the zone counts as "near"
 baselineMin:60,          // volume baseline = median 1-min volume of the prior N session minutes (no lookahead)
 baselineMinCount:15,
 maxVisits:6,maxReads:6,
 // size-class thresholds (starting values; descriptive, not fitted)
 profileHeavyX:1.5,profileExtremeX:3,  // zone volume per profile bin vs the session median bin
 testHeavyX:1.5,testExtremeX:3,        // median in-zone minute volume vs the session baseline
 thinShare:0.5,                         // >= this share of the zone inside a thin (LVN / air-pocket) run
 normalMin:1,bigMin:3,                  // score -> class: <1 SMALL, 1-2 NORMAL, >=3 BIG; HUGE only from the book
 // order-book design (inactive until Plan B is live)
 minMidlineGapPts:40,     // owner rule (Dec 1): NEG midlines at least 40 pts apart; closer pairs get a spacingWarning
 bookEdgeBandPts:1,hugeMultiple:3,hugePersistMin:3,pullDropPct:50,refillKeepPct:70,refillTradedPct:50,
});
const r2=x=>x==null||!Number.isFinite(x)?null:Math.round(x*100)/100;
const median=a=>{const v=a.filter(Number.isFinite).sort((x,y)=>x-y);if(!v.length)return null;const k=v.length>>1;return v.length%2?v[k]:(v[k-1]+v[k])/2};
const mst=t=>Number.isFinite(t)?new Date((t-7*3600)*1000).toISOString().slice(11,16):null;
const DEFENSE_READS=new Set(['ABSORPTION_BUYERS','ABSORPTION_CLUSTER','QUIET_ACCUMULATION','FLOOR_DEFENDED',
 'CEILING_DEFENDED','QUIET_DISTRIBUTION']);
const NO_DEFENSE_READS=new Set(['NO_DEFENSE','NO_DEFENSE_CLUSTER']);

// ---------- owner zones: NEG + parent pairing (read-only) ----------
// Line format: "<parent lo>-<parent hi> | NEG <lo>-<hi> # comment" (parent part may be blank).
// A NEG with a parent on the same line uses it (SAME_LINE); otherwise the smallest parent zone that fully contains
// it (CONTAINS); otherwise none. Exact duplicate NEG zones (e.g. owner note: lines 2 and 7) are one zone.
export function parseOwnerZonePairs(text,{tick=0.25}={}){
 const r=x=>Math.round(Number(x)/tick)*tick;const rx=/^(NEG\s+)?(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/i;
 const rows=[];const parents=new Map();
 String(text||'').split(/\r?\n/).forEach((raw,i)=>{
  const line=raw.replace(/#.*$/,'').trim();if(!line)return;let parent=null;const negs=[];
  for(const part of line.split('|')){const s=part.trim();if(!s)continue;const m=s.match(rx);if(!m)continue;
   const a=r(m[2]),b=r(m[3]);const z={lo:Math.min(a,b),hi:Math.max(a,b)};
   if(m[1])negs.push(z);else{parent=z;const k=`${z.lo}-${z.hi}`;if(!parents.has(k))parents.set(k,{...z,lines:[]});parents.get(k).lines.push(i+1)}}
  for(const z of negs)rows.push({...z,line:i+1,sameLineParent:parent});
 });
 const parentList=[...parents.values()];const negs=new Map();const duplicates=[];
 for(const row of rows){const k=`${row.lo}-${row.hi}`;
  if(negs.has(k)){const z=negs.get(k);z.lines.push(row.line);if(!z.parent&&row.sameLineParent)z.parent={...row.sameLineParent,source:'SAME_LINE'};continue}
  negs.set(k,{lo:row.lo,hi:row.hi,lines:[row.line],parent:row.sameLineParent?{...row.sameLineParent,source:'SAME_LINE'}:null})}
 for(const z of negs.values()){
  if(z.lines.length>1)duplicates.push({zone:`NEG ${z.lo}-${z.hi}`,lines:[...z.lines]});
  if(!z.parent){const c=parentList.filter(p=>p.lo<=z.lo&&p.hi>=z.hi).sort((a,b)=>(a.hi-a.lo)-(b.hi-b.lo))[0];
   if(c)z.parent={lo:c.lo,hi:c.hi,source:'CONTAINS'}}}
 const mid=(lo,hi)=>Math.round((lo+hi)/2/tick)*tick;
 const zoneId=(k,lo,hi)=>`${k}_${lo.toFixed(2)}_${hi.toFixed(2)}`;
 return {
  neg:[...negs.values()].sort((a,b)=>a.lo-b.lo).map(z=>({id:zoneId('NEG',z.lo,z.hi),kind:'NEG',lo:z.lo,hi:z.hi,mid:mid(z.lo,z.hi),lines:z.lines,
   parent:z.parent?{id:zoneId('PARENT',z.parent.lo,z.parent.hi),lo:z.parent.lo,hi:z.parent.hi,mid:mid(z.parent.lo,z.parent.hi),source:z.parent.source}:null})),
  parents:parentList.sort((a,b)=>a.lo-b.lo).map(p=>({id:zoneId('PARENT',p.lo,p.hi),kind:'PARENT',lo:p.lo,hi:p.hi,mid:mid(p.lo,p.hi),lines:p.lines})),
  duplicates,
 };
}

// ---------- profile inside a zone ----------
// profile = engine18.sessionProfile.v1 snapshot (fixed bins keyed by lower edge; buyAtAsk/sellAtBid per bin).
export function profileInZone(profile,zone,P=ZONE_DEFAULTS){
 if(!profile||!Array.isArray(profile.bins)||!profile.bins.length)return {status:'NO_PROFILE'};
 const step=profile.binPts;const inZ=b=>b.price+step>zone.lo+1e-9&&b.price<zone.hi+1e-9;  // bin overlaps the zone
 const bins=profile.bins.filter(inZ);
 const lo=profile.bins[0].price,hi=profile.bins.at(-1).price+step;
 if(zone.hi<lo||zone.lo>hi)return {status:'NOT_TRADED_THIS_SESSION',sessionRange:{lo,hi}};
 const vol=bins.reduce((a,b)=>a+b.volume,0),buy=bins.reduce((a,b)=>a+b.buyAtAsk,0),sell=bins.reduce((a,b)=>a+b.sellAtBid,0);
 const med=median(profile.bins.map(b=>b.volume).filter(v=>v>0));
 const traded=bins.filter(b=>b.volume>0);
 const perBin=bins.length?vol/bins.length:0;
 const xNormal=med?perBin/med:null;
 const thinBins=bins.filter(b=>med&&b.volume<0.25*med).length;
 const pocketsIn=(profile.airPockets||[]).filter(a=>a.hi>zone.lo&&a.lo<zone.hi).map(a=>({lo:a.lo,hi:a.hi}));
 const covered=zone.lo<lo||zone.hi>hi?'PARTIAL':'FULL';
 const inside=p=>p>=zone.lo-1e-9&&p<=zone.hi+1e-9;
 return {status:traded.length?'OK':'NOT_TRADED_THIS_SESSION',coverage:covered,binPts:step,
  volume:Math.round(vol),buyAtAsk:Math.round(buy),sellAtBid:Math.round(sell),
  buyPct:vol?Math.round(buy/vol*100):null,sellPct:vol?Math.round(sell/vol*100):null,
  shareOfSessionPct:profile.totalVolume?r2(vol/profile.totalVolume*100):null,
  xNormalPerBin:r2(xNormal),sessionMedianBinVolume:med==null?null:Math.round(med),
  pocInside:inside(profile.poc),poc:profile.poc,
  hvnInside:(profile.hvn||[]).filter(inside),
  lvnShare:bins.length?r2(thinBins/bins.length):null,airPocketsInside:pocketsIn,
  valueAreaOverlap:profile.vah>zone.lo&&profile.val<zone.hi,
  approxShare:profile.approxShare??null};
}

// ---------- order-book design (inactive until Plan B is live and 18D-passed) ----------
// Refill vs pull from a band's resting qty at successive book refreshes. samples: [{t, qty, traded}] oldest first,
// where traded = volume traded inside the band since the previous sample. Descriptive only.
export function refillPullRead(samples,P=ZONE_DEFAULTS){
 const s=(samples||[]).filter(x=>Number.isFinite(x?.qty)&&Number.isFinite(x?.t));let refills=0,pulls=0;const events=[];
 for(let i=1;i<s.length;i++){const a=s[i-1],b=s[i];const traded=Number.isFinite(b.traded)?b.traded:0;if(a.qty<=0)continue;
  const drop=a.qty-b.qty;
  if(traded>=a.qty*P.refillTradedPct/100&&b.qty>=a.qty*P.refillKeepPct/100){refills++;events.push({t:b.t,time:mst(b.t),type:'REFILL',qtyBefore:a.qty,qtyAfter:b.qty,traded})}
  else if(drop>=a.qty*P.pullDropPct/100&&traded<drop*0.5){pulls++;events.push({t:b.t,time:mst(b.t),type:'PULL',qtyBefore:a.qty,qtyAfter:b.qty,traded})}}
 const read=!refills&&!pulls?'NONE':refills&&!pulls?'REFILLING':pulls&&!refills?'PULLING':'MIXED';
 return {read,refills,pulls,events:events.slice(-6),asOf:s.at(-1)?.t??null};
}
// One zone's resting orders from the Plan B book. book = {quality:{state,label}, bids:[{price,qty,orders}],
// asks:[...], touch, depthByDistance(distTicks), history:{[bandKey]:[0|1...]}, samples:{[bandKey]:[{t,qty,traded}]}, t}.
// Bands: each edge +/- bookEdgeBandPts, and the zone body. Support bands read bids, resistance bands read asks.
export function zoneRestingOrders(zone,edgeSides,book,P=ZONE_DEFAULTS){
 const base={status:'NOT_CONNECTED_V1',reason:'PLAN_B_BOOK_PENDING_ENGINE18D_PR415',qualityLabel:BOOK_QUALITY_LABEL,
  hugeRule:`HUGE = resting size >= ${P.hugeMultiple}x the median depth at the same distance from the touch, persisting >= ${P.hugePersistMin} min`,
  bands:null,hugeOrderLevel:false};
 if(!book)return base;
 const label=book.quality?.label||BOOK_QUALITY_LABEL;
 if(!book.quality||['INVALID','STALE'].includes(book.quality.state))return {...base,status:'BOOK_'+(book.quality?.state||'MISSING'),qualityLabel:label};
 const w=P.bookEdgeBandPts;
 const defs=[['low',{lo:zone.lo-w,hi:zone.lo+w},edgeSides.low],['mid',{lo:zone.mid-w,hi:zone.mid+w},edgeSides.mid],
  ['high',{lo:zone.hi-w,hi:zone.hi+w},edgeSides.high],['body',{lo:zone.lo,hi:zone.hi},edgeSides.body]];
 const bands={};
 for(const [k,band,side] of defs){const levels=side==='RESISTANCE'?book.asks||[]:book.bids||[];
  const ro=restingOrdersAt({level:k==='body'?zone.mid:k==='low'?zone.lo:k==='high'?zone.hi:zone.mid,band,bookLevels:levels,touch:book.touch,
   depthByDistance:book.depthByDistance,quality:book.quality,history:book.history?.[k]||[],tick:P.tick,hugeMultiple:P.hugeMultiple,hugePersistMin:P.hugePersistMin});
  bands[k]={side,bookSide:side==='RESISTANCE'?'ASK':'BID',...(ro.value||{}),reason:ro.reason,behavior:refillPullRead(book.samples?.[k]||[],P)}}
 const huge=Object.values(bands).some(b=>b.hugeOrderLevel);
 return {...base,status:'LIVE',reason:null,qualityLabel:label,asOf:book.t??null,bands,hugeOrderLevel:huge};
}

// ---------- size class ----------
export function sizeClassFor({profile,tests,reads,edges,book},P=ZONE_DEFAULTS){
 const ev=[];let score=0;let any=false;
 const add=(key,value,points,text)=>{ev.push({key,value,points,text});score+=points};
 if(profile?.status==='OK'){any=true;
  const x=profile.xNormalPerBin;
  if(x!=null)add('PROFILE_X_NORMAL',x,x>=P.profileExtremeX?2:x>=P.profileHeavyX?1:0,`Profile volume per point inside the zone ${x}x the session median`);
  if(profile.pocInside)add('POC_INSIDE',profile.poc,1,`Session POC ${profile.poc} is inside the zone`);
  if(profile.hvnInside.length)add('HVN_INSIDE',profile.hvnInside,1,`High-volume node(s) ${profile.hvnInside.join(', ')} inside the zone`);
  if(profile.lvnShare!=null&&profile.lvnShare>=P.thinShare)add('THIN_INSIDE',profile.lvnShare,-1,`${Math.round(profile.lvnShare*100)}% of the zone is thin (low-volume)`);
 }
 if(tests?.xNormal!=null){any=true;const x=tests.xNormal;
  add('TEST_VOLUME_X_NORMAL',x,x>=P.testExtremeX?2:x>=P.testHeavyX?1:0,`Volume while price was in the zone ${x}x normal (${tests.minutes} min)`)}
 if(reads?.defense>0){any=true;add('ABSORPTION_READS',reads.defense,1,`${reads.defense} absorption / defended read(s) in or near the zone today`)}
 // only counted sweep-and-reclaims count (a level that price went through is not evidence of size)
 const absorbedSweeps=Object.values(edges||{}).filter(e=>(e?.sweeps||[]).some(x=>x.classification==='SWEEP_RECLAIMED'&&x.counted&&x.absorbed)).length;
 if(absorbedSweeps){add('EDGE_SWEEP_ABSORBED',absorbedSweeps,1,`Heavy volume at ${absorbedSweeps} edge sweep(s) that reclaimed with little price progress (absorbed)`)}
 let cls=null,reason=null;
 if(book?.hugeOrderLevel){cls='HUGE';add('BOOK_HUGE',true,0,`Resting orders >= ${P.hugeMultiple}x median depth at the same distance for >= ${P.hugePersistMin} min (book ${book.qualityLabel})`)}
 else if(!any)reason='ZONE_NOT_TRADED_THIS_SESSION';
 else cls=score>=P.bigMin?'BIG':score>=P.normalMin?'NORMAL':'SMALL';
 const drivers=ev.filter(e=>e.points!==0||e.key==='BOOK_HUGE').map(e=>e.key);
 return {sizeClass:cls,sizeClassReason:reason,score,drivers,evidence:ev,
  basis:book?.status==='LIVE'?'TRADES_PROFILE_BOOK':'TRADES_PROFILE (HUGE needs the order book)'};
}

// ---------- watcher ----------
export function createZoneWatcher(params={}){
 const P={...ZONE_DEFAULTS,...params};
 const pairs=params.pairs||parseOwnerZonePairs(params.text||'',{tick:P.tick});
 const zones=[...pairs.neg,...pairs.parents];
 let watched=null,minutes=[],state=new Map(),lastT=null,price=null,sessionStartT=null;
 const blank=()=>({inMinutes:[],visits:[],reads:[],sides:null});
 function reset(){watched=null;minutes=[];state=new Map(zones.map(z=>[z.id,blank()]));sessionStartT=null}
 reset();
 const sideFor=(lv,c)=>c>=lv?'SUPPORT':'RESISTANCE';
 function arm(m){
  watched=createWatchedLevels({tick:P.tick,maxLevels:Math.max(40,zones.length*3+3),maxSessionMinutes:1600});
  const t=m.t+60;
  for(const z of zones){const S=state.get(z.id);
   const sides={low:m.c>=z.lo?'SUPPORT':'RESISTANCE',high:m.c<=z.hi?'RESISTANCE':'SUPPORT',mid:sideFor(z.mid,m.c)};
   sides.body=m.c>=z.mid?'SUPPORT':'RESISTANCE';S.sides=sides;S.armedAt=t;
   for(const [k,p] of [['low',z.lo],['high',z.hi],['mid',z.mid]])
    watched.add({id:`${z.id}:${k}`,price:p,side:sides[k],source:`OWNER_${z.kind}_${k.toUpperCase()}`,armedAt:t,label:`${z.kind} ${k}`})}
 }
 const nearZone=(z,lo,hi)=>hi>=z.lo-P.nearPts&&lo<=z.hi+P.nearPts;
 function baselineBefore(tStart){const prior=minutes.filter(m=>m.t<tStart).slice(-P.baselineMin);
  return prior.length>=P.baselineMinCount?median(prior.map(m=>m.v)):null}
 return {
  // m: completed 1-min bar {t (minute start), o,h,l,c,v,buyAtAsk,sellAtBid}; reads: flow-reader reads for this minute.
  onMinute(m,reads=[]){
   if(lastT!==null&&m.t<=lastT)return;lastT=m.t;price=m.c;
   if(!watched){arm(m);sessionStartT=m.t}
   minutes.push(m);if(minutes.length>1600)minutes.shift();
   watched.onMinute(m);
   for(const z of zones){const S=state.get(z.id);
    if(m.h>=z.lo&&m.l<=z.hi){
     S.inMinutes.push({t:m.t,v:m.v,buy:m.buyAtAsk,sell:m.sellAtBid});
     const v=S.visits.at(-1);
     if(v&&v.lastT===m.t-60){v.lastT=m.t;v.minutes++;v.volume+=m.v;v.buy+=m.buyAtAsk;v.sell+=m.sellAtBid;v.hi=Math.max(v.hi,m.h);v.lo=Math.min(v.lo,m.l)}
     else{S.visits.push({startT:m.t,lastT:m.t,minutes:1,volume:m.v,buy:m.buyAtAsk,sell:m.sellAtBid,hi:m.h,lo:m.l,baseline:baselineBefore(m.t)});
      if(S.visits.length>50)S.visits.shift()}}
    for(const r of reads||[]){if(!DEFENSE_READS.has(r.type)&&!NO_DEFENSE_READS.has(r.type))continue;
     const lv=Number.isFinite(r.level)?r.level:null;
     if(lv!=null?nearZone(z,lv,lv):nearZone(z,m.l,m.h)){S.reads.push({t:m.t+60,type:r.type,kind:NO_DEFENSE_READS.has(r.type)?'NO_DEFENSE':'DEFENSE',read:r.read});
      if(S.reads.length>100)S.reads.shift()}}}
  },
  // New CME session (gap): today's tests/reads reset; edges re-armed on the next minute from that minute's side.
  newSession(){reset()},
  pairs:()=>pairs,
  // profile: engine18.sessionProfile.v1 snapshot; book: Plan B book view (null until live and 18D-passed).
  cards({profile=null,book=null}={}){
   const asOf=lastT==null?null:lastT+60;
   const levels=watched?new Map(watched.snapshot().map(l=>[l.id,l])):new Map();
   const sessMed=median(minutes.map(m=>m.v));
   const one=z=>{const S=state.get(z.id);
    const edge=k=>{const l=levels.get(`${z.id}:${k}`);if(!l)return null;
     return {price:l.price,actsAs:l.side,state:l.state,vote:l.vote,voteWarnings:l.voteWarnings,
      break5At:l.voteEvidence?.break5At??null,break5AtMst:l.voteEvidence?.break5AtMst??null,
      defenseFailingAt:l.voteEvidence?.defenseFailingAt??null,defenseFailingAtMst:l.voteEvidence?.defenseFailingAtMst??null,
      sweepsCounted:l.sweepCount,pokes:l.pokeCount,sweepExtreme:l.sweepExtreme,distancePts:l.distancePts,
      sweeps:l.sweeps.slice(-3).map(s=>({classification:s.classification,counted:s.counted,penetratedAt:s.penetratedAt,resolvedAt:s.resolvedAt,
       extreme:s.extreme,penetrationPts:s.penetrationPts,xNormal:s.relative?.xNormal??null,tier:s.relative?.tier??null,
       dominant:s.relative?.dominant??null,absorbed:s.relative?.absorbed??false,ownerRule:s.ownerRule?.reading??null})),
      actionSummary:l.actionSummary?{xNormal:l.actionSummary.xNormal,tier:l.actionSummary.tier,dominant:l.actionSummary.dominant,absorbed:l.actionSummary.absorbed}:null,
      invalidation:l.invalidation}};
    const edges={low:edge('low'),mid:edge('mid'),high:edge('high')};
    const prof=profileInZone(profile,z,P);
    const inV=S.inMinutes.map(x=>x.v);const tv=inV.reduce((a,b)=>a+b,0),tb=S.inMinutes.reduce((a,x)=>a+x.buy,0),ts=S.inMinutes.reduce((a,x)=>a+x.sell,0);
    const tests=S.inMinutes.length?{minutes:S.inMinutes.length,volume:tv,buyAtAsk:tb,sellAtBid:ts,
     buyPct:tv?Math.round(tb/tv*100):null,sellPct:tv?Math.round(ts/tv*100):null,
     xNormal:sessMed&&minutes.length>=P.baselineMinCount?r2(median(inV)/sessMed):null,
     basis:'median 1-min volume of minutes that traded in the zone vs median of all session minutes so far; whole-minute flow (approx)'}:null;
    const visits=S.visits.slice(-P.maxVisits).map(v=>({start:mst(v.startT),end:mst(v.lastT+60),startT:v.startT,endT:v.lastT+60,
     minutes:v.minutes,low:v.lo,high:v.hi,volume:v.volume,delta:v.buy-v.sell,
     xNormal:v.baseline?r2(v.volume/v.minutes/v.baseline):null,
     dominant:v.volume?(v.buy>=v.sell?{side:'buyers',pct:Math.round(v.buy/v.volume*100)}:{side:'sellers',pct:Math.round(v.sell/v.volume*100)}):null}));
    const rd={defense:S.reads.filter(r=>r.kind==='DEFENSE').length,noDefense:S.reads.filter(r=>r.kind==='NO_DEFENSE').length,
     last:S.reads.slice(-P.maxReads).map(r=>({time:mst(r.t),t:r.t,type:r.type,kind:r.kind,read:r.read}))};
    const ro=zoneRestingOrders(z,S.sides||{low:'SUPPORT',mid:'SUPPORT',high:'RESISTANCE',body:'SUPPORT'},book,P);
    const sc=sizeClassFor({profile:prof,tests,reads:rd,edges,book:ro},P);
    const pos=price==null?null:price>z.hi?'ABOVE':price<z.lo?'BELOW':'INSIDE';
    return {id:z.id,kind:z.kind,lo:z.lo,hi:z.hi,mid:z.mid,widthPts:r2(z.hi-z.lo),lines:z.lines,parent:z.parent??null,asOf,
     price,position:pos,distancePts:price==null?null:r2(pos==='INSIDE'?0:pos==='ABOVE'?price-z.hi:z.lo-price),
     ...sc,edges,profile:prof,tests,visits,flowReads:rd,restingOrders:ro,
     invalidation:invalidationText(z,edges),summary:null};
   };
   const parentCards=new Map(pairs.parents.map(p=>[p.id,one(p)]));
   const neg=pairs.neg.map(z=>{const c=one(z);
    const pc=z.parent?parentCards.get(z.parent.id):null;
    c.parentCard=pc?{id:pc.id,lo:pc.lo,hi:pc.hi,mid:pc.mid,source:z.parent.source,position:pc.position,sizeClass:pc.sizeClass,
     votes:{low:pc.edges.low?.vote??null,mid:pc.edges.mid?.vote??null,high:pc.edges.high?.vote??null},
     profileVolume:pc.profile?.volume??null,profileXNormal:pc.profile?.xNormalPerBin??null}:null;
    c.summary=plainEnglish(c);return c});
   for(const pc of parentCards.values())pc.summary=plainEnglish(pc);
   const spacing=spacingPairs(neg,P.minMidlineGapPts);
   for(const c of neg){const mine=spacing.filter(x=>x.a.id===c.id||x.b.id===c.id);
    c.spacingWarning=mine.length?mine.map(x=>{const other=x.a.id===c.id?x.b:x.a;
     return {otherId:other.id,otherMid:other.mid,otherRange:`${other.lo}-${other.hi}`,gapPts:x.gapPts,minGapPts:P.minMidlineGapPts,
      suggestion:'merge: keep the midline with stronger buyer absorption (owner decides; zones file is never edited)',
      absorption:{[c.id]:absorptionEvidence(c),[other.id]:absorptionEvidence(other)},stronger:x.stronger}}):null;
    if(c.spacingWarning)c.summary=(c.summary?c.summary+' ':'')+c.spacingWarning.map(w=>`Spacing: midline ${c.mid} is only ${w.gapPts} pts from NEG ${w.otherRange} (mid ${w.otherMid}); owner rule is ${w.minGapPts}+ pts. Consider merging and keeping the midline with stronger buyer absorption${w.stronger==='NO_DIFFERENCE_YET'?' (no difference in absorption yet)':w.stronger===c.id?' (this zone so far)':' (the other zone so far)'}.`).join(' ')}
   return {schema:ZONE_SCHEMA,spacingRule:{minMidlineGapPts:P.minMidlineGapPts,pairsTooClose:spacing.map(x=>({a:x.a.id,aMid:x.a.mid,b:x.b.id,bMid:x.b.mid,gapPts:x.gapPts,stronger:x.stronger}))},asOf,asOfMst:mst(asOf),price,sessionStartT,
    priceBasis:'MESZ26 owner zones (same price scale as ESZ6 outright; not back-adjusted)',
    ownerZones:'READ_ONLY',duplicates:pairs.duplicates,breakRule:BREAK_RULE_TEXT,bookQualityLabel:BOOK_QUALITY_LABEL,
    neg,parents:[...parentCards.values()],
    note:'Confirmation only. Evidence counts are descriptive, not probabilities. Never buy/sell instructions.'};
  },
 };
}

// Buyer-absorption evidence for a NEG zone card (descriptive; used to suggest which midline to keep on a merge).
export function absorptionEvidence(c){
 const absorbedSweeps=Object.values(c.edges||{}).reduce((n,e)=>n+((e?.sweeps||[]).filter(s=>s.absorbed&&s.counted).length),0);
 return {defenseReads:c.flowReads?.defense??0,noDefenseReads:c.flowReads?.noDefense??0,absorbedEdgeSweeps:absorbedSweeps,
  sellPctInZone:c.tests?.sellPct??null,profileVolume:c.profile?.volume??null,sizeClass:c.sizeClass??null};
}
const absorptionScore=e=>(e.defenseReads||0)*2+(e.absorbedEdgeSweeps||0)*2-(e.noDefenseReads||0)+((e.sellPctInZone??0)>=55?1:0);
// NEG pairs whose midlines are closer than minGap (owner 40-pt rule). Exact duplicates are already one zone.
export function spacingPairs(neg,minGap=40){
 const out=[];const zs=[...neg].sort((a,b)=>a.mid-b.mid);
 for(let i=0;i<zs.length;i++)for(let j=i+1;j<zs.length;j++){const gap=r2(zs[j].mid-zs[i].mid);if(gap>=minGap)break;
  const ea=absorptionEvidence(zs[i]),eb=absorptionEvidence(zs[j]),sa=absorptionScore(ea),sb=absorptionScore(eb);
  out.push({a:zs[i],b:zs[j],gapPts:gap,stronger:sa===sb?'NO_DIFFERENCE_YET':(sa>sb?zs[i].id:zs[j].id)})}
 return out;
}

function invalidationText(z,edges){
 const parts=[];
 for(const k of ['low','high']){const e=edges[k];if(!e)continue;const w=e.actsAs==='SUPPORT'?'below':'above';
  parts.push(`${k} edge ${e.price} (${e.actsAs.toLowerCase()}): a completed 5-min full-body close ${w} breaks it; a 1-min full-body close ${w} is an early warning`)}
 return parts.length?parts.join('. ')+'.':'Edges not armed yet (waiting for the first minute of the session).';
}

// Compact derived row per zone for the per-minute level record (levels / states / votes / times only).
export function zoneRecordRows(z){
 if(!z)return [];
 const e=x=>x?{price:x.price,actsAs:x.actsAs,state:x.state,vote:x.vote,warnings:x.voteWarnings,break5At:x.break5At,
  defenseFailingAt:x.defenseFailingAt,sweeps:x.sweepsCounted,pokes:x.pokes}:null;
 return [...z.neg,...z.parents].map(c=>({id:c.id,kind:c.kind,lo:c.lo,hi:c.hi,mid:c.mid,parentId:c.parent?.id??null,asOf:c.asOf,
  position:c.position,sizeClass:c.sizeClass,sizeScore:c.score,drivers:c.drivers,
  edges:{low:e(c.edges.low),mid:e(c.edges.mid),high:e(c.edges.high)},
  profile:c.profile?.status==='OK'?{volume:c.profile.volume,xNormal:c.profile.xNormalPerBin,pocInside:c.profile.pocInside,hvnInside:c.profile.hvnInside,
   buyPct:c.profile.buyPct}:{status:c.profile?.status??null},
  tests:c.tests?{minutes:c.tests.minutes,xNormal:c.tests.xNormal}:null,
  reads:{defense:c.flowReads.defense,noDefense:c.flowReads.noDefense},
  book:{status:c.restingOrders.status,huge:c.restingOrders.hugeOrderLevel,quality:c.restingOrders.qualityLabel},
  spacing:c.spacingWarning?c.spacingWarning.map(w=>({other:w.otherId,gapPts:w.gapPts})):null}));
}

// Plain-English card text for the owner. Describes what is there; never says buy or sell.
export function plainEnglish(c){
 const L=[];const name=`${c.kind==='NEG'?'NEG':'Parent'} ${c.lo}-${c.hi}`;
 const where=c.position==null?'':c.position==='INSIDE'?'Price is inside the zone.':`Price is ${c.distancePts} pts ${c.position.toLowerCase()} the zone.`;
 L.push(`${name} (mid ${c.mid}, ${c.widthPts} pts wide)${c.parentCard?`, inside parent ${c.parentCard.lo}-${c.parentCard.hi}`:''}. ${where}`.trim());
 if(c.sizeClass){const why=c.evidence.filter(e=>e.points>0||e.key==='BOOK_HUGE').map(e=>e.text);
  L.push(`Size: ${c.sizeClass}${why.length?` (${why.join('; ')})`:' (no heavy volume, POC/HVN or absorption inside)'}.`)}
 else L.push('Size: not rated yet (price has not traded in the zone this session).');
 const p=c.profile;
 if(p?.status==='OK')L.push(`What sits there: ${p.volume.toLocaleString('en-US')} contracts traded inside this session (${p.shareOfSessionPct}% of the session), buyers ${p.buyPct}% / sellers ${p.sellPct}% aggressive.`);
 const ev=[];
 for(const k of ['low','mid','high']){const e=c.edges[k];if(!e)continue;
  const last=e.sweeps.at(-1);
  const hap=last?`${last.classification==='SWEEP_RECLAIMED'?'swept and reclaimed':last.classification==='ACCEPTED_BEYOND'?'accepted beyond':'being tested'} at ${last.penetratedAt}`:'not tested';
  ev.push(`${k} ${e.price} ${hap}, vote ${e.vote||'n/a'}${e.voteWarnings?.length?` (${e.voteWarnings.join(', ')})`:''}`)}
 if(ev.length)L.push(`Today: ${ev.join('; ')}.`);
 if(c.flowReads.defense||c.flowReads.noDefense)L.push(`Flow reads at the zone: ${c.flowReads.defense} absorption/defended, ${c.flowReads.noDefense} no-defense.`);
 L.push(`Resting orders: ${c.restingOrders.status==='LIVE'?(c.restingOrders.hugeOrderLevel?'HUGE resting size present':'no huge resting size'):'order book not connected yet'} (book ${c.restingOrders.qualityLabel}).`);
 L.push(`Invalidation: ${c.invalidation}`);
 return L.join(' ');
}
