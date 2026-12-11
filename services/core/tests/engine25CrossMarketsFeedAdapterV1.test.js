import test from "node:test";
import assert from "node:assert/strict";
import {normalizeCrossMarketsPackets,analyzeExistingCrossMarkets,packetFromExistingFuturesOhlc,packetFromVerifiedEquity4h,packetFromExistingStockOhlc} from "../logic/engine25/crossMarketsFeedAdapterV1.js";
const H=14400000,base=1800000000000;
const bars=Array.from({length:100},(_,i)=>({t:base+i*H,h:110+i*.2,l:90+i*.2,c:100+i*.2}));
const packet=(rest={})=>({verified:true,proxy:false,timeframeMs:H,timestampType:"OPEN_MS",
 sessionStatus:"OPEN",provider:"TEST",sourceSymbol:"QQQ",bars,...rest});
test("existing provider packets map without opening connections",()=>{
 const result=analyzeExistingCrossMarkets({packets:{ES:packet({sourceSymbol:"ES"}),QQQ:packet()},nowMs:base+100*H});
 assert.equal(result.instruments.QQQ.status,"CURRENT");
 assert.equal(result.instruments.ES.role,"REFERENCE");
 assert.equal(result.providerConnectionsOpened,0);
 assert.equal(result.sourceRejections.BTC,"PACKET_MISSING");
});
test("daily FRED yields, proxies, non-open timestamps, and unknown sessions fail closed",()=>{
 const r=normalizeCrossMarketsPackets({packets:{
  US10Y:packet({sourceSymbol:"DGS10",timeframeMs:86400000}),
  US30Y:packet({proxy:true}),
  VIX:packet({timestampType:"CLOSE_MS"}),
  TLT:packet({sessionStatus:"UNVERIFIED"})
 }});
 assert.equal(r.rejections.US10Y,"TIMEFRAME_MISMATCH");
 assert.equal(r.rejections.US30Y,"PROXY_NOT_ACCEPTED");
 assert.equal(r.rejections.VIX,"TIMESTAMP_CONTRACT_UNVERIFIED");
 assert.equal(r.rejections.TLT,"SESSION_UNVERIFIED");
});
test("source metadata and shortened completed exchange sessions are preserved",()=>{
 const r=normalizeCrossMarketsPackets({packets:{NVDA:packet({
  sourceSymbol:"NVDA",provider:"MASSIVE",bars:[{t:base,h:102,l:98,c:101,endTime:base+7200000}]
 })}});
 assert.equal(r.series.NVDA.source,"MASSIVE:NVDA");
 assert.equal(r.series.NVDA.bars[0].endTime,base+7200000);
});

test("existing CME futures route seconds convert to milliseconds exactly",()=>{
 const seconds=1800000000;
 const payload={ok:true,timeframe:"4h",productCode:"BTC",resolvedSymbol:"BTCZ6",
 bars:[{time:seconds,high:55000,low:50000,close:52000}]};
 const packet=packetFromExistingFuturesOhlc({instrument:"BTC",payload,sessionStatus:"OPEN",trustExistingRoute:true});
 assert.equal(packet.bars[0].time,seconds*1000);
 assert.equal(packet.sourceSymbol,"BTCZ6");
 assert.equal(packet.contractSpecific,true);
 assert.equal(packet.timeframeMs,H);
});
test("futures route cannot accept another root, wrong timeframe or unknown provenance",()=>{
 const payload={ok:true,timeframe:"4h",productCode:"CL",resolvedSymbol:"CLZ6",
 bars:[{time:1800000000,high:100,low:90,close:95}]};
 assert.throws(()=>packetFromExistingFuturesOhlc({instrument:"WTI",payload,sessionStatus:"OPEN"}),/UNTRUSTED/);
 assert.throws(()=>packetFromExistingFuturesOhlc({instrument:"BRENT",payload,sessionStatus:"OPEN",trustExistingRoute:true}),/CONTRACT_MISMATCH/);
 assert.throws(()=>packetFromExistingFuturesOhlc({instrument:"WTI",payload:{...payload,timeframe:"1h"},sessionStatus:"OPEN",trustExistingRoute:true}),/CONTRACT_MISMATCH/);
});
test("millisecond bar timestamps are not treated as seconds",()=>{
 const payload={ok:true,timeframe:"4h",productCode:"ES",resolvedSymbol:"ESZ6",
 bars:[{time:1800000000000,high:7200,low:7100,close:7150}]};
 const packet=packetFromExistingFuturesOhlc({instrument:"ES",payload,sessionStatus:"OPEN",trustExistingRoute:true});
 assert.equal(packet.bars.length,0);
});

test("verified stock 4-hour bars preserve shortened exchange session end",()=>{
 const base=1800000000000;
 const payload={verified:true,providerLicensed:true,provider:"EXISTING_LICENSED_STOCK_SOURCE",
   sourceSymbol:"QQQ",timeframe:"4h",timestampType:"OPEN_MS",
   bars:[{time:base,endTime:base+2.5*3600000,high:650,low:640,close:645,completed:true}]};
 const p=packetFromVerifiedEquity4h({instrument:"QQQ",payload,
    sessionStatus:"OPEN",trustSource:true});
 assert.equal(p.bars[0].endTime,base+2.5*3600000);
 assert.equal(p.sourceSymbol,"QQQ");
});
test("daily summary or unconfirmed equity bars cannot become four-hour SMI",()=>{
 const t=1800000000000;
 const p={verified:true,providerLicensed:true,sourceSymbol:"NVDA",timeframe:"4h",
  timestampType:"OPEN_MS",bars:[{time:t,endTime:t+H,high:140,low:130,close:135,completed:false}]};
 assert.throws(()=>packetFromVerifiedEquity4h({instrument:"NVDA",
    payload:p,sessionStatus:"OPEN",trustSource:true}),/NOT_FINAL/);
 assert.throws(()=>packetFromVerifiedEquity4h({instrument:"NVDA",
    payload:{...p,bars:[{...p.bars[0],completed:true}],timeframe:"1d"},
    sessionStatus:"OPEN",trustSource:true}),/CONTRACT_MISMATCH/);
 assert.throws(()=>packetFromVerifiedEquity4h({instrument:"NVDA",
    payload:{...p,bars:[{...p.bars[0],completed:true}]},
    sessionStatus:"OPEN"}),/PROVENANCE_UNVERIFIED/);
});
test("VIX proxy is never mislabeled as direct I:VIX",()=>{
 const t=1800000000000;
 const p={verified:true,providerLicensed:true,provider:"TEST",sourceSymbol:"UVXY",
  timeframe:"4h",timestampType:"OPEN_MS",
  bars:[{time:t,endTime:t+H,high:25,low:23,close:24,completed:true}]};
 assert.throws(()=>packetFromVerifiedEquity4h({instrument:"VIX",payload:p,
    sessionStatus:"OPEN",trustSource:true}),/CONTRACT_MISMATCH/);
});
test("three duplicate timestamps remain rejected rather than restoring third bar",()=>{
 const t=1800000000000,first={time:t,high:100,low:90,close:95};
 const original=[first,{...first,close:96},{...first,close:97}];
 // Inspect through existing packet normalization plus the core completion filter.
 const p=normalizeCrossMarketsPackets({packets:{
  QQQ:{verified:true,proxy:false,provider:"TEST",sourceSymbol:"QQQ",
    timeframeMs:H,timestampType:"OPEN_MS",sessionStatus:"OPEN",bars:original}
 }});
 const out=analyzeExistingCrossMarkets({packets:{
  QQQ:{verified:true,proxy:false,provider:"TEST",sourceSymbol:"QQQ",
    timeframeMs:H,timestampType:"OPEN_MS",sessionStatus:"OPEN",bars:original}
 },nowMs:t+H});
 assert.equal(out.instruments.QQQ.status,"UNAVAILABLE");
 assert.equal(out.instruments.QQQ.reason,"NO_COMPLETED_BARS");
 assert.equal(p.series.QQQ.bars.length,3);
});

test("existing stock 4h seconds convert only with verified matching calendar",()=>{
 const open=1800000000000;
 const b=[{time:open/1000,high:650,low:640,close:645}];
 const sessions=[{openMs:open,closeMs:open+2.5*3600000,sourceSymbol:"QQQ",
    verified:true,completed:true}];
 const p=packetFromExistingStockOhlc({instrument:"QQQ",bars:b,
  verifiedSessions:sessions,trustExistingRoute:true,trustSessionCalendar:true,sessionStatus:"OPEN"});
 assert.equal(p.bars[0].time,open);
 assert.equal(p.bars[0].endTime,open+2.5*3600000);
});
test("stock 4h chart route is rejected if session calendar is unverified or misaligned",()=>{
 const open=1800000000000;
 const b=[{time:open/1000,high:650,low:640,close:645}];
 const sessions=[{openMs:open+3600000,closeMs:open+4*3600000,
    sourceSymbol:"QQQ",verified:true,completed:true}];
 assert.throws(()=>packetFromExistingStockOhlc({instrument:"QQQ",bars:b,
  verifiedSessions:sessions,trustExistingRoute:true,trustSessionCalendar:true,
  sessionStatus:"OPEN"}),/ALIGNMENT_UNVERIFIED/);
 assert.throws(()=>packetFromExistingStockOhlc({instrument:"QQQ",bars:b,
  verifiedSessions:sessions,trustExistingRoute:true,sessionStatus:"OPEN"}),/CALENDAR_UNVERIFIED/);
});
test("the stock adapter rejects a forming candle even after verified route capture",()=>{
 const open=1800000000000,b=[{time:open/1000,high:650,low:640,close:645}];
 const sessions=[{openMs:open,closeMs:open+4*3600000,sourceSymbol:"QQQ",
  verified:true,completed:false}];
 assert.throws(()=>packetFromExistingStockOhlc({instrument:"QQQ",bars:b,
 verifiedSessions:sessions,trustExistingRoute:true,trustSessionCalendar:true,
 sessionStatus:"OPEN"}),/ALIGNMENT_UNVERIFIED/);
});
