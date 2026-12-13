// Engine 18 — bounded, read-only Rithmic HISTORY PULL (owner GO Dec 13 2026: "do it now while market is closed").
// Downloads 1-minute ES bars WITH aggressor split (buy-at-ask / sell-at-bid) for one contract over a date range,
// in windows of <= 6 days (history plant cap 9,900 bars per request), one sequential login per window, a pause
// between windows. Runs only when ENGINE18_HISTORY_PULL=YES AND Globex is closed, and stops before the next
// window if Globex opens, so there is never a second market-data session next to the live one.
// Bars are kept IN MEMORY only, served to the owner key, and copied by the main backend to its server disk.
// Never logged, never written to the repo. R Trader Pro must be closed. Afterward set ENGINE18_HISTORY_PULL=NO.
import {runPaperHistoryReplay} from './engine18RithmicPaperHistoryReplay.js';

export const HISTORY_PULL_SCHEMA='engine18.historyPull.v1';
const DAY=86400,WIN=6*DAY;
const fin=x=>Number.isFinite(x)?x:null;
const utcDay=t=>new Date(t*1000).toISOString().slice(0,10);

export function pullConfig(env=process.env,nowMs=Date.now()){
 const symbol=String(env.ENGINE18_HISTORY_PULL_SYMBOL||'ESZ6');
 if(!/^ES[HMUZ]\d$/.test(symbol))throw Error('symbol must be an ES contract');
 const from=Math.floor(Date.parse((env.ENGINE18_HISTORY_PULL_FROM||'2026-09-14')+'T00:00:00Z')/1000);
 const toEnv=env.ENGINE18_HISTORY_PULL_TO?Math.floor(Date.parse(env.ENGINE18_HISTORY_PULL_TO+'T00:00:00Z')/1000):null;
 const to=Math.min(toEnv??Infinity,Math.floor(nowMs/1000/60)*60);
 if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||to<=from)throw Error('bad date range');
 if(to-from>120*DAY)throw Error('range over 120 days');
 return {symbol,from,to};
}

// Public bar: t = minute START (unix s, as minuteTable), tClose = t + 60.
export function pullBar(m){return {t:m.t,tClose:m.t+60,o:fin(m.o),h:fin(m.h),l:fin(m.l),c:fin(m.c),v:fin(m.v),
 buyAtAsk:fin(m.buyAtAsk),sellAtBid:fin(m.sellAtBid),trades:fin(m.trades)}}

export async function runHistoryPull({env=process.env,replay=runPaperHistoryReplay,isOpen=()=>false,now=Date.now,
 sleep=ms=>new Promise(r=>setTimeout(r,ms)),pauseMs=4000,timeoutMs=240000,onLog=()=>{},onProgress=()=>{}}={}){
 const cfg=pullConfig(env,now());
 const out={schema:HISTORY_PULL_SCHEMA,readOnly:true,trading:false,phase:'RUNNING',symbol:cfg.symbol,
  from:utcDay(cfg.from),to:new Date(cfg.to*1000).toISOString(),startedAt:new Date(now()).toISOString(),windows:[],days:{}};
 const seen=new Set();
 for(let s=cfg.from;s<cfg.to;s+=WIN){
  if(isOpen()){out.phase='STOPPED_MARKET_OPEN';break}
  const e=Math.min(s+WIN,cfg.to);
  const w={start:new Date(s*1000).toISOString(),end:new Date(e*1000).toISOString()};
  try{
   const r=await replay({env:{...env,RITHMIC_PAPER_CONNECT_ENABLED:'YES',RITHMIC_PAPER_HISTORY_ENABLED:'YES',RITHMIC_PAPER_SYMBOL:cfg.symbol,
    RITHMIC_PAPER_HISTORY_BAR:'MINUTE',RITHMIC_PAPER_HISTORY_PERIOD:'1',RITHMIC_PAPER_HISTORY_START:String(s),RITHMIC_PAPER_HISTORY_END:String(e),
    RITHMIC_PAPER_HISTORY_LEVEL:undefined},timeoutMs});
   w.stopReason=r.stopReason;w.bars=r.barsReceived??0;w.possiblyCapped=!!r.possiblyCapped;let n=0;
   for(const m of (Array.isArray(r.minutes)?r.minutes:[])){
    if(!Number.isSafeInteger(m?.t)||m.t<s||m.t+60>e||seen.has(m.t))continue; // complete minutes inside the window only
    seen.add(m.t);(out.days[utcDay(m.t)]??=[]).push(pullBar(m));n++}
   w.minutes=n;
  }catch(err){w.stopReason='ERROR';w.error=String(err?.message||err).slice(0,120)}
  out.windows.push(w);onLog(`[engine18-history-pull] ${cfg.symbol} ${w.start.slice(0,10)}..${w.end.slice(0,10)}: ${w.stopReason} minutes=${w.minutes??0}`);
  onProgress(out);
  if(['LOGIN_REJECTED','FORCED_LOGOUT'].includes(w.stopReason)){out.phase='STOPPED_'+w.stopReason;break} // never hammer
  await sleep(pauseMs);
 }
 for(const d of Object.keys(out.days))out.days[d].sort((a,b)=>a.t-b.t);
 if(out.phase==='RUNNING')out.phase='DONE';out.finishedAt=new Date(now()).toISOString();
 return out;
}

// Owner-only summary (no bars).
export function pullSummary(p){if(!p)return {phase:'NOT_RUN'};
 const {days,...rest}=p;return {...rest,days:Object.keys(days||{}).sort().map(d=>({date:d,minutes:days[d].length,
  volume:days[d].reduce((a,b)=>a+(b.v||0),0)}))}}
