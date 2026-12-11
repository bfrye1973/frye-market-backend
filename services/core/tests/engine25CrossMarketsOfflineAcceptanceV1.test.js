import test from "node:test";
import assert from "node:assert/strict";
import {validateOfflineCrossMarketsCapture,buildOfflineCrossMarketsReport} from "../logic/engine25/crossMarketsOfflineAcceptanceV1.js";
const t=1800000000000;
const candle={time:t/1000,high:7300,low:7100,close:7200};
const future=(symbol,contract)=>({trusted:true,sessionStatus:"OPEN",payload:{
 ok:true,timeframe:"4h",productCode:symbol,resolvedSymbol:contract,bars:[candle]}});
const equity=(symbol)=>({trusted:true,sessionStatus:"OPEN",payload:{
 verified:true,providerLicensed:true,provider:"VERIFIED_EXISTING",
 sourceSymbol:symbol,timeframe:"4h",timestampType:"OPEN_MS",
 bars:[{time:t,endTime:t+14400000,high:7300,low:7100,close:7200,completed:true}]}});
test("missing existing capture never invents prices or marks complete",()=>{
 const r=buildOfflineCrossMarketsReport({capture:{},nowMs:t+14400000});
 assert.equal(r.ok,false);
 assert.equal(r.preview.observation.instruments.BTC.status,"UNAVAILABLE");
 assert.equal(r.preview.status,"PARTIAL_OR_UNAVAILABLE");
 assert.equal(r.noNetwork,true);
});
test("ES/BTC/WTI/Brent are normalized only from licensed existing futures route",()=>{
 const capture={futures:{ES:future("ES","ESZ6"),BTC:future("BTC","BTCZ6"),
  WTI:future("CL","CLZ6"),BRENT:future("BZ","BZZ6")}};
 const r=validateOfflineCrossMarketsCapture({capture,nowMs:t+14400000});
 assert.equal(r.packets.BTC.bars[0].time,t);
 assert.equal(r.packets.WTI.sourceSymbol,"CLZ6");
 assert.equal(r.packets.BRENT.sourceSymbol,"BZZ6");
 assert.equal(r.errors.US10Y,"VERIFIED_INTRADAY_YIELD_SOURCE_PENDING");
});
test("QQQ and NVDA source identity and candle finality remain independently checked",()=>{
 const capture={equity:{QQQ:equity("QQQ"),NVDA:equity("QQQ")}};
 const r=validateOfflineCrossMarketsCapture({capture,nowMs:t+14400000});
 assert.equal(r.packets.QQQ.sourceSymbol,"QQQ");
 assert.equal(r.errors.NVDA,"EQUITY_OHLC_CONTRACT_MISMATCH");
});
test("preview does not change scores, permissions or orders",()=>{
 const r=buildOfflineCrossMarketsReport({capture:{futures:{
  ES:future("ES","ESZ6"),BTC:future("BTC","BTCZ6")}},nowMs:t+14400000});
 assert.equal(r.preview.noExistingScoresChanged,true);
 assert.equal(r.noExecution,true);
 assert.equal(r.noPermissionsChanged,true);
 assert.equal(r.preview.assessment.groups.technology.status,"UNAVAILABLE");
});
