import test from 'node:test';
import assert from 'node:assert/strict';
import {runHistoryDepthTest,DEPTH_PROBES} from '../logic/engine18/engine18HistoryDepthTest.js';
import {encodeSecondBarReplay} from '../logic/engine18/engine18RithmicPaperHistoryReplay.js';

test('depth test: per-probe env override, summary only, earliest date with volume, stops on login rejection', async ()=>{
 const seen=[];const replay=async({env})=>{seen.push(env);const old=env.RITHMIC_PAPER_SYMBOL==='ESZ0';
  return {stopReason:old?'REPLAY_COMPLETE':'REPLAY_COMPLETE',barsReceived:old?0:60,minutes:old?[]:[{t:Number(env.RITHMIC_PAPER_HISTORY_START),v:10},{t:Number(env.RITHMIC_PAPER_HISTORY_START)+60,v:5}]}};
 const r=await runHistoryDepthTest({replay,sleep:async()=>{},env:{X:'1'}});
 assert.equal(r.probes.length,DEPTH_PROBES.length);assert.equal(r.earliestWithVolume['1m'],'2022-11-16');
 assert.ok(seen.every(e=>e.RITHMIC_PAPER_CONNECT_ENABLED==='YES'&&e.RITHMIC_PAPER_HISTORY_ENABLED==='YES'));
 assert.ok(!JSON.stringify(r).includes('"minutes"'),'no raw bars in the summary');
 assert.ok(seen.some(e=>e.RITHMIC_PAPER_HISTORY_PERIOD==='60'));
 const r2=await runHistoryDepthTest({replay:async()=>({stopReason:'LOGIN_REJECTED'}),sleep:async()=>{}});assert.equal(r2.probes.length,1);
});
test('history request accepts period 1..60 only', ()=>{
 assert.ok(encodeSecondBarReplay({symbol:'ESZ6',exchange:'CME',start:1,end:2,barUnit:'MINUTE',period:60}).length>0);
 assert.throws(()=>encodeSecondBarReplay({symbol:'ESZ6',exchange:'CME',start:1,end:2,period:61}));
});
