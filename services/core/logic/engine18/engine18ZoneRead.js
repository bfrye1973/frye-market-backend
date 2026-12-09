// Engine 18 ZONE READ + ZONE FEED (owner GO, Dec 3 2026). Main-backend side of the Engine 18 zone feed + siren.
// The Engine 18 live worker publishes `snapshot.zoneFeed` (engine18.zoneFeed.v1: per owner NEG zone, midline + both
// edges with Engine 3 v7 (e3) and Engine 4 v8 (e4) statuses, flow, liquidity, siren events). The existing level-record
// collector (engine18LevelRecord.js) already polls that worker every 60 s; when ENGINE18_ZONE_FEED_ENABLED=YES it also:
//   1) writes <dir>/latest.json (atomic) and appends new events (deduped by eventId) to <dir>/events/YYYY-MM-DD.jsonl;
//   2) sends a Pushover alert for siren events (only when ENGINE18_SIREN_PUSH_ENABLED=YES and the existing Pushover
//      env is present; deduped by eventId).
// The snapshot job (child process) reads latest.json with a ~2 min staleness check and publishes
// `confluence.context.liquidity.engine18ZoneRead` (engine18.zoneRead.v1, Engine 3's shape) for the zone in process,
// then attaches the Engine 26 visitId (same rule as Engine 3 v7, via Engine 4 v8) and Engine 22 A++, and writes visit-map.json so
// GET /api/v1/engine18/zone-feed (Engine 4) carries the same visitId.
// Confirmation only: Engine 18 never places trades; Engine 6 keeps permission. Failures are logged and swallowed.
// No lookahead: every time is a completed-bar close <= the feed's asOf; A++ uses only Engine 22 wave ends with a real
// publish time at or before the GO bar close.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {normalizeEngine22Submicro} from '../engine3/v7/decision.js';

export const ZONE_READ_SCHEMA='engine18.zoneRead.v1';
export const ZONE_FEED_API_SCHEMA='engine18.zoneFeedApi.v1';
export const DEFAULT_ZONE_FEED_DIR='/var/data/replay/engine18/zone-feed';
export const ZONE_FEED_MAX_AGE_MS=150000; // ~2 min (+30 s for the 60 s poll)
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/;
const num=x=>Number.isFinite(x)?x:null;
const arr=x=>Array.isArray(x)?x:[];
const SIREN_RE=/^(SIREN_(FORMING|GO|CANCELLED)|APLUSPLUS)_/;

export const zoneFeedEnabled=(env=process.env)=>env.ENGINE18_ZONE_FEED_ENABLED==='YES';
export const zoneFeedDir=(env=process.env)=>env.ENGINE18_ZONE_FEED_DIR||DEFAULT_ZONE_FEED_DIR;
const azDate=ms=>new Date(ms-7*3600e3).toISOString().slice(0,10);

// ---------- collector side ----------
const edgeOf=e=>e&&typeof e==='object'?{price:num(e.price),vote:e.vote??null,voteWarnings:arr(e.voteWarnings),sweepsCounted:e.sweepsCounted??null,actsAs:e.actsAs??null}:null;
export function negZonesOf(neg){return arr(neg).filter(c=>Number.isFinite(c?.lo)&&Number.isFinite(c?.hi)).map(c=>({id:c.id??null,lo:c.lo,hi:c.hi,mid:num(c.mid),
 sizeClass:c.sizeClass??null,score:c.score??null,edges:{low:edgeOf(c.edges?.low),mid:edgeOf(c.edges?.mid),high:edgeOf(c.edges?.high)}}))}
export function zoneFeedFile(resp,{recordedAtMs=Date.now()}={}){
 const s=resp?.snapshot;const zf=s?.zoneFeed;
 if(!zf||zf.schema!=='engine18.zoneFeed.v1'||!Number.isFinite(zf.asOfMs))return null;
 return {schema:'engine18.zoneFeedFile.v1',asOfMs:zf.asOfMs,recordedAtMs,price:num(zf.price),contract:resp.health?.contract??null,
  workerStatus:resp.status??null,zones:arr(zf.zones),events:arr(zf.events),seq:zf.seq??null,rules:zf.rules??null,inZone:zf.inZone??null,zoneProfiles:arr(zf.zoneProfiles),contract:zf.inZone?.contract??arr(zf.zoneProfiles)[0]?.contract??null,
  // R5 (Engine 3 read order): the Zone Watcher cards (size class + edge votes, the chart's "mid · BIG · UNDEFENDED"), slim.
  negZones:negZonesOf(s?.zones?.neg),
  guarantees:{confirmationOnly:true,noOrders:true,engine6KeepsPermission:true}};
}
async function writeAtomic(file,obj){await fsp.mkdir(path.dirname(file),{recursive:true});const tmp=file+'.'+process.pid+'.tmp';
 await fsp.writeFile(tmp,JSON.stringify(obj),'utf8');await fsp.rename(tmp,file)}
// Returns the events that are new (not seen before). `seen` is a Set of eventIds kept by the collector.
export async function writeZoneFeed(dir,file,{seen=new Set()}={}){
 await writeAtomic(path.join(dir,'latest.json'),file);
 const fresh=file.events.filter(e=>e?.eventId&&!seen.has(e.eventId));
 if(fresh.length){const byDay=new Map();for(const e of fresh){const d=azDate(e.barCloseMs);(byDay.get(d)||byDay.set(d,[]).get(d)).push(e)}
  await fsp.mkdir(path.join(dir,'events'),{recursive:true});
  for(const [d,es] of byDay)await fsp.appendFile(path.join(dir,'events',d+'.jsonl'),es.map(e=>JSON.stringify(e)).join('\n')+'\n','utf8')}
 // Per-minute levelsInside log (issue #713): written only when the worker publishes zones[].levelsInside
 // (ENGINE18_ZONE_LEVELS_INSIDE=YES on the worker). One line per new asOfMs; Engines 3/4 replay it later.
 const li=levelsInsideRecord(file);
 if(li){await fsp.mkdir(path.join(dir,'levels-inside'),{recursive:true});
  await fsp.appendFile(path.join(dir,'levels-inside',azDate(li.asOfMs)+'.jsonl'),JSON.stringify(li)+'\n','utf8')}
 for(const e of fresh)seen.add(e.eventId);
 if(seen.size>20000){const keep=[...seen].slice(-5000);seen.clear();for(const k of keep)seen.add(k)}
 return fresh;
}
export async function loadSeenEventIds(dir,{nowMs=Date.now()}={}){
 const seen=new Set();
 for(const d of [azDate(nowMs-86400e3),azDate(nowMs)]){try{for(const l of (await fsp.readFile(path.join(dir,'events',d+'.jsonl'),'utf8')).split('\n')){
  if(!l)continue;try{const e=JSON.parse(l);if(e.eventId)seen.add(e.eventId)}catch{}}}catch{}}
 return seen;
}
export async function pruneZoneFeed(dir,{keepDays=120,nowMs=Date.now()}={}){
 const cutoff=azDate(nowMs-keepDays*86400e3);let n=0;
 for(const sub of ['events','levels-inside']){let names=[];try{names=await fsp.readdir(path.join(dir,sub))}catch{continue}
  for(const f of names){const d=f.replace(/\.jsonl$/,'');if(DATE_RE.test(d)&&d<cutoff){await fsp.unlink(path.join(dir,sub,f));n++}}}
 return n;
}
// Compact per-minute record of zones[].levelsInside (null when the worker does not publish it).
export function levelsInsideRecord(file){
 const zs=arr(file?.zones).filter(z=>Array.isArray(z?.levelsInside));
 if(!zs.length||!Number.isFinite(file?.asOfMs))return null;
 return {schema:'engine18.levelsInsideLog.v1',asOfMs:file.asOfMs,price:file.price??null,
  zones:zs.map(z=>({zoneId:z.zoneId,approachSide:z.approachSide??null,levelsInside:z.levelsInside}))};
}

// Pushover for siren events, reusing the existing alert env (same names as logic/alerts/instantTriggerPushover.js).
const envFirst=(env,...k)=>{for(const n of k){const v=env[n];if(typeof v==='string'&&v.trim())return v.trim()}return null};
export function pushoverConfig(env=process.env){
 const token=envFirst(env,'PUSHOVER_TOKEN','PUSHOVER_APP_TOKEN','ENGINE13_PUSHOVER_TOKEN');
 const user=envFirst(env,'PUSHOVER_USER','PUSHOVER_USER_KEY','ENGINE13_PUSHOVER_USER','ENGINE13_PUSHOVER_USER_KEY');
 return {enabled:env.ENGINE18_SIREN_PUSH_ENABLED==='YES',configured:!!(token&&user),token,user,device:envFirst(env,'PUSHOVER_DEVICE','ENGINE13_PUSHOVER_DEVICE')};
}
export function sirenMessage(e){
 const t=new Date(e.barCloseMs-7*3600e3).toISOString().slice(11,16);
 if(e.type==='ZONE_EXIT')return {title:`${e.shadow?'SHADOW ':''}Engine 18 ⚪ ZONE EXIT ${e.exitType==='REJECTED'?'(rejected)':'(through)'} ${e.level==='BOTTOM'?'below':'above'}`,
  message:`${e.zoneId} left at ${e.exitPrice??e.price} · 1m confirm ${t} AZ · confirmation only (Engine 6 keeps permission)`};
 const kind=e.type.startsWith('APLUSPLUS')?'🔴🔴 A++':/_GO_/.test(e.type)?'🔴 GO':/_FORMING_/.test(e.type)?'🟡 FORMING':'⚪ CANCELLED';
 const side=/_LONG$/.test(e.type)?'LONG':'SHORT';
 const path=e.path==='MIDLINE_REJECTION'?' · midline rejection':'';
 return {title:`${e.shadow?'SHADOW ':''}Engine 18 siren ${kind} ${side}${path}`,message:`${e.zoneId} ${e.level} ${e.price} · bar close ${t} AZ · confirmation only (Engine 6 keeps permission)`};
}
// Only fresh events are pushed: a worker restart replays history and re-emits old events (owner saw 10:55/11:00 alerts at 12:36).
export const PUSH_MAX_AGE_MS=10*60e3;
export async function pushSirens(events,{env=process.env,fetchImpl=globalThis.fetch,sent=new Set(),log=console.log,nowMs=Date.now(),maxAgeMs=PUSH_MAX_AGE_MS}={}){
 const cfg=pushoverConfig(env);if(!cfg.enabled||!cfg.configured)return {sent:0,reason:!cfg.enabled?'PUSH_FLAG_OFF':'MISSING_PUSHOVER_ENV'};
 let n=0;
 // Owner (Dec 3): phone alerts only for sirens AT his SMZ zones; ZONE_EXIT (price already outside) stays in the feed only.
 for(const e of events){if(!SIREN_RE.test(e.type||'')||/CANCELLED/.test(e.type)||sent.has(e.eventId))continue;sent.add(e.eventId);
  if(!(Number.isFinite(e.barCloseMs)&&nowMs-e.barCloseMs<=maxAgeMs)){log(`[engine18-siren-push] skipped stale ${e.type} ${e.eventId}`);continue}
  try{const {title,message}=sirenMessage(e);
   const body=new URLSearchParams({token:cfg.token,user:cfg.user,title,message,priority:/GO|APLUSPLUS/.test(e.type)?'1':'0',...(cfg.device?{device:cfg.device}:{})});
   const r=await fetchImpl('https://api.pushover.net/1/messages.json',{method:'POST',body});if(!r.ok)throw Error('HTTP '+r.status);n++}
  catch(err){log('[engine18-siren-push] error: '+String(err?.message||err).slice(0,120))}} // never logs the token
 return {sent:n};
}

// ---------- snapshot side ----------
export function readLatestZoneFeed(dir){try{return JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'))}catch{return null}}
export function readVisitMap(dir){try{return JSON.parse(fs.readFileSync(path.join(dir,'visit-map.json'),'utf8'))}catch{return {}}}
export function writeVisitMap(dir,map){try{fs.mkdirSync(dir,{recursive:true});const f=path.join(dir,'visit-map.json');fs.writeFileSync(f+'.tmp',JSON.stringify(map));fs.renameSync(f+'.tmp',f)}catch{}}

// The zone in process: the one price is inside, else the one with an active Engine 18 visit nearest to price,
// else the nearest within 30 pts. An Engine 3 v7 zone (low/high) wins when it matches an owner NEG zone.
export function pickZone(zones,{price=null,engine3Zone=null}={}){
 const zs=arr(zones);if(!zs.length)return null;
 if(engine3Zone&&Number.isFinite(engine3Zone.low)){const m=zs.find(z=>Math.abs(z.zone.low-engine3Zone.low)<=0.5&&Math.abs(z.zone.high-engine3Zone.high)<=0.5);if(m)return m}
 if(!Number.isFinite(price))return zs.find(z=>z.visit)||null;
 const inside=zs.find(z=>price>=z.zone.low&&price<=z.zone.high);if(inside)return inside;
 const d=z=>price<z.zone.low?z.zone.low-price:price-z.zone.high;
 const act=zs.filter(z=>z.visit).sort((a,b)=>d(a)-d(b))[0];if(act)return act;
 const near=[...zs].sort((a,b)=>d(a)-d(b))[0];return d(near)<=30?near:null;
}
const lvl3=l=>l?{price:l.price,tests:arr(l.e3?.tests),defendedCount:l.e3?.defendedCount??0,defender:l.e3?.defender??'NONE',
 state:l.e3?.state??'NONE',held:l.e3?.held??null,liquidity:l.liquidity??null,flow:arr(l.flow),beyond:l.beyond??null,
 e4:l.e4??null,...(l.e3?.band?{band:l.e3.band}:{})}:null;

// Engine 3 shape (engine18.zoneRead.v1). Fails closed: health.ok=false when the feed is missing or stale.
export function toZoneRead(file,{nowMs=Date.now(),price=null,engine3Zone=null,maxAgeMs=ZONE_FEED_MAX_AGE_MS}={}){
 const base={schema:ZONE_READ_SCHEMA,version:1,t:nowMs,guarantees:{confirmationOnly:true,noOrders:true,engine6KeepsPermission:true}};
 if(!file)return {...base,health:{ok:false,ageMs:null,reason:'NO_ZONE_FEED'},zone:null,midline:null,edges:null,nextLiquidityBeyond:null,siren:null,vote:null};
 const ageMs=nowMs-file.asOfMs;
 if(ageMs<0)return {...base,health:{ok:false,ageMs,reason:'FEED_IN_FUTURE'},zone:null,midline:null,edges:null,nextLiquidityBeyond:null,siren:null,vote:null};
 const z=pickZone(file.zones,{price:Number.isFinite(price)?price:file.price,engine3Zone});
 const stale=ageMs>maxAgeMs;
 if(!z)return {...base,health:{ok:!stale,ageMs,reason:stale?'STALE':'NO_ZONE_IN_PROCESS'},asOfMs:file.asOfMs,zone:null,midline:null,edges:null,nextLiquidityBeyond:null,siren:null,vote:null};
 const L=z.levels||{};
 const siren=z.siren?{...z.siren}:null;
 const vote=siren&&!stale?{source:'ENGINE18_SIREN',side:siren.side,stage:siren.stage,confirmationOnly:true}:{source:'ENGINE18_SIREN',side:'NONE',stage:'NONE',confirmationOnly:true};
 return {...base,asOfMs:file.asOfMs,health:{ok:!stale,ageMs,reason:stale?'STALE':'OK'},
  zone:{id:z.zoneId,low:z.zone.low,high:z.zone.high,midline:z.zone.midline},
  engine18Visit:z.visit??null,visitId:null,visitIdSource:'PENDING_ENGINE3_V7',
  midline:lvl3(L.MIDLINE),edges:{top:lvl3(L.TOP),bottom:lvl3(L.BOTTOM)},
  nextLiquidityBeyond:z.nextLiquidityBeyond??null,siren,lastSiren:z.lastSiren??null,vote,
  sizeClass:z.sizeClass??null,votes:{top:L.TOP?.vote??null,midline:L.MIDLINE?.vote??null,bottom:L.BOTTOM?.vote??null},
  inZone:file.inZone&&file.inZone.zoneId===z.zoneId?inZoneApi(file,{nowMs,maxAgeMs}):null,
  restingSize:null};
}

// After Engine 3 v7 runs: attach its visitId (same Engine 26 zone) and the Engine 22 A++ upgrade.
// visitId: Engine 4 v8 tracks visits with the same Engine 26 zone and the Engine 3 v7 visit rule (trackVisit), so its
// visitId is the one Engine 3 v7 and Engine 26 use. Engine 3 v7's own output is never read here (v7 consumer guard).
// Preferred: Engine 3 v7's neutral visit record confluence.context.visit (source "engine3.v7", published outside the
// engine3V7 record so the v7 consumer guard holds). Fallback: Engine 4 v8 (same trackVisit rule).
export function finishZoneRead(zr,{engine4V8=null,engine22WaveStrategy=null,nowMs=Date.now(),visit=null}={}){
 if(!zr||!zr.zone)return zr;
 const out={...zr};
 const ez=engine4V8?.zone;
 if(visit?.visitId&&visit.source==='engine3.v7'&&Number.isFinite(visit.zoneLow)&&Math.abs(visit.zoneLow-zr.zone.low)<=0.5&&Math.abs(visit.zoneHigh-zr.zone.high)<=0.5){out.visitId=visit.visitId;out.visitIdSource='ENGINE3_V7_NEUTRAL_VISIT'}
 else if(engine4V8?.visitId&&ez&&Math.abs(ez.low-zr.zone.low)<=0.5&&Math.abs(ez.high-zr.zone.high)<=0.5){out.visitId=engine4V8.visitId;out.visitIdSource='ENGINE26_VISIT_RULE_VIA_ENGINE4_V8'}
 else out.visitIdSource=ez?'ENGINE26_DIFFERENT_ZONE':'ENGINE26_VISIT_NOT_AVAILABLE';
 if(out.siren&&out.siren.stage==='GO'){
  const a=aPlusPlus(out,{engine22WaveStrategy,nowMs});out.siren={...out.siren,e22:a.e22};
  if(a.ok){out.siren.kind=`APLUSPLUS_${out.siren.side}`;out.siren.aPlusPlus=true;out.vote={...out.vote,stage:'APLUSPLUS'}}
 }
 return out;
}
export function aPlusPlus(zr,{engine22WaveStrategy=null,nowMs=Date.now()}={}){
 const s=zr.siren;const goMs=s?.goAtMs;
 const n=normalizeEngine22Submicro({engine22WaveStrategy,now:Number.isFinite(goMs)?Math.min(goMs,nowMs):nowMs});
 const we=n?.waveEnd;const buf=Math.max(0.15*(zr.zone.high-zr.zone.low),2);
 const e22={available:!!n?.available,phase:n?.phase??'UNKNOWN',wave:we?.wave??n?.wave??null,endPrice:we?.price??null,publishedAtMs:we?.publishTimeKnown?we.atMs:null,reason:n?.reason??null};
 if(!n?.available)return {ok:false,e22:{...e22,why:'ENGINE22_NOT_AVAILABLE'}};
 if(n.phase!=='CORRECTION')return {ok:false,e22:{...e22,why:'NOT_A_CORRECTIVE_WAVE'}};
 if(!we||!we.publishTimeKnown||!Number.isFinite(we.atMs))return {ok:false,e22:{...e22,why:'NO_PUBLISHED_WAVE_END'}};
 if(we.atMs>goMs)return {ok:false,e22:{...e22,why:'WAVE_END_PUBLISHED_AFTER_GO'}};
 if(!(we.price>=zr.zone.low-buf&&we.price<=zr.zone.high+buf))return {ok:false,e22:{...e22,why:'WAVE_END_NOT_AT_ZONE'}};
 return {ok:true,e22:{...e22,why:'GO_PLUS_SUBMICRO_WAVE_END_AT_ZONE'}};
}

// inZone (engine18.inZone.v1, Dec 3): the minute read for the zone visit in process. visitId = the Engine 26 visit id
// shared by Engine 3 v7 / Engine 4 v8 (visit-map.json, written by the snapshot). Minutes since `sinceMs`, at most `limit`
// (default 60, max 400); counters / tests / bars5 always cover the whole visit. Fails closed when stale.
export const IN_ZONE_DEFAULT_LIMIT=60,IN_ZONE_MAX_LIMIT=400;
export function inZoneApi(file,{nowMs=Date.now(),visitMap={},sinceMs=null,limit=IN_ZONE_DEFAULT_LIMIT,maxAgeMs=ZONE_FEED_MAX_AGE_MS}={}){
 const iz=file?.inZone;if(!iz)return null;
 const ageMs=nowMs-file.asOfMs;const health={ok:ageMs>=0&&ageMs<=maxAgeMs,ageMs,reason:ageMs<0?'FEED_IN_FUTURE':ageMs>maxAgeMs?'STALE':'OK'};
 const m=visitMap[iz.zoneId];const visitId=m&&(m.e18VisitId==null||m.e18VisitId===iz.engine18VisitId)?m.visitId:null;
 const lim=Math.min(Math.max(Number.isFinite(limit)?Math.floor(limit):IN_ZONE_DEFAULT_LIMIT,1),IN_ZONE_MAX_LIMIT);
 const minutes=arr(iz.minutes).filter(x=>!Number.isFinite(sinceMs)||x.t>sinceMs).slice(-lim);
 return {...iz,visitId,visitIdSource:visitId?(m.source??'ENGINE26_VISIT_RULE_VIA_ENGINE4_V8'):'PENDING_ENGINE26_VISIT',minutes,minutesReturned:minutes.length,
  asOfMs:file.asOfMs,ageMs,health,version:iz.version??1};
}

// Engine 4: cards + events since seq. visitId from visit-map.json (written by the snapshot after Engine 3 v7).
const LV4={MIDLINE:'MIDLINE',TOP:'UPPER_EDGE',BOTTOM:'LOWER_EDGE'};
export function zoneFeedApi(file,{sinceSeq=null,nowMs=Date.now(),visitMap={},maxAgeMs=ZONE_FEED_MAX_AGE_MS,sinceMs=null,limit=IN_ZONE_DEFAULT_LIMIT}={}){
 if(!file)return {schema:ZONE_FEED_API_SCHEMA,symbol:'ES',health:{ok:false,ageMs:null,reason:'NO_ZONE_FEED'},cards:[],events:[],seq:null,guarantees:{confirmationOnly:true}};
 const ageMs=nowMs-file.asOfMs;const health={ok:ageMs>=0&&ageMs<=maxAgeMs,ageMs,reason:ageMs<0?'FEED_IN_FUTURE':ageMs>maxAgeMs?'STALE':'OK'};
 const vid=(z)=>{const m=visitMap[z.zoneId];if(m&&(!z.visit||m.e18VisitId===z.visit.id||m.e18VisitId==null))return m.visitId;return null};
 const cards=[];
 for(const z of arr(file.zones)){if(!z.visit&&!(z.distancePts!=null&&z.distancePts<=30))continue;
  for(const k of ['TOP','MIDLINE','BOTTOM']){const l=z.levels?.[k];if(!l)continue;const fl=arr(l.flow);
   cards.push({zoneId:z.zoneId,visitId:vid(z),engine18VisitId:z.visit?.id??null,level:LV4[k],price:l.price,status:l.e4?.status??'UNTESTED',
    defendingSide:l.e4?.defendingSide??'NONE',weakBreak:!!l.e4?.weakBreak,flow:fl,restingSize:null,vote:l.vote??null,sizeClass:z.sizeClass??null,
    barCloseMs:l.e4?.barCloseMs??fl.at(-1)?.barCloseMs??null,asOfMs:file.asOfMs,health,guarantees:{confirmationOnly:true}})}}
 const since=Number.isFinite(sinceSeq)?sinceSeq:null;
 const events=arr(file.events).filter(e=>since==null||e.seq>since).map(e=>({...e,level:LV4[e.level]??e.level,
  visitId:vid(arr(file.zones).find(z=>z.zoneId===e.zoneId)||{zoneId:e.zoneId}),engine18VisitId:e.visitId??null}));
 return {schema:ZONE_FEED_API_SCHEMA,symbol:'ES',asOfMs:file.asOfMs,health,cards,events,seq:file.seq??null,contract:file.contract??null,
  inZone:inZoneApi(file,{nowMs,visitMap,sinceMs,limit,maxAgeMs}),
  levels:'UPPER_EDGE / MIDLINE / LOWER_EDGE',guarantees:{confirmationOnly:true,noOrders:true,engine6KeepsPermission:true}};
}
