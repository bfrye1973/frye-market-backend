// Engine 18 — one-time HISTORY IMPORT (owner GO Dec 13 2026). Copies the worker's in-memory Rithmic history pull
// (ESZ6 1-minute bars with buy-at-ask / sell-at-bid) to this server's disk, one JSONL file per UTC day:
//   /var/data/replay/engine18/history/<SYMBOL>/<YYYY-MM-DD>.jsonl
// Runs only with ENGINE18_HISTORY_IMPORT=YES and ENGINE18_OWNER_KEY (>= 24 chars) set. Polls the worker's owner-key
// summary every 2 minutes; copies each day once (re-copies a day only if the worker now has more minutes);
// stops when the pull is finished and every day is on disk. Server disk only: never the repo, never logged.
import fs from 'node:fs/promises';
import path from 'node:path';

export const HISTORY_SCHEMA='engine18.history.v1';
export const DEFAULT_HISTORY_DIR='/var/data/replay/engine18/history';
export const DEFAULT_PULL_URL='https://frye-engine18-rithmic-test-probe.onrender.com/engine18/history-pull';
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/,SYM_RE=/^ES[HMUZ]\d$/;
export const historyDir=(env=process.env)=>env.ENGINE18_HISTORY_DIR||DEFAULT_HISTORY_DIR;
const FINAL=p=>typeof p==='string'&&p!=='RUNNING'&&p!=='NOT_RUN';

async function countLines(f){try{const t=await fs.readFile(f,'utf8');return t.split('\n').filter(Boolean).length}catch{return 0}}

export async function importOnce({env=process.env,fetchImpl=globalThis.fetch,dir=historyDir(env),url=env.ENGINE18_HISTORY_PULL_URL||DEFAULT_PULL_URL}={}){
 const key=env.ENGINE18_OWNER_KEY;if(typeof key!=='string'||key.length<24)return {ok:false,reason:'NO_OWNER_KEY'};
 const get=async u=>{const r=await fetchImpl(u,{headers:{accept:'application/json','x-engine18-owner-key':key}});
  if(!r.ok)throw Error('worker HTTP '+r.status);return r.json()};
 const sum=await get(url);
 if(!SYM_RE.test(sum?.symbol||''))return {ok:false,reason:'NO_PULL',phase:sum?.phase??null};
 const symDir=path.join(dir,sum.symbol);await fs.mkdir(symDir,{recursive:true});
 let copied=0,skipped=0;const days=Array.isArray(sum.days)?sum.days:[];
 // While the pull runs, only copy days that can no longer change (all but the last one listed).
 const ready=FINAL(sum.phase)?days:days.slice(0,-1);
 for(const d of ready){if(!DATE_RE.test(d?.date||'')||!(d.minutes>0))continue;
  const f=path.join(symDir,d.date+'.jsonl');if(await countLines(f)>=d.minutes){skipped++;continue}
  const body=await get(url+'?date='+d.date);const ms=(Array.isArray(body?.minutes)?body.minutes:[]).filter(m=>Number.isSafeInteger(m?.t));
  if(!ms.length)continue;
  const tmp=f+'.tmp';await fs.writeFile(tmp,ms.map(m=>JSON.stringify(m)).join('\n')+'\n','utf8');await fs.rename(tmp,f);copied++}
 return {ok:true,phase:sum.phase,symbol:sum.symbol,days:days.length,copied,skipped,done:FINAL(sum.phase)&&copied+skipped>=days.filter(d=>d.minutes>0).length};
}

export function startHistoryImport({env=process.env,fetchImpl=globalThis.fetch,everyMs=120000,log=console.log}={}){
 const status={enabled:env.ENGINE18_HISTORY_IMPORT==='YES',dir:historyDir(env),runs:0,last:null,lastError:null,done:false};
 if(!status.enabled)return {status:()=>({...status})};
 let timer=null,busy=false;
 const tick=async()=>{if(busy||status.done)return;busy=true;status.runs++;
  try{const r=await importOnce({env,fetchImpl});status.last=r;status.lastError=null;
   if(r.copied)log(`[engine18-history-import] ${r.symbol} copied ${r.copied} day(s), phase ${r.phase}`);
   if(r.done){status.done=true;clearInterval(timer);log(`[engine18-history-import] done: ${r.days} day(s) on disk`)}}
  catch(e){status.lastError=String(e?.message||e).slice(0,120)}finally{busy=false}};
 timer=setInterval(tick,everyMs);timer.unref?.();setTimeout(tick,5000).unref?.();
 log('[engine18-history-import] enabled');
 return {status:()=>({...status}),stop:()=>clearInterval(timer)};
}

// Read API helpers (read-only).
export async function listHistory(dir){const out={};
 let syms=[];try{syms=(await fs.readdir(dir)).filter(s=>SYM_RE.test(s))}catch{return out}
 for(const s of syms){let f=[];try{f=await fs.readdir(path.join(dir,s))}catch{}
  out[s]=f.filter(x=>x.endsWith('.jsonl')).map(x=>x.slice(0,-6)).filter(d=>DATE_RE.test(d)).sort()}
 return out}
export async function readHistoryDay(dir,{symbol,date}){
 if(!SYM_RE.test(symbol||''))throw Error('symbol must be an ES contract, e.g. ESZ6');
 if(!DATE_RE.test(date||''))throw Error('date must be YYYY-MM-DD');
 let t='';try{t=await fs.readFile(path.join(dir,symbol,date+'.jsonl'),'utf8')}catch{return []}
 return t.split('\n').filter(Boolean).map(l=>JSON.parse(l))}
