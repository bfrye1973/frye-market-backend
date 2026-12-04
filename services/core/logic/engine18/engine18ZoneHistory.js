// Engine 18 ZONE HISTORY for Engine 1 (owner GO Dec 4; Engine 1 Manager request (a) + (b)).
// Every closed 10m bar, one record per owner NEG zone within +/-150 pts of price, from the Engine 18 zone feed:
// in-zone volume profile (current session, 1-pt bins, zone +/- max(15% width, 2) buffer, POC, edge drop-off),
// closed 5m/10m candle turns since the last record, zone events since the last record, size class, votes, e3/e4 status,
// and the inZone counters when price is in that zone. Point-in-time: a record only holds what was known at its close.
// Stable IDs: price-based zoneId plus stableId from Engine 1's registry (services/core/data/engine1-zone-registry.json)
// when it exists. Server disk only (derived; no raw licensed data on GitHub): /var/data/replay/engine18/zones/<CME date>.jsonl
// (b) Rolling 5-day profile: the last record of each of the last 5 CME sessions for the zone, bins summed.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ZONE_HISTORY_SCHEMA='engine18.zoneHistory.v1';
export const DEFAULT_ZONE_HISTORY_DIR='/var/data/replay/engine18/zones';
const DATA_DIR=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../data');
const r2=x=>Math.round(x*100)/100;
export function zoneHistoryDir(env=process.env){return env.ENGINE18_ZONE_HISTORY_DIR||DEFAULT_ZONE_HISTORY_DIR}
export function zoneHistoryEnabled(env=process.env){return env.ENGINE18_ZONE_HISTORY_ENABLED!=='NO'}
export function cmeSessionDate(ms){const az=new Date(ms-7*3600e3);if(az.getUTCHours()>=15)az.setUTCDate(az.getUTCDate()+1);return az.toISOString().slice(0,10)}

// Engine 1 registry (format owned by Engine 1; read tolerantly): {zones:[{stableId, zoneId?, low|lo, high|hi}]}
export function readRegistry(dataDir=DATA_DIR){try{return JSON.parse(fs.readFileSync(path.join(dataDir,'engine1-zone-registry.json'),'utf8'))}catch{return null}}
export function stableIdFor(reg,z){
 for(const e of Array.isArray(reg?.zones)?reg.zones:[]){
  if(e.zoneId&&e.zoneId===z.zoneId)return e.stableId??null;
  const lo=e.low??e.lo,hi=e.high??e.hi;if(Number.isFinite(lo)&&Number.isFinite(hi)&&Math.abs(lo-z.lo)<=0.25&&Math.abs(hi-z.hi)<=0.25)return e.stableId??null}
 return null;
}

export function buildZoneHistoryRecords(file,{prevMs=null,windowPts=150,registry=null}={}){
 const out=[];if(!file||!Number.isFinite(file.asOfMs))return out;const price=file.price;const t=file.asOfMs;
 const profiles=new Map((file.zoneProfiles||[]).map(p=>[p.zoneId,p]));
 for(const z of file.zones||[]){const lo=z.zone?.low,hi=z.zone?.high,mid=z.zone?.midline;if(!Number.isFinite(mid))continue;
  if(Number.isFinite(price)&&Math.abs(mid-price)>windowPts)continue;
  const since=x=>Number.isFinite(x)&&(prevMs==null||x>prevMs)&&x<=t;
  const L=z.levels||{};const lv=k=>L[k]?{price:L[k].price,vote:L[k].vote??null,e3:L[k].e3?.state??null,e4:L[k].e4?.status??null}:null;
  const p=profiles.get(z.zoneId)||null;const iz=file.inZone&&file.inZone.zoneId===z.zoneId?file.inZone:null;
  out.push({schema:ZONE_HISTORY_SCHEMA,t,sessionDate:cmeSessionDate(t),contract:file.contract??p?.contract??null,
   zoneId:z.zoneId,stableId:stableIdFor(registry,{zoneId:z.zoneId,lo,hi}),lo,hi,mid,bufferPts:z.bufferPts??p?.bufferPts??null,
   price:Number.isFinite(price)?price:null,distancePts:Number.isFinite(price)?r2(price-mid):null,
   sizeClass:z.sizeClass??null,levels:{TOP:lv('TOP'),MIDLINE:lv('MIDLINE'),BOTTOM:lv('BOTTOM')},
   visit:z.visit?{id:z.visit.id,approachSide:z.visit.approachSide,startedAtMs:z.visit.startedAtMs}:null,
   profile:p?{bins:p.bins,poc:p.poc,pocVsMidPts:p.pocVsMidPts,dropOff:p.dropOff,totalVol:p.totalVol,buyPct:p.buyPct,approxShare:p.approxShare,session:'current'}:null,
   turns:(z.turns||[]).filter(x=>since(x.closeMs)),
   events:(file.events||[]).filter(e=>e.zoneId===z.zoneId&&since(e.barCloseMs)).map(({siren,...e})=>e),
   inZone:iz?{counters:iz.counters??null,currentHolder:iz.currentHolder??null,tag:iz.tag??null,tests:(iz.tests||[]).filter(x=>since(x.endMs))}:null});
 }
 return out;
}

export async function appendZoneHistory(dir,recs){
 if(!recs.length)return;await fsp.mkdir(dir,{recursive:true});
 const by=new Map();for(const r of recs)by.set(r.sessionDate,(by.get(r.sessionDate)||'')+JSON.stringify(r)+'\n');
 for(const [d,s] of by)await fsp.appendFile(path.join(dir,d+'.jsonl'),s,'utf8');
}
export function listSessions(dir){try{return fs.readdirSync(dir).filter(f=>/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).map(f=>f.slice(0,10)).sort()}catch{return []}}
export function readZoneHistory(dir,{from=null,to=null,zoneId=null,stableId=null,limit=5000}={}){
 const out=[];
 for(const d of listSessions(dir)){if(from&&d<from)continue;if(to&&d>to)continue;
  for(const line of fs.readFileSync(path.join(dir,d+'.jsonl'),'utf8').split('\n')){if(!line)continue;let r;try{r=JSON.parse(line)}catch{continue}
   if(r.schema!==ZONE_HISTORY_SCHEMA)continue;if(stableId?r.stableId!==stableId:zoneId&&r.zoneId!==zoneId)continue;out.push(r)}}
 return out.slice(-limit);
}
export async function pruneZoneHistory(dir,{keepDays=365,nowMs=Date.now()}={}){
 const cut=new Date(nowMs-keepDays*86400e3).toISOString().slice(0,10);
 for(const d of listSessions(dir))if(d<cut)await fsp.rm(path.join(dir,d+'.jsonl'),{force:true});
}

// (b) rolling N-session profile from the last record of each session.
export function rollingProfile(records,{sessions=5,dropFrac=0.3}={}){
 const lastBySess=new Map();for(const r of records)if(r.profile?.bins?.length)lastBySess.set(r.sessionDate,r);
 const used=[...lastBySess.keys()].sort().slice(-sessions);if(!used.length)return null;
 const m=new Map();for(const d of used)for(const b of lastBySess.get(d).profile.bins){const x=m.get(b.p)||{p:b.p,v:0,b:0,s:0};x.v+=b.v;x.b+=b.b;x.s+=b.s;m.set(b.p,x)}
 const bins=[...m.values()].sort((a,b)=>a.p-b.p);const ref=lastBySess.get(used.at(-1));
 const inZ=bins.filter(b=>b.p>=ref.lo-1e-9&&b.p<=ref.hi+1e-9);let poc=null;for(const b of inZ)if(!poc||b.v>poc.v)poc=b;
 const drop=dir=>{if(!poc)return null;const xs=inZ.filter(b=>dir>0?b.p>poc.p:b.p<poc.p).sort((a,b)=>dir>0?a.p-b.p:b.p-a.p);const f=xs.find(b=>b.v<dropFrac*poc.v);return f?f.p:null};
 const tv=inZ.reduce((a,b)=>a+b.v,0),tb=inZ.reduce((a,b)=>a+b.b,0),ts=inZ.reduce((a,b)=>a+b.s,0);
 return {sessions:used,zoneId:ref.zoneId,stableId:ref.stableId??null,lo:ref.lo,hi:ref.hi,mid:ref.mid,bins,poc:poc?.p??null,
  pocVsMidPts:poc?r2(poc.p-ref.mid):null,dropOff:{top:drop(1),bottom:drop(-1)},totalVol:tv,buyPct:tb+ts?Math.round(tb/(tb+ts)*100):null,
  note:sessions>used.length?`only ${used.length} of ${sessions} sessions recorded so far`:null};
}

export function zoneHistoryApi(dir,{zoneId=null,stableId=null,from=null,to=null,limit=2000}={}){
 if(!zoneId&&!stableId){ // index: latest record per zone
  const recent=readZoneHistory(dir,{from:listSessions(dir).slice(-1)[0]??null});const last=new Map();for(const r of recent)last.set(r.zoneId,r);
  return {schema:ZONE_HISTORY_SCHEMA,sessions:listSessions(dir),zones:[...last.values()].map(r=>({zoneId:r.zoneId,stableId:r.stableId,lo:r.lo,hi:r.hi,mid:r.mid,t:r.t,poc:r.profile?.poc??null}))};
 }
 const recs=readZoneHistory(dir,{from,to,zoneId,stableId,limit});
 const all=readZoneHistory(dir,{zoneId,stableId,limit:20000});
 return {schema:ZONE_HISTORY_SCHEMA,zoneId,stableId,records:recs,profile5d:rollingProfile(all,{sessions:5}),
  rules:{cadence:'one record per zone per closed 10m bar; zones within +/-150 pts of price',profile:'current session, 1-pt bins, zone +/- max(15% width, 2); drop-off = first price toward each edge below 30% of the in-zone POC volume',
   turns:'closed 5m/10m only: WICK_REJECTION, MIDLINE_TEST (held), BODY_CLOSE_BEYOND_TOP/BOTTOM',ids:'zoneId = price-based; stableId from the Engine 1 registry when present',
   note:'Derived research data; confirmation only; resting order size not available until the order book is approved'}};
}
