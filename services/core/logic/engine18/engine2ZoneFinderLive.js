// Engine 2 Zone Finder — live SHADOW proposals for the chart (owner request Dec 1 2026: "make the zone finder an
// indicator I can turn on and off"). Proposer logic ported from PR #487 (scripts/research/engine2ZoneFinder/
// zoneFinder.core.js, baseline v1 + 40-pt midline rule); the research harness there is unchanged.
//
// AI PROPOSALS ONLY: not owner zones, not trade signals. Never writes the owner zones file.
// Midline (owner priority): the price where it was getting bought up (DEMAND) / sold down (SUPPLY). With the
// Engine 18 session profile (buy-at-ask / sell-at-bid per 1-pt bin) the midline is the bin inside the zone where
// aggressive sellers (DEMAND) / buyers (SUPPLY) traded the most and price held — absorption. Otherwise the
// highest-volume price inside the zone from the multi-day profile (POC-in-zone).
// No lookahead: proposals use only closed bars at refresh time; firstProposedAt is kept in memory.
import {computeVolumeProfile} from './engine18VolumeProfileCore.js';

export const ZONE_FINDER_VERSION='engine2.zoneFinder.live.v1';
export const MIN_MIDLINE_GAP_PTS=40;
export const DEFAULT_PROFILES=[{name:'1D',hours:24},{name:'5D',hours:24*7},{name:'20D',hours:24*28}];
const tick=x=>Math.round(x*4)/4;

export function iou(a,b){const inter=Math.max(0,Math.min(a.hi,b.hi)-Math.max(a.lo,b.lo));const uni=Math.max(a.hi,b.hi)-Math.min(a.lo,b.lo);return uni>0?inter/uni:0}

function hvnClusters(profile,{clusterFrac=0.5,maxWidth=40}={}){
 const out=[];const rows=profile.rows;
 for(const price of profile.hvn){const pi=rows.findIndex(r=>price>=r.lo&&price<r.hi+1e-9);if(pi<0)continue;
  const floor=rows[pi].volume*clusterFrac;let a=pi,b=pi;
  while(a>0&&rows[a-1].volume>=floor&&rows[b].hi-rows[a-1].lo<=maxWidth)a--;
  while(b<rows.length-1&&rows[b+1].volume>=floor&&rows[b+1].hi-rows[a].lo<=maxWidth)b++;
  out.push({lo:rows[a].lo,hi:rows[b].hi})}
 return out;
}
function shelves(profile,{maxWidth=60}={}){
 const out=[];const e=profile.shelfEdges||[];
 for(let i=0;i<e.length;i++){if(e[i].side!=='LOWER')continue;const up=e.slice(i+1).find(x=>x.side==='UPPER');
  if(up&&up.price>e[i].price&&up.price-e[i].price<=maxWidth)out.push({lo:e[i].price,hi:up.price})}
 return out;
}
export function mergeProposals(list,mergeIou=0.5){
 const out=[];
 for(const c of [...list].sort((a,b)=>a.lo-b.lo)){
  const m=out.find(o=>iou(o,c)>=mergeIou);
  if(m){m.lo=Math.min(m.lo,c.lo);m.hi=Math.max(m.hi,c.hi);for(const s of c.sources)if(!m.sources.includes(s))m.sources.push(s);m.support++}
  else out.push({...c,sources:[...c.sources],support:1})}
 for(const o of out){o.lo=tick(o.lo);o.hi=tick(o.hi);o.mid=(o.lo+o.hi)/2;o.width=o.hi-o.lo}
 return out;
}
// Owner rule: midlines at least 40 pts apart; strongest first (support, then sources), then by price.
export function enforceMidlineGap(list,minGap=MIN_MIDLINE_GAP_PTS){
 const sorted=[...list].sort((a,b)=>(b.score??b.support??0)-(a.score??a.support??0)||(b.sources?.length||0)-(a.sources?.length||0)||a.mid-b.mid);
 const kept=[];for(const z of sorted)if(kept.every(k=>Math.abs(k.mid-z.mid)>=minGap))kept.push(z);
 return kept.sort((a,b)=>a.lo-b.lo);
}

// Midline: absorption bin from the session profile if it covers the zone, else POC-in-zone of the profile rows.
export function refineMidline(z,{kind,sessionProfile=null,rowsProfile=null}){
 const bins=(sessionProfile?.bins||[]).filter(b=>b.price>=z.lo&&b.price<=z.hi&&Number.isFinite(b.volume));
 const tot=bins.reduce((a,b)=>a+(b.volume||0),0);
 if(bins.length>=3&&tot>0){
  const key=kind==='DEMAND'?'sellAtBid':'buyAtAsk';
  const best=bins.reduce((a,b)=>((b[key]||0)>(a[key]||0)?b:a));
  if((best[key]||0)>0){const sideShare=best.volume?best[key]/best.volume:null;
   return {mid:tick(best.price),basis:kind==='DEMAND'?'ABSORPTION_SELLERS_SESSION':'ABSORPTION_BUYERS_SESSION',
    detail:{price:best.price,volume:best.volume,[key]:best[key],sideShare:sideShare==null?null:Math.round(sideShare*100)/100}}}
 }
 const rows=(rowsProfile?.rows||[]).filter(r=>r.hi>z.lo&&r.lo<z.hi);
 if(rows.length){const r=rows.reduce((a,b)=>(b.volume>a.volume?b:a));return {mid:tick((r.lo+r.hi)/2),basis:'POC_IN_ZONE_MULTIDAY',detail:{volume:Math.round(r.volume)}}}
 return {mid:z.mid,basis:'GEOMETRIC',detail:null};
}

// bars: 1h bars {time(sec),open,high,low,close,volume}; price: current price; ownerZones: [{kind,lo,hi}].
export function proposeLiveZones(bars,{asOfMs,price,sessionProfile=null,ownerZones=[],profiles=DEFAULT_PROFILES,tfSec=3600,
 rows=120,minBars=12,minMidlineGapPts=MIN_MIDLINE_GAP_PTS,maxDistancePts=250}={}){
 const closed=bars.filter(b=>(b.time+tfSec)*1000<=asOfMs);
 const cands=[];let rowsProfile=null;
 for(const p of profiles){
  const start=asOfMs/1000-p.hours*3600;const used=closed.filter(b=>b.time>=start);
  if(used.length<minBars)continue;
  const prof=computeVolumeProfile(used,{preselected:true,rows});if(!prof)continue;
  if(p.name==='5D'||!rowsProfile)rowsProfile=prof;
  for(const c of hvnClusters(prof))cands.push({lo:c.lo,hi:c.hi,sources:[p.name+':HVN']});
  for(const c of shelves(prof))cands.push({lo:c.lo,hi:c.hi,sources:[p.name+':SHELF']});
 }
 const negOwner=ownerZones.filter(z=>(z.kind||'NEG')==='NEG');
 let props=mergeProposals(cands).filter(z=>!Number.isFinite(price)||Math.abs(z.mid-price)<=maxDistancePts).map(z=>{
  const kind=Number.isFinite(price)&&z.mid>price?'SUPPLY':'DEMAND';
  const m=refineMidline(z,{kind,sessionProfile,rowsProfile});
  const absorption=m.basis.startsWith('ABSORPTION');
  const score=z.support+new Set(z.sources.map(s=>s.split(':')[1])).size+(absorption?1:0);
  let match=null;
  for(const o of negOwner){const ov=iou(z,o);const om=(o.lo+o.hi)/2;const gap=Math.abs(m.mid-om);
   if((ov>=0.25||gap<=10)&&(!match||gap<match.midGapPts))match={owner:o.lo+'-'+o.hi,ownerMid:om,midGapPts:Math.round(gap*100)/100,iou:Math.round(ov*100)/100}}
  return {lo:z.lo,hi:z.hi,mid:m.mid,kind,score,support:z.support,sources:z.sources,
   evidence:[...z.sources,'MID:'+m.basis],midBasis:m.basis,midDetail:m.detail,matchesOwner:match};
 });
 props=enforceMidlineGap(props,minMidlineGapPts);
 return props;
}

// Runtime wrapper: refresh every 30 min (and on demand), keep firstProposedAt per proposal (by midline ±5 pts).
export function createZoneFinderLive({fetchBars,getSessionProfile=()=>null,getPrice=()=>null,getOwnerZones=()=>[],
 now=Date.now,refreshMs=30*60000,onLog=()=>{},setIntervalImpl=setInterval}={}){
 let state={asOf:null,proposals:[],error:null,bars:0};const first=new Map();let timer=null;let running=false;
 const keyOf=m=>Math.round(m/5);
 async function refresh(){
  if(running)return state;running=true;
  try{
   const bars=await fetchBars();if(!Array.isArray(bars)||bars.length<24)throw Error('not enough bars');
   const asOfMs=now();
   const props=proposeLiveZones(bars,{asOfMs,price:getPrice(),sessionProfile:getSessionProfile(),ownerZones:getOwnerZones()});
   for(const p of props){const k=keyOf(p.mid);if(!first.has(k))first.set(k,new Date(asOfMs).toISOString());p.firstProposedAt=first.get(k);
    p.id='ZF'+Math.round(p.mid*4)}
   state={asOf:new Date(asOfMs).toISOString(),proposals:props,error:null,bars:bars.length};
   onLog('ENGINE2_ZONE_FINDER_REFRESH '+JSON.stringify({proposals:props.length,matches:props.filter(p=>p.matchesOwner).length,
    list:props.map(p=>p.kind[0]+' '+p.lo+'-'+p.hi+' mid '+p.mid+(p.matchesOwner?' =owner '+p.matchesOwner.owner:' new'))}));
  }catch(e){state={...state,error:String(e?.message||e).slice(0,120)};onLog('ENGINE2_ZONE_FINDER_FAILED '+state.error)}
  finally{running=false}
  return state;
 }
 return {refresh,
  start(){if(timer)return;const p=refresh();timer=setIntervalImpl(()=>{refresh()},refreshMs);timer?.unref?.();return p},
  stop(){if(timer){clearInterval(timer);timer=null}},
  snapshot:()=>({version:ZONE_FINDER_VERSION,label:'AI zone proposals (shadow) — not owner zones, not trade signals',
   method:'Volume-profile HVN clusters + shelves over 1D/5D/20D 1h bars; midline = absorption price (session buy/sell) or POC-in-zone; midlines ≥40 pts apart',
   asOf:state.asOf,error:state.error,bars:state.bars,proposals:state.proposals}),
 };
}

// Read-only server-to-server fetch of ES 1h bars from the main backend.
export function makeOhlcFetcher({base=process.env.CORE_BASE_URL||'https://frye-market-backend-1.onrender.com',symbol='ES',limit=700,
 fetchImpl=globalThis.fetch,timeoutMs=20000}={}){
 return async()=>{const ac=new AbortController();const to=setTimeout(()=>ac.abort(),timeoutMs);
  try{const r=await fetchImpl(`${base.replace(/\/+$/,'')}/api/v1/futures/ohlc?symbol=${encodeURIComponent(symbol)}&timeframe=1h&limit=${limit}`,{signal:ac.signal});
   if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();const a=Array.isArray(j)?j:(j.bars||j.data||[]);
   return a.map(b=>({time:Number(b.time),open:+b.open,high:+b.high,low:+b.low,close:+b.close,volume:+b.volume})).filter(b=>Number.isFinite(b.time)&&Number.isFinite(b.close))}
  finally{clearTimeout(to)}};
}
