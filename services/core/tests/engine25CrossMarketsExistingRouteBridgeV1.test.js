import test from "node:test";
import assert from "node:assert/strict";
import {fetchExistingCrossMarketsReadOnly} from "../logic/engine25/crossMarketsExistingRouteBridgeV1.js";

const H=14400000,T=1800000000000,now=T+100*H;
const rows=Array.from({length:100},(_,i)=>{
 const open=T+i*H,price=7500+i*.25;
 return {time:open/1000,high:price+2,low:price-2,close:price};
});
const futuresMap=Object.freeze({ES:"ESZ6",BTC:"BTCZ6",CL:"CLZ6",BZ:"BZZ6"});
const calls=[];
const fakeFetch=async(url,opts)=>{
 calls.push({url,opts});
 const u=new URL(url),symbol=u.searchParams.get("symbol");
 if(u.pathname==="/api/v1/futures/ohlc")return {
  ok:true,status:200,headers:{get:()=>null},
  text:async()=>JSON.stringify({ok:true,productCode:symbol,
   resolvedSymbol:futuresMap[symbol],timeframe:"4h",bars:rows})};
 if(u.pathname==="/api/v1/ohlc")return {
  ok:true,status:200,headers:{get:()=>null},
  text:async()=>JSON.stringify(rows)};
 return {ok:false,status:404,headers:{get:()=>null},text:async()=>""};
};
const sessions=Object.fromEntries(["ES","BTC","WTI","BRENT","QQQ","NVDA","TLT","VIX"]
 .map(x=>[x,"OPEN"]));
const instruments={ES:"ESZ6",BTC:"BTCZ6",WTI:"CLZ6",BRENT:"BZZ6",
 QQQ:"QQQ",NVDA:"NVDA",TLT:"TLT",VIX:"I:VIX"};
const expectedByInstrument=Object.fromEntries(
 Object.entries(instruments).map(([key,sym])=>[key,{verified:true,slots:rows.map(b=>({
  start:b.time*1000,end:b.time*1000+H,sourceSymbol:sym,
  verified:true,sessionId:"synthetic-same-session"}))}]));
const verifiedBarSessions=Object.fromEntries(["QQQ","NVDA","TLT","VIX"].map(key=>
 [key,rows.map(b=>({openMs:b.time*1000,closeMs:b.time*1000+H,
  sourceSymbol:key==="VIX"?"I:VIX":key,completed:true,verified:true}))]));
const run=(opts={})=>fetchExistingCrossMarketsReadOnly({
 backendOrigin:"https://existing.backend.invalid",fetchFn:fakeFetch,
 nowMs:now,sessions,expectedByInstrument,verifiedBarSessions,
 flags:{ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED:"YES"},...opts
});
test("disabled bridge makes zero existing route calls",async()=>{
 calls.length=0;const r=await run({flags:{}});
 assert.equal(r.status,"DISABLED");
 assert.equal(calls.length,0);
});
test("bridge reads existing 4h stock and futures routes without provider subscription",async()=>{
 calls.length=0;const r=await run();
 assert.equal(calls.length,8);
 assert.equal(r.receivedInstruments.length,8);
 assert.equal(r.preview.audits.BTC.status,"COMPLETE");
 assert.equal(r.preview.audits.QQQ.status,"COMPLETE");
 assert.equal(r.preview.preview.observation.instruments.BTC.status,"CURRENT");
 assert.equal(r.preview.preview.observation.instruments.NVDA.status,"CURRENT");
 assert.equal(r.preview.audits.VIX.status,"COMPLETE");
 assert.equal(r.preview.preview.observation.instruments.VIX.status,"CURRENT");
 assert.equal(r.noOrders,true);
 assert.ok(calls.every(x=>x.opts.method==="GET"&&x.opts.redirect==="error"));
});
test("bridge never certifies missing market session without explicit exchange context",async()=>{
 const ss={...sessions};delete ss.QQQ;
 const r=await run({sessions:ss});
 assert.equal(r.receivedInstruments.includes("QQQ"),false);
 assert.equal(r.sourceErrors.QQQ,"EXCHANGE_SESSION_UNVERIFIED");
});
test("bridge never certifies QQQ without verified calendar mapping",async()=>{
 const r=await run({verifiedBarSessions:{}});
 assert.equal(r.receivedInstruments.includes("QQQ"),false);
 assert.match(r.sourceErrors.QQQ,/STOCK_BARS_OR_SESSIONS_MISSING/);
});
test("wrong backend path or credentials are rejected",async()=>{
 await assert.rejects(run({backendOrigin:"https://user:secret@site.invalid"}),/INVALID_BACKEND_ORIGIN/);
 await assert.rejects(run({backendOrigin:"https://site.invalid/private"}),/INVALID_BACKEND_ORIGIN/);
});
test("source failures degrade output without inventing ES readings",async()=>{
 const broken=async(u,opts)=>{
  if(new URL(u).searchParams.get("symbol")==="ES")
   return {ok:false,status:502,headers:{get:()=>null},text:async()=>""};
  return fakeFetch(u,opts);
 };
 const r=await run({fetchFn:broken});
 assert.equal(r.sourceErrors.ES,"EXISTING_ROUTE_HTTP_502");
 assert.equal(r.preview.preview.observation.instruments.ES.status,"UNAVAILABLE");
});
test("fetch URLs never include premium provider keys, order routes, or extra polling",async()=>{
 calls.length=0;await run();
 assert.equal(calls.length,8);
 assert.ok(calls.every(x=>!x.url.includes("apiKey=")));
 assert.ok(calls.every(x=>/\/api\/v1\/(futures\/ohlc|ohlc)\?/.test(x.url)));
});
