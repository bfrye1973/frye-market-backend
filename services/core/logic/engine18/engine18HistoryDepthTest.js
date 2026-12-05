// Engine 18 — bounded, read-only Rithmic HISTORY depth test (owner GO Dec 4, Engine 1 request).
// Question: how far back does the Rithmic history plant serve ES bars with real volume (1-minute and 1-hour)?
// Runs ONCE, only when ENGINE18_HISTORY_DEPTH_TEST=YES AND Globex is closed (so it never runs next to the live ticker
// session: one market-data session at a time). One sequential history-plant login per probe, small windows, a pause
// between probes. Output = a SUMMARY only (bars, total volume, first/last bar time per probe): no raw bars are kept,
// logged or written. R Trader Pro must be closed (owner confirms before the switch is turned on).
// Afterward the owner/Claude sets ENGINE18_HISTORY_DEPTH_TEST=NO. RITHMIC_PAPER_CONNECT_ENABLED /
// RITHMIC_PAPER_HISTORY_ENABLED are NOT changed: they are overridden in-process for each probe only (like warm start).
import {runPaperHistoryReplay} from './engine18RithmicPaperHistoryReplay.js';

const D=(iso,h=15)=>Math.floor(Date.parse(iso+'T00:00:00Z')/1000)+h*3600; // 15:00 UTC = 08:00 AZ, mid-RTH
// [contract, date (a Wednesday when that contract was front month), bar, period, minutes]
export const DEPTH_PROBES=Object.freeze([
 ['ESZ6','2026-11-18','MINUTE',1,60],['ESZ6','2026-10-14','MINUTE',1,60],['ESZ6','2026-09-16','MINUTE',1,60],
 ['ESU6','2026-08-12','MINUTE',1,60],['ESU6','2026-06-24','MINUTE',1,60],['ESM6','2026-04-15','MINUTE',1,60],
 ['ESH6','2026-01-14','MINUTE',1,60],['ESZ5','2025-11-12','MINUTE',1,60],['ESZ4','2024-11-13','MINUTE',1,60],
 ['ESZ3','2023-11-15','MINUTE',1,60],['ESZ2','2022-11-16','MINUTE',1,60],['ESZ0','2020-11-18','MINUTE',1,60],
 ['ESZ6','2026-09-16','MINUTE',60,24*60],['ESZ5','2025-11-12','MINUTE',60,24*60],['ESZ3','2023-11-15','MINUTE',60,24*60],['ESZ0','2020-11-18','MINUTE',60,24*60],
]);

export async function runHistoryDepthTest({env=process.env,probes=DEPTH_PROBES,replay=runPaperHistoryReplay,sleep=ms=>new Promise(r=>setTimeout(r,ms)),pauseMs=4000,onLog=()=>{}}={}){
 const out={schema:'engine18.historyDepthTest.v1',readOnly:true,trading:false,recording:false,startedAt:new Date().toISOString(),probes:[]};
 for(const [symbol,date,bar,period,minutes] of probes){
  const start=D(date,period===60?0:15),end=start+minutes*60;
  const row={symbol,date,bar:period===60?'1h':'1m',window:{start:new Date(start*1000).toISOString(),end:new Date(end*1000).toISOString()}};
  try{
   const r=await replay({env:{...env,RITHMIC_PAPER_CONNECT_ENABLED:'YES',RITHMIC_PAPER_HISTORY_ENABLED:'YES',RITHMIC_PAPER_SYMBOL:symbol,
    RITHMIC_PAPER_HISTORY_BAR:bar,RITHMIC_PAPER_HISTORY_PERIOD:String(period),RITHMIC_PAPER_HISTORY_START:String(start),RITHMIC_PAPER_HISTORY_END:String(end)},timeoutMs:60000});
   const ms=Array.isArray(r.minutes)?r.minutes:[];
   row.stopReason=r.stopReason;row.loginRpCode=r.loginRpCode;row.replayRpCode=r.replayRpCode;row.bars=r.barsReceived;
   row.totalVolume=ms.reduce((a,m)=>a+(m.v||0),0);row.firstBar=ms[0]?new Date(ms[0].t*1000).toISOString():null;row.lastBar=ms.at(-1)?new Date(ms.at(-1).t*1000).toISOString():null;
   row.realVolume=row.totalVolume>0;
  }catch(e){row.stopReason='ERROR';row.error=String(e?.message||e).slice(0,160)}
  out.probes.push(row);onLog(`[engine18-history-depth] ${symbol} ${date} ${row.bar}: ${row.stopReason} bars=${row.bars??0} vol=${row.totalVolume??0}`);
  if(row.stopReason==='LOGIN_REJECTED'||row.stopReason==='FORCED_LOGOUT')break; // never hammer the gateway
  await sleep(pauseMs);
 }
 const ok=(b)=>out.probes.filter(p=>p.bar===b&&p.realVolume).map(p=>p.date).sort();
 out.earliestWithVolume={'1m':ok('1m')[0]??null,'1h':ok('1h')[0]??null};out.finishedAt=new Date().toISOString();
 return out;
}
