import test from "node:test";
import assert from "node:assert/strict";
import {normalizeCrossMarketsPackets,analyzeExistingCrossMarkets} from "../logic/engine25/crossMarketsFeedAdapterV1.js";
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
