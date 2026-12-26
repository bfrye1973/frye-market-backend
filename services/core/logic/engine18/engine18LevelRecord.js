// Engine 18 per-minute LEVEL RECORD (owner-approved Nov 30, 2026). Stored ON THE SERVER disk only, never in GitHub.
// Every minute (flag-gated: ENGINE18_LEVEL_RECORD_ENABLED=YES, default OFF) this collector reads the Engine 18 live
// worker snapshot (read-only GET, server-to-server) and appends ONE compact derived record per new snapshot minute:
// levels, states, votes, strengths and timestamps only. No raw ticks, no order book, no credentials.
// Purpose: Zone Lab / Engine 3 can score Engine 18 levels with no lookahead (each record = what was known then).
//
// File layout: <ENGINE18_LEVEL_RECORD_DIR | /var/data/replay/engine18/levels>/YYYY-MM-DD.jsonl
// Date key = the UTC date of the snapshot time `t` (unix seconds, bar close). Retention: keep 120 days (default).
// Failures are logged and swallowed: the collector never affects the rest of the backend.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {zoneHistoryEnabled,zoneHistoryDir,buildZoneHistoryRecords,appendZoneHistory,pruneZoneHistory,readRegistry} from './engine18ZoneHistory.js';
import {confluenceEnabled,confluenceDir,createConfluenceTracker,makeInputs,appendEvents,readEvents,pushConfluence} from './engine18Confluence.js';
import {zoneFeedEnabled,zoneFeedDir,zoneFeedFile,writeZoneFeed,loadSeenEventIds,pruneZoneFeed,pushSirens,pushoverConfig} from './engine18ZoneRead.js';

export const LEVEL_RECORD_SCHEMA='engine18.levelRecord.v1';
export const DEFAULT_LIVE_URL='https://frye-engine18-rithmic-test-probe.onrender.com/engine18/live';
export const DEFAULT_RECORD_DIR='/var/data/replay/engine18/levels';
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/;

export function recordDir(env=process.env){return env.ENGINE18_LEVEL_RECORD_DIR||DEFAULT_RECORD_DIR}
export const utcDate=t=>new Date(t*1000).toISOString().slice(0,10);
const num=x=>Number.isFinite(x)?x:null;
const arr=x=>Array.isArray(x)?x:[];

// Per-minute flow bar from the worker (#835). Strict: minute-aligned positive close t, provenance and
// quality kept (src, coverage, flowValid/flowInvalidReason, aggressorQty/inferredQty estimate split);
// flow arithmetic re-checked here, an inconsistent bar keeps its prices but its flow fields become null.
const SRC=new Set(['LIVE','HISTORY']),COV=new Set(['FULL','PARTIAL_START']);
const flowBar=b=>{
 if(!b||!Number.isSafeInteger(b.t)||b.t<=0||b.t%60!==0)return null;
 const v=num(b.v),buy=num(b.buyAtAsk),sell=num(b.sellAtBid),agg=num(b.aggressorQty),inf=num(b.inferredQty),unc=num(b.unclassified);
 let ok=b.flowValid===true,reason=ok?null:(typeof b.flowInvalidReason==='string'?b.flowInvalidReason.slice(0,40):'NOT_VALIDATED');
 if(ok&&(v==null||buy==null||sell==null||v<0||buy<0||sell<0||buy+sell>v||num(b.delta)!==buy-sell||(unc!=null&&(unc<0||unc>v))||[agg,inf].some(x=>x!=null&&x<0))){ok=false;reason='RECORDER_CHECK_FAILED'}
 return {t:b.t,o:num(b.o),h:num(b.h),l:num(b.l),c:num(b.c),v,src:SRC.has(b.src)?b.src:null,coverage:COV.has(b.coverage)?b.coverage:null,
  flowValid:ok,flowInvalidReason:reason,buyAtAsk:ok?buy:null,sellAtBid:ok?sell:null,delta:ok?buy-sell:null,unclassified:ok?unc:null,
  aggressorQty:ok?agg:null,inferredQty:ok?inf:null}};
// recentBars: completed minutes <= t only, sorted, deduped by t, at most 5.
const recentFlowBars=(list,t)=>{const m=new Map();for(const x of arr(list)){const fb=flowBar(x);if(fb&&fb.t<=t)m.set(fb.t,fb)}
 return [...m.values()].sort((a,b)=>a.t-b.t).slice(-5)};

// Compact derived record from a /engine18/live response {status, snapshot, health}.
export function compactRecord(resp,{recordedAt=Math.floor(Date.now()/1000)}={}){
 const s=resp?.snapshot;if(!s||!Number.isSafeInteger(s.t))return null;
 const h=resp.health||{};
 return {schema:LEVEL_RECORD_SCHEMA,t:s.t,time:s.time??null,recordedAt,price:num(s.price),
  contract:h.contract??s.contract??null,liveSchema:s.schema??null,
  breakRule:s.rules?.breakRule??null,
  lines:arr(s.lines).map(l=>({id:l.id,side:l.side,homeSide:l.homeSide??null,price:l.price,state:l.state??null,
   vote:l.vote??null,warnings:arr(l.voteWarnings),strength:num(l.strength),strengthExOwnerZone:num(l.strengthExOwnerZone),
   sources:arr(l.sources),independentSourceTypes:arr(l.independentSourceTypes),underTest:!!l.underTest,
   firstSeenT:num(l.firstSeenT),lastProofT:num(l.lastProofT),sweepsCounted:num(l.sweepsCounted),pokes:num(l.pokes),
   distancePts:num(l.distancePts),insideOwnerZones:arr(l.insideOwnerZones),
   break5At:num(l.voteEvidence?.break5At),defenseFailingAt:num(l.voteEvidence?.defenseFailingAt)})),
  watched:arr(s.watchedLevels).map(w=>({id:w.id,price:w.price,side:w.side,source:w.source??null,state:w.state??null,
   vote:w.vote??null,warnings:arr(w.voteWarnings),sweepCount:num(w.sweepCount),pokeCount:num(w.pokeCount),
   sweepExtreme:num(w.sweepExtreme),distancePts:num(w.distancePts),
   lastSweep:(()=>{const x=arr(w.sweeps).at(-1);return x?{classification:x.classification??null,penetratedAt:x.penetratedAt??null,
    resolvedAt:x.resolvedAt??null,extreme:num(x.extreme),penetrationPts:num(x.penetrationPts)}:null})(),
   break5At:num(w.voteEvidence?.break5At),defenseFailingAt:num(w.voteEvidence?.defenseFailingAt)})),
  currentRead:s.currentRead?{tone:s.currentRead.tone??null,type:s.currentRead.type??null}:null,
  profile:s.profile?{poc:num(s.profile.poc),vah:num(s.profile.vah),val:num(s.profile.val)}:null,
  // Per-minute aggressor flow (Dec 13, Engine 29 ask). bar = the completed minute closing at t (null if the
  // worker does not publish it yet); recentBars = last completed minutes for gap fill. Consumers dedupe by contract + t across
  // overlapping records and use recordedAt as the time the evidence became available (gap fill is not a retroactive live signal).
  // Primary bar must be the minute closing exactly at t (no future / mismatched bar is ever stored).
  bar:(()=>{const fb=flowBar(s.bar);return fb&&fb.t===s.t?fb:null})(),recentBars:recentFlowBars(s.recentBars,s.t),
  health:{status:resp.status??null,phase:h.phase??null,connected:h.connected??null,reconnects:num(h.reconnects),
   lastTradeAt:h.lastTradeAt??null}};
}

export async function appendRecord(dir,rec){
 await fsp.mkdir(dir,{recursive:true});
 await fsp.appendFile(path.join(dir,utcDate(rec.t)+'.jsonl'),JSON.stringify(rec)+'\n','utf8');
}

export async function pruneRecords(dir,{keepDays=120,now=Date.now()}={}){
 let names=[];try{names=await fsp.readdir(dir)}catch{return 0}
 const cutoff=new Date(now-keepDays*86400e3).toISOString().slice(0,10);let n=0;
 for(const f of names){const d=f.replace(/\.jsonl$/,'');if(DATE_RE.test(d)&&f.endsWith('.jsonl')&&d<cutoff){await fsp.unlink(path.join(dir,f));n++}}
 return n;
}

// Read records by UTC date, or by a [from,to] unix-second range (max 7 days). Returns {records, files}.
export async function readRecords(dir,{date=null,from=null,to=null,limit=20000}={}){
 let days=[];
 if(date){if(!DATE_RE.test(date))throw Error('date must be YYYY-MM-DD');days=[date]}
 else{
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||to<from)throw Error('from/to (unix seconds) required, to>=from');
  if(to-from>7*86400)throw Error('range max 7 days');
  for(let d=utcDate(from);d<=utcDate(to);d=utcDate(Date.parse(d+'T00:00:00Z')/1000+86400))days.push(d);
 }
 const out=[];const files=[];
 for(const d of days){const f=path.join(dir,d+'.jsonl');if(!fs.existsSync(f))continue;files.push(d+'.jsonl');
  for(const line of (await fsp.readFile(f,'utf8')).split('\n')){if(!line)continue;let r;try{r=JSON.parse(line)}catch{continue}
   if(from!=null&&(r.t<from||r.t>to))continue;out.push(r);if(out.length>=limit)return {records:out,files,truncated:true}}}
 return {records:out,files,truncated:false};
}

// Collector. Returns {stop, tickOnce, status}. Never throws into the caller.
export function startLevelRecorder({env=process.env,fetchImpl=globalThis.fetch,everyMs=60000,log=console.log,now=()=>Date.now(),...opts}={}){
 const status={enabled:env.ENGINE18_LEVEL_RECORD_ENABLED==='YES',dir:recordDir(env),url:env.ENGINE18_LIVE_URL||DEFAULT_LIVE_URL,
  written:0,skippedSame:0,errors:0,lastT:null,lastError:null,lastPruneDay:null,
  zoneFeed:{enabled:zoneFeedEnabled(env),dir:zoneFeedDir(env),written:0,events:0,lastAsOfMs:null,lastError:null,
   push:(()=>{const c=pushoverConfig(env);return {enabled:c.enabled,configured:c.configured,sent:0,lastReason:null}})()}};
 if(!status.enabled&&!status.zoneFeed.enabled){return {stop(){},tickOnce:async()=>null,status:()=>({...status})}}
 // Zone history for Engine 1 (Dec 4): one record per zone (+/-150 pts) per closed 10m bar. Its own try/catch.
 const zh={enabled:zoneHistoryEnabled(env),dir:zoneHistoryDir(env),written:0,lastBucket:null,lastMs:null,lastError:null,lastPruneDay:null};status.zoneHistory=zh;
 async function zoneHistoryTick(file){
  if(!zh.enabled||!file)return;
  try{const bucket=Math.floor(file.asOfMs/600e3);if(zh.lastBucket===null){zh.lastBucket=bucket;zh.lastMs=file.asOfMs;return}
   if(bucket===zh.lastBucket)return;
   const recs=buildZoneHistoryRecords(file,{prevMs:zh.lastMs,registry:readRegistry()});
   await appendZoneHistory(zh.dir,recs);zh.written+=recs.length;zh.lastBucket=bucket;zh.lastMs=file.asOfMs;zh.lastError=null;
   const day=new Date(now()).toISOString().slice(0,10);if(zh.lastPruneDay!==day){zh.lastPruneDay=day;await pruneZoneHistory(zh.dir,{nowMs:now()})}
  }catch(e){zh.lastError=String(e?.message||e).slice(0,160);log('[engine18-zone-history] error: '+zh.lastError)}
 }
 // Zone feed (Dec 3): same poll, separate flag. Its failures never affect the level record and vice versa.
 let seen=null;const sent=new Set();
 async function zoneFeedTick(resp){
  const zs=status.zoneFeed;if(!zs.enabled)return;
  try{
   if(!seen){seen=await loadSeenEventIds(zs.dir,{nowMs:now()});for(const k of seen)sent.add(k)} // no re-push after restart
   const file=zoneFeedFile(resp,{recordedAtMs:now()});if(!file){zs.lastError='NO_ZONE_FEED_IN_SNAPSHOT';return}
   if(file.asOfMs===zs.lastAsOfMs)return;
   const fresh=await writeZoneFeed(zs.dir,file,{seen});zs.written++;zs.events+=fresh.length;zs.lastAsOfMs=file.asOfMs;zs.lastError=null;
   if(fresh.length){const r=await pushSirens(fresh,{env,fetchImpl,sent,log});zs.push.sent+=r.sent||0;zs.push.lastReason=r.reason??null}
   await zoneHistoryTick(file);
   const day=new Date(now()).toISOString().slice(0,10);if(zs.lastPruneDay!==day){zs.lastPruneDay=day;await pruneZoneFeed(zs.dir,{nowMs:now()})}
  }catch(e){zs.lastError=String(e?.message||e).slice(0,160);log('[engine18-zone-feed] error: '+zs.lastError)}
 }
 const keepDays=Number(env.ENGINE18_LEVEL_RECORD_KEEP_DAYS)||120;
 // Confluence scorecard (Dec 3): clusters of Engine 18 lines + Engine 22 fibs/levels + owner SMZ zones + profile.
 status.confluence={enabled:confluenceEnabled(env),dir:confluenceDir(env),formed:0,resolved:0,lastError:null};
 let conf=null;const confSent=new Set();const confInputs=makeInputs({env,fetchImpl,now,log,fetchBars:opts.fetchBars??(async(a)=>(await import('../../providers/futuresOhlcProvider.js')).fetchFuturesBars(a))});
 async function confluenceTick(rec){
  const cs=status.confluence;if(!cs.enabled)return;
  try{
   if(!conf){conf=createConfluenceTracker();const old=readEvents(cs.dir,{nowMs:now()});conf.restore(old);for(const e of old)confSent.add(`${e.id}|${e.kind}`)}
   const evs=conf.onRecord(rec,await confInputs.get(rec.price));
   await appendEvents(cs.dir,evs);
   if(evs.length){const r=await pushConfluence(evs,{env,fetchImpl,sent:confSent,log,nowMs:now()});cs.pushed=(cs.pushed||0)+(r.sent||0);cs.pushReason=r.reason??null}cs.formed+=evs.filter(e=>e.kind==='FORMED').length;cs.resolved+=evs.filter(e=>e.kind==='RESOLVED').length;cs.lastError=null;
  }catch(e){cs.lastError=String(e?.message||e).slice(0,160);log('[engine18-confluence] error: '+cs.lastError)}
 }
 async function tickOnce(){
  try{
   const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),20000);
   let resp;try{const r=await fetchImpl(status.url,{signal:ctl.signal,headers:{accept:'application/json'}});
    if(!r.ok)throw Error('HTTP '+r.status);resp=await r.json()}finally{clearTimeout(to)}
   await zoneFeedTick(resp);
   if(!status.enabled)return null;
   const rec=compactRecord(resp,{recordedAt:Math.floor(now()/1000)});
   if(!rec){status.skippedSame++;return null}
   if(rec.t===status.lastT){status.skippedSame++;return null}
   await appendRecord(status.dir,rec);status.written++;status.lastT=rec.t;
   await confluenceTick(rec);
   const day=new Date(now()).toISOString().slice(0,10);
   if(status.lastPruneDay!==day){status.lastPruneDay=day;await pruneRecords(status.dir,{keepDays,now:now()})}
   return rec;
  }catch(e){status.errors++;status.lastError=String(e?.message||e).slice(0,160);
   if(status.errors<=3||status.errors%60===0)log('[engine18-level-record] error: '+status.lastError);return null}
 }
 const timer=setInterval(tickOnce,everyMs);timer.unref?.();
 log('[engine18-level-record] enabled level='+status.enabled+' zoneFeed='+status.zoneFeed.enabled);
 setTimeout(tickOnce,5000).unref?.();
 return {stop(){clearInterval(timer)},tickOnce,status:()=>({...status})};
}
