import test from "node:test";
import assert from "node:assert/strict";
import {buildCalendarQualifiedCrossMarketsPreviewV1} from "../logic/engine25/crossMarketsCalendarPreviewV1.js";
const T=1800000000000,H=14400000;
const bars=Array.from({length:100},(_,i)=>({
  time:T+i*H,endTime:T+(i+1)*H,high:110+i*.2,low:90+i*.2,close:100+i*.2
}));
const slots=bars.map(b=>({start:b.time,end:b.endTime,verified:true,
  sessionId:"verified-session-1",sourceSymbol:"QQQ"}));
const packet={verified:true,proxy:false,sourceSymbol:"QQQ",
  timeframeMs:H,timestampType:"OPEN_MS",sessionStatus:"OPEN",
  provider:"EXISTING_VERIFIED",bars};
const run=(options={})=>buildCalendarQualifiedCrossMarketsPreviewV1({
 packets:{QQQ:packet},expectedByInstrument:{QQQ:{verified:true,slots}},
 nowMs:T+100*H,flags:{ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED:"YES"},
 ...options
});
test("preview remains off by default even with apparently complete market data",()=>{
 const r=run({flags:{}});
 assert.equal(r.status,"DISABLED");
 assert.equal(r.preview,undefined);
 assert.equal(r.noExecution,true);
});
test("only complete schedule-verified observations enter the research preview",()=>{
 const r=run();
 assert.deepEqual(r.acceptedInstruments,["QQQ"]);
 assert.equal(r.audits.QQQ.status,"COMPLETE");
 assert.equal(r.preview.observation.instruments.QQQ.status,"CURRENT");
 assert.equal(r.preview.observation.instruments.NVDA.status,"UNAVAILABLE");
 assert.equal(r.preview.noExistingScoresChanged,true);
});
test("a missing intraday candle removes QQQ from accepted preview altogether",()=>{
 const p={...packet,bars:bars.filter((_,i)=>i!==74)};
 const r=run({packets:{QQQ:p}});
 assert.deepEqual(r.acceptedInstruments,[]);
 assert.equal(r.audits.QQQ.status,"REJECTED");
 assert.equal(r.preview.observation.instruments.QQQ.status,"UNAVAILABLE");
});
test("an unverified market calendar cannot produce an apparently current instrument",()=>{
 const r=run({expectedByInstrument:{QQQ:{verified:false,slots}}});
 assert.equal(r.audits.QQQ.status,"UNVERIFIED");
 assert.equal(r.preview.observation.instruments.QQQ.status,"UNAVAILABLE");
});
test("a contract rollover hidden inside the history is rejected by source-specific slots",()=>{
 const badPacket={...packet,sourceSymbol:"ESZ6"};
 const r=run({packets:{ES:badPacket},expectedByInstrument:{ES:{verified:true,slots}}});
 assert.equal(r.audits.ES.status,"REJECTED");
 assert.equal(r.preview.observation.instruments.ES.status,"UNAVAILABLE");
});
test("unknown session remains unavailable even with verified candle coverage",()=>{
 const p={...packet,sessionStatus:"UNVERIFIED"};
 const r=run({packets:{QQQ:p}});
 assert.equal(r.audits.QQQ.status,"COMPLETE");
 assert.equal(r.preview.observation.instruments.QQQ.status,"UNAVAILABLE");
});

test("wrong instrument source symbol cannot be accepted under another market key",()=>{
 const r=run({packets:{NVDA:packet},expectedByInstrument:{NVDA:{verified:true,slots}}});
 assert.equal(r.audits.NVDA.status,"UNVERIFIED");
 assert.equal(r.audits.NVDA.reason,"PACKET_PROVENANCE_UNVERIFIED");
 assert.equal(r.preview.observation.instruments.NVDA.status,"UNAVAILABLE");
});
