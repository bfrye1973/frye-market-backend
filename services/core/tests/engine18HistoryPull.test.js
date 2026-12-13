import test from 'node:test';
import assert from 'node:assert/strict';
import {runHistoryPull,pullConfig,pullSummary,pullBar} from '../logic/engine18/engine18HistoryPull.js';

const D=iso=>Math.floor(Date.parse(iso+'T00:00:00Z')/1000);
// Synthetic replay: one minute every 6 hours inside the requested window (no licensed data).
const fakeReplay=(calls)=>async({env})=>{calls.push(env);const s=Number(env.RITHMIC_PAPER_HISTORY_START),e=Number(env.RITHMIC_PAPER_HISTORY_END);
 const minutes=[];for(let t=s;t+60<=e;t+=6*3600)minutes.push({t,o:1,h:2,l:0.5,c:1.5,v:10,buyAtAsk:6,sellAtBid:3,trades:4,delta:3,time:'x'});
 minutes.push({t:e-30,o:1,h:1,l:1,c:1,v:1,buyAtAsk:1,sellAtBid:0,trades:1}); // incomplete last minute: dropped
 return {stopReason:'REPLAY_COMPLETE',barsReceived:minutes.length,minutes}};

test('config: ESZ6 default, from Sept 14, never past now, bounded range, ES only',()=>{
 const now=Date.parse('2026-12-13T19:00:30Z');const c=pullConfig({},now);
 assert.equal(c.symbol,'ESZ6');assert.equal(c.from,D('2026-09-14'));assert.equal(c.to,Math.floor(now/60000)*60);
 assert.throws(()=>pullConfig({ENGINE18_HISTORY_PULL_SYMBOL:'NQZ6'},now),/ES contract/);
 assert.throws(()=>pullConfig({ENGINE18_HISTORY_PULL_FROM:'2026-01-01'},now),/120 days/);
});

test('pull: 6-day windows, one login each, read-only env, complete minutes only, grouped by UTC day',async()=>{
 const calls=[];const env={ENGINE18_HISTORY_PULL_FROM:'2026-12-01',ENGINE18_HISTORY_PULL_TO:'2026-12-13'};
 const r=await runHistoryPull({env,replay:fakeReplay(calls),sleep:async()=>{},now:()=>Date.parse('2026-12-13T19:00:00Z')});
 assert.equal(r.phase,'DONE');assert.equal(calls.length,2);
 for(const e of calls){assert.equal(e.RITHMIC_PAPER_HISTORY_BAR,'MINUTE');assert.equal(e.RITHMIC_PAPER_SYMBOL,'ESZ6');
  assert.ok(Number(e.RITHMIC_PAPER_HISTORY_END)-Number(e.RITHMIC_PAPER_HISTORY_START)<=6*86400)}
 const s=pullSummary(r);assert.equal(s.days.length,12);assert.equal(s.days[0].date,'2026-12-01');assert.equal(s.days[0].minutes,4);
 assert.ok(!JSON.stringify(s).includes('buyAtAsk'),'summary has no bars');
 const b=r.days['2026-12-01'][0];assert.deepEqual(b,{t:D('2026-12-01'),tClose:D('2026-12-01')+60,o:1,h:2,l:0.5,c:1.5,v:10,buyAtAsk:6,sellAtBid:3,trades:4});
 assert.ok(Object.values(r.days).flat().every(x=>x.t%60===0),'incomplete minute dropped');
});

test('stops before the next window when Globex opens; stops on login rejected; never throws on a bad window',async()=>{
 let n=0;const r=await runHistoryPull({env:{ENGINE18_HISTORY_PULL_FROM:'2026-11-01'},replay:fakeReplay([]),sleep:async()=>{},
  now:()=>Date.parse('2026-12-13T19:00:00Z'),isOpen:()=>++n>2});
 assert.equal(r.phase,'STOPPED_MARKET_OPEN');assert.equal(r.windows.length,2);
 const rej=await runHistoryPull({env:{ENGINE18_HISTORY_PULL_FROM:'2026-11-01'},replay:async()=>({stopReason:'LOGIN_REJECTED'}),sleep:async()=>{},now:()=>Date.parse('2026-12-13T19:00:00Z')});
 assert.equal(rej.phase,'STOPPED_LOGIN_REJECTED');assert.equal(rej.windows.length,1);
 const bad=await runHistoryPull({env:{ENGINE18_HISTORY_PULL_FROM:'2026-12-10'},replay:async()=>{throw Error('boom')},sleep:async()=>{},now:()=>Date.parse('2026-12-13T19:00:00Z')});
 assert.equal(bad.phase,'DONE');assert.equal(bad.windows[0].stopReason,'ERROR');
 assert.deepEqual(pullSummary(null),{phase:'NOT_RUN'});assert.equal(pullBar({t:60,o:NaN}).o,null);
});
