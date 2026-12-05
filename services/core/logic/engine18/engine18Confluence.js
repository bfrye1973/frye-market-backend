// Engine 18 CONFLUENCE SCORECARD (owner GO, Dec 3 2026: "lets start today").
// Every minute (inside the level-record collector) this module looks at what was known AT THAT MINUTE:
//   - Engine 18 liquidity lines (strength >= 2)          type E18_LINE
//   - Engine 22 watched levels                             type E22_LEVEL
//   - Engine 22 live fibs (services/core/data/engine22-live-fibs.json, re-read from GitHub main every 5 min)  type E22_FIB
//   - owner SMZ NEG zones: bottom / midline / top          type OWNER_ZONE
//   - volume profile POC / VAH / VAL                       type PROFILE
// A CLUSTER = points of >= 3 different types inside an 8-pt window. When a cluster first forms it is frozen
// (members, band, side) and logged. Its outcome is scored from later minutes only (no lookahead):
//   REACHED = a 1m close inside the band +/- 1 pt.
//   HELD    = after REACHED, price moves >= 10 pts away from the band on the side it came from.
//   BROKE   = after REACHED, 5 consecutive 1m closes >= 2 pts through the band, or a close >= 10 pts through.
//   EXPIRED_UNREACHED = not reached within 24 h. UNRESOLVED = reached, neither held nor broke within 6 h.
// Also kept: max adverse excursion through the band before HELD, best move after reaching.
// Counts are DESCRIPTIVE, not probabilities, until there are enough cases and they hold up out of sample.
// Uses 1m closes from the level record (wicks are not seen). Files: /var/data/replay/engine18/confluence/*.jsonl
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pushoverConfig,PUSH_MAX_AGE_MS} from './engine18ZoneRead.js';
import {makeStructuralInputs} from './engine18Structural.js';
const DATA_DIR=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../data');

export const CONFLUENCE_SCHEMA='engine18.confluence.v1';
export const DEFAULT_CONFLUENCE_DIR='/var/data/replay/engine18/confluence';
export const LIVE_FIBS_URL='https://raw.githubusercontent.com/bfrye1973/frye-market-backend/main/services/core/data/engine22-live-fibs.json';
export const CONF_CFG=Object.freeze({windowPts:8,minTypes:3,minLineStrength:2,reachPts:1,holdPts:10,breakPts:2,breakBars:5,breakHardPts:10,
 sameClusterPts:4,approachPts:5,alertMinTypes:4,expireUnreachedS:24*3600,expireUnresolvedS:6*3600,maxDistancePts:120});
const r2=x=>Math.round(x*100)/100;
const tick=x=>Math.round(x/0.25)*0.25;

export function confluenceDir(env=process.env){return env.ENGINE18_CONFLUENCE_DIR||DEFAULT_CONFLUENCE_DIR}
export function confluenceEnabled(env=process.env){return env.ENGINE18_CONFLUENCE_ENABLED!=='NO'}

export function parseSmzZones(text){
 const out=[];
 for(const m of String(text||'').matchAll(/NEG\s+(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g)){
  const lo=Math.min(+m[1],+m[2]),hi=Math.max(+m[1],+m[2]);const id=`NEG_${lo}_${hi}`;
  if(!out.some(z=>z.id===id))out.push({id,lo,hi,mid:tick((lo+hi)/2)});
 }
 return out;
}

// Live fibs file: {asOf, contract, maps:[{id, degree, label, note?, levels:[{ratio, price, label?}]}]}
// Optional context (Engine 22): map {degree, wave, leg, expectedRole}; level {role: RETRACE|EXTENSION|C_TARGET|KILL|CAP|LIMIT}.
// Points at the same price (within 0.25, e.g. a C tag on its retracement level) merge into ONE point.
export function fibPoints(fibs){
 const pts=[];
 for(const m of Array.isArray(fibs?.maps)?fibs.maps:[])for(const l of Array.isArray(m.levels)?m.levels:[]){
  if(!Number.isFinite(l?.price))continue;
  const label=`${m.degree??''} ${m.label??m.id} ${l.label??l.ratio??l.role??''}`.trim();
  const ctx={mapId:m.id??null,degree:m.degree??null,wave:m.wave??null,leg:m.leg??null,expectedRole:l.expectedRole??m.expectedRole??null,role:l.role??null,ratio:l.ratio??null};
  const same=pts.find(p=>Math.abs(p.price-l.price)<=0.25);
  if(same){same.label+=' = '+(l.label??l.ratio??l.role);same.context.push(ctx);continue}
  pts.push({type:'E22_FIB',price:l.price,label,ref:`${m.id}|${l.ratio??l.role}`,context:[ctx]});
 }
 return pts;
}

// All points known at this minute.
// Free structural levels (Dec 4): one source type STRUCTURAL; same price (+/-0.25) merges into one point with all kinds.
export function structuralPoints(st){
 const pts=[];
 for(const l of Array.isArray(st?.levels)?st.levels:[]){if(!Number.isFinite(l.price))continue;
  const same=pts.find(p=>Math.abs(p.price-l.price)<=0.25);
  if(same){same.kinds.push(l.kind);same.label+=' + '+l.kind;continue}
  pts.push({type:'STRUCTURAL',price:l.price,label:`${l.kind} ${l.price}`,ref:l.kind,kinds:[l.kind]})}
 return pts;
}
export function pointsFor(rec,{zones=[],fibs=null,structural=null,cfg=CONF_CFG}={}){
 const pts=[];
 pts.push(...structuralPoints(structural));
 for(const l of rec.lines||[])if((l.strength??0)>=cfg.minLineStrength&&l.vote!=='BROKEN')
  pts.push({type:'E18_LINE',price:l.price,label:`${l.side} ${l.price}`,ref:l.id,side:l.side});
 for(const w of rec.watched||[])if(Number.isFinite(w.price))pts.push({type:'E22_LEVEL',price:w.price,label:`E22 watched ${w.id}${w.source?` (${w.source})`:''} ${w.price}${w.side?` ${w.side}`:''}`,ref:w.id});
 pts.push(...fibPoints(fibs));
 for(const z of zones){
  pts.push({type:'OWNER_ZONE',price:z.lo,label:`${z.id} bottom`,ref:`${z.id}|bottom`});
  pts.push({type:'OWNER_ZONE',price:z.mid,label:`${z.id} midline`,ref:`${z.id}|mid`});
  pts.push({type:'OWNER_ZONE',price:z.hi,label:`${z.id} top`,ref:`${z.id}|top`});
 }
 const p=rec.profile||{};
 for(const k of ['poc','vah','val'])if(Number.isFinite(p[k]))pts.push({type:'PROFILE',price:p[k],label:k.toUpperCase()+' '+p[k],ref:k});
 const px=rec.price;
 return pts.filter(x=>Number.isFinite(x.price)&&(!Number.isFinite(px)||Math.abs(x.price-px)<=cfg.maxDistancePts)).sort((a,b)=>a.price-b.price);
}

// Best clusters: for each point as a window start, take the points within windowPts; keep windows with >= minTypes
// distinct types; then greedily keep the richest non-overlapping windows.
export function findClusters(pts,cfg=CONF_CFG){
 const cand=[];
 for(let i=0;i<pts.length;i++){
  const w=[];for(let j=i;j<pts.length&&pts[j].price-pts[i].price<=cfg.windowPts+1e-9;j++)w.push(pts[j]);
  const types=[...new Set(w.map(x=>x.type))];
  if(types.length>=cfg.minTypes)cand.push({members:w,types,lo:w[0].price,hi:w.at(-1).price});
 }
 cand.sort((a,b)=>b.types.length-a.types.length||b.members.length-a.members.length||(a.hi-a.lo)-(b.hi-b.lo));
 const kept=[];
 for(const c of cand)if(!kept.some(k=>c.lo<=k.hi&&c.hi>=k.lo))kept.push(c);
 return kept.sort((a,b)=>a.lo-b.lo);
}

export function createConfluenceTracker({cfg=CONF_CFG}={}){
 const open=new Map(); // id -> cluster
 const finals=[];
 function onRecord(rec,{zones=[],fibs=null,structural=null}={}){
  const out=[];const t=rec.t;const px=rec.price;if(!Number.isSafeInteger(t)||!Number.isFinite(px))return out;
  // 1) score open clusters with this minute's close (formed earlier only)
  for(const c of [...open.values()]){
   if(t<=c.formedT)continue;
   const inBand=px>=c.lo-cfg.reachPts&&px<=c.hi+cfg.reachPts;
   if(!c.reachedT&&!c.approachT){
    const dist=c.approach==='FROM_ABOVE'?px-c.hi:c.lo-px;
    if(dist>cfg.reachPts&&dist<=cfg.approachPts){c.approachT=t;c.approachPrice=px;out.push(ev('APPROACHING',c,t,px))}
   }
   if(!c.reachedT){
    if(inBand||(c.approach==='FROM_ABOVE'?px<c.lo:px>c.hi)){c.reachedT=t;c.reachPrice=px;out.push(ev('REACHED',c,t,px))}
    else if(t-c.formedT>=cfg.expireUnreachedS){finish(c,'EXPIRED_UNREACHED',t,px,out);continue}
    if(!c.reachedT)continue;
   }
   const through=c.approach==='FROM_ABOVE'?c.lo-px:px-c.hi;   // > 0 = through the band
   const away=c.approach==='FROM_ABOVE'?px-c.hi:c.lo-px;      // > 0 = back on the approach side
   c.mae=Math.max(c.mae,through>0?through:0);c.mfe=Math.max(c.mfe,away>0?away:0);
   c.throughRun=through>=cfg.breakPts?c.throughRun+1:0;
   if(away>=cfg.holdPts){finish(c,'HELD',t,px,out);continue}
   if(c.throughRun>=cfg.breakBars||through>=cfg.breakHardPts){finish(c,'BROKE',t,px,out);continue}
   if(t-c.reachedT>=cfg.expireUnresolvedS)finish(c,'UNRESOLVED',t,px,out);
  }
  // 2) new clusters at this minute
  for(const k of findClusters(pointsFor(rec,{zones,fibs,structural,cfg}),cfg)){
   const center=r2((k.lo+k.hi)/2);
   if([...open.values()].some(c=>Math.abs(c.center-center)<=cfg.sameClusterPts))continue;
   if(px>=k.lo-cfg.reachPts&&px<=k.hi+cfg.reachPts)continue; // already at it: no clean "before" snapshot
   const c={id:`E18C:${center}:${t}`,formedT:t,formedTime:rec.time??null,formedPrice:px,lo:k.lo,hi:k.hi,center,
    approach:px>k.hi?'FROM_ABOVE':'FROM_BELOW',expected:px>k.hi?'SUPPORT':'RESISTANCE',
    types:k.types.sort(),typeCount:k.types.length,hasFib:k.types.includes('E22_FIB'),hasOwnerZone:k.types.includes('OWNER_ZONE'),
    members:k.members.map(m=>({type:m.type,price:m.price,label:m.label,...(m.context?{context:m.context}:{}),...(m.kinds?{kinds:m.kinds}:{})})),
    structuralKinds:[...new Set(k.members.flatMap(m=>m.kinds||[]))],
    waveContext:k.members.filter(m=>m.context).flatMap(m=>m.context),alertable:k.types.length>=cfg.alertMinTypes&&k.types.includes('OWNER_ZONE'),approachT:null,
    fibsAsOf:fibs?.asOf??null,reachedT:null,reachPrice:null,mae:0,mfe:0,throughRun:0};
   open.set(c.id,c);out.push(ev('FORMED',c,t,px));
  }
  return out;
 }
 function finish(c,outcome,t,px,out){c.outcome=outcome;c.resolvedT=t;c.resolvedPrice=px;open.delete(c.id);const f=pub(c);finals.push(f);out.push({...ev('RESOLVED',c,t,px),cluster:f})}
 function ev(kind,c,t,px){return {schema:CONFLUENCE_SCHEMA,kind,t,price:px,id:c.id,cluster:pub(c)}}
 function restore(events){ // rebuild from saved events after a restart (point-in-time already stored)
  for(const e of events){const c=e.cluster;if(!c)continue;
   if(e.kind==='RESOLVED'){open.delete(c.id);if(!finals.some(f=>f.id===c.id))finals.push(c)}
   else if(!finals.some(f=>f.id===c.id))open.set(c.id,{...c,throughRun:0})}
 }
 return {onRecord,restore,open:()=>[...open.values()].map(pub),finals:()=>finals.slice()};
}
const pub=c=>{const {throughRun,...x}=c;return x};

// Descriptive counts (with a Wilson 95% interval) by bucket.
export function wilson(k,n,z=1.96){if(!n)return null;const p=k/n,d=1+z*z/n,c=p+z*z/(2*n),m=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n));return [r2((c-m)/d),r2((c+m)/d)]}
export function summarize(finals){
 const buckets=new Map();
 const add=(key,f)=>{const b=buckets.get(key)||{bucket:key,formed:0,reached:0,held:0,broke:0,unresolved:0,maeHeld:[],mfe:[]};
  b.formed++;if(f.outcome!=='EXPIRED_UNREACHED'){b.reached++;if(f.outcome==='HELD'){b.held++;b.maeHeld.push(f.mae)}else if(f.outcome==='BROKE')b.broke++;else b.unresolved++;b.mfe.push(f.mfe)}
  buckets.set(key,b)};
 for(const f of finals){
  add('ALL',f);add(`${Math.min(f.typeCount,5)}${f.typeCount>=5?'+':''} source types`,f);
  add(f.hasFib?'with E22 fib':'no E22 fib',f);add(f.hasOwnerZone?'with owner zone':'no owner zone',f);
  if(f.hasFib&&f.hasOwnerZone&&f.types.includes('E18_LINE'))add('fib + owner zone + E18 line',f);
  const sk=f.structuralKinds||[];if(f.types.includes('STRUCTURAL'))add('with structural level',f);
  if(sk.includes('ROUND_100'))add('with round 00',f);if(sk.some(k=>k.startsWith('PRIOR_')))add('with prior-day level',f);
  if(sk.some(k=>k.startsWith('ON_')))add('with overnight high/low',f);if(sk.includes('VWAP'))add('with VWAP',f);
  if(sk.includes('WEEK_OPEN')||sk.includes('MONTH_OPEN'))add('with week/month open',f);
 }
 const med=a=>a.length?r2([...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]):null;
 return [...buckets.values()].map(b=>{const dec=b.held+b.broke;return {bucket:b.bucket,formed:b.formed,reached:b.reached,held:b.held,broke:b.broke,unresolved:b.unresolved,
  heldOfDecided:dec?`${b.held}/${dec}`:null,heldPct:dec?Math.round(100*b.held/dec):null,ci95:wilson(b.held,dec),
  medianMaeWhenHeld:med(b.maeHeld),medianBestMove:med(b.mfe),note:dec<30?'too few cases: descriptive only':'descriptive; not validated out of sample'}})}

// ---------- disk ----------
export async function appendEvents(dir,events){
 if(!events.length)return;await fsp.mkdir(dir,{recursive:true});
 const byDay=new Map();for(const e of events){const d=new Date(e.t*1000).toISOString().slice(0,10);byDay.set(d,(byDay.get(d)||'')+JSON.stringify(e)+'\n')}
 for(const [d,s] of byDay)await fsp.appendFile(path.join(dir,d+'.jsonl'),s,'utf8');
}
export function readEvents(dir,{days=14,nowMs=Date.now()}={}){
 const out=[];let names=[];try{names=fs.readdirSync(dir).filter(f=>/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort()}catch{return out}
 const cutoff=new Date(nowMs-days*86400e3).toISOString().slice(0,10);
 for(const f of names){if(f.slice(0,10)<cutoff)continue;
  for(const line of fs.readFileSync(path.join(dir,f),'utf8').split('\n')){if(!line)continue;try{const e=JSON.parse(line);if(e.schema===CONFLUENCE_SCHEMA)out.push(e)}catch{}}}
 return out;
}
export function readOwnerCases(dataDir=DATA_DIR){try{return JSON.parse(fs.readFileSync(path.join(dataDir,'engine18-confluence-owner-cases.json'),'utf8')).cases||[]}catch{return []}}
export function confluenceApi(events,{ownerCases=readOwnerCases()}={}){
 const tr=createConfluenceTracker();tr.restore(events);
 const finals=tr.finals();
 return {schema:CONFLUENCE_SCHEMA,open:tr.open(),recentResolved:finals.slice(-20),summary:summarize(finals),ownerCases,
  rules:{structural:'STRUCTURAL = one source type for round 00/50, prior-day settle proxy/high/low, overnight high/low, week/month open, session VWAP (Polygon ESZ6 bars, completed only)',alert:'phone: APPROACHING (within 5 pts) and REACHED, once each, clusters with >= 4 types incl. an owner SMZ zone; live only',cluster:'>= 3 source types (E18 line strength>=2, E22 watched level, E22 live fib, owner SMZ zone edge/mid, profile POC/VAH/VAL) within 8 pts, frozen when first formed',
   reached:'1m close within the band +/- 1 pt',held:'>= 10 pts back on the approach side after reaching',broke:'5 straight 1m closes >= 2 pts through, or one >= 10 pts through',
   note:'1m closes only (no wicks). Counts are descriptive, not probabilities. Confirmation only; never a buy/sell instruction.'}};
}

// ---------- live inputs ----------
export function makeInputs({env=process.env,fetchImpl=globalThis.fetch,dataDir=DATA_DIR,now=()=>Date.now(),log=console.log,fetchBars=null}={}){
 const st=fetchBars?makeStructuralInputs({fetchBars,now,log}):null;
 let fibs=null,fibsAt=0,zones=[],zonesAt=0;
 const zonesFile=env.ENGINE18_SMZ_ZONES_FILE||path.join(dataDir,'es-smz-manual-zones.txt');
 const localFibs=path.join(dataDir,'engine22-live-fibs.json');
 async function get(price=null){
  const n=now();let structural=null;if(st&&env.ENGINE18_STRUCTURAL_LEVELS_ENABLED!=='NO'){try{structural=await st.get(price)}catch{}}
  if(n-zonesAt>5*60e3){zonesAt=n;try{zones=parseSmzZones(fs.readFileSync(zonesFile,'utf8'))}catch(e){log('[engine18-confluence] zones read failed: '+String(e?.message||e).slice(0,120))}}
  if(n-fibsAt>5*60e3){fibsAt=n;
   try{const r=await fetchImpl(env.ENGINE22_LIVE_FIBS_URL||LIVE_FIBS_URL,{headers:{accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);fibs=await r.json()}
   catch(e){try{fibs=JSON.parse(fs.readFileSync(localFibs,'utf8'))}catch{}}}
  return {zones,fibs,structural};
 }
 return {get};
}

// ---------- phone: one alert per stage per cluster (APPROACHING, REACHED), clusters with >= 4 types incl. an owner zone ----------
const short={E18_LINE:'E18',E22_FIB:'fib',E22_LEVEL:'E22 lvl',OWNER_ZONE:'zone',PROFILE:'profile',STRUCTURAL:'lvl'};
export function confluenceMessage(e){
 const c=e.cluster;const t=new Date((e.t-7*3600)*1000).toISOString().slice(11,16);
 const what=e.kind==='APPROACHING'?'approaching':'reached';
 const srcs=c.members.map(m=>`${short[m.type]||m.type} ${m.label.replace(/^E22 watched /,'')}`).slice(0,6).join(' · ');
 return {title:`SHADOW Engine 18 🟣 CONFLUENCE ${what} ${c.lo}–${c.hi} (${c.expected==='SUPPORT'?'support':'resistance'})`,
  message:`${c.typeCount} sources: ${srcs} · price ${e.price} · ${t} AZ · location only; sirens confirm · confirmation only (Engine 6 keeps permission)`};
}
export async function pushConfluence(events,{env=process.env,fetchImpl=globalThis.fetch,sent=new Set(),log=console.log,nowMs=Date.now(),maxAgeMs=PUSH_MAX_AGE_MS}={}){
 const cfg=pushoverConfig(env);if(env.ENGINE18_CONFLUENCE_PUSH_ENABLED==='NO')return {sent:0,reason:'CONFLUENCE_PUSH_OFF'};
 if(!cfg.enabled||!cfg.configured)return {sent:0,reason:!cfg.enabled?'PUSH_FLAG_OFF':'MISSING_PUSHOVER_ENV'};
 let n=0;
 for(const e of events){
  const c=e.cluster;const alertable=c?.alertable??(c?.typeCount>=CONF_CFG.alertMinTypes&&(c?.types||[]).includes('OWNER_ZONE')); // clusters frozen before Dec 3 alert code
  if(!(e.kind==='APPROACHING'||e.kind==='REACHED')||!alertable)continue;
  const key=`${e.id}|${e.kind}`;if(sent.has(key))continue;sent.add(key);
  if(!(nowMs-e.t*1000<=maxAgeMs)){log(`[engine18-confluence-push] skipped stale ${key}`);continue}
  try{const {title,message}=confluenceMessage(e);
   const body=new URLSearchParams({token:cfg.token,user:cfg.user,title,message,priority:'0',...(cfg.device?{device:cfg.device}:{})});
   const r=await fetchImpl('https://api.pushover.net/1/messages.json',{method:'POST',body});if(!r.ok)throw Error('HTTP '+r.status);n++}
  catch(err){log('[engine18-confluence-push] error: '+String(err?.message||err).slice(0,120))}
 }
 return {sent:n};
}
