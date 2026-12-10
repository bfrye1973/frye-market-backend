// One-time read-only cross-market historical study using existing Core routes.
// Prints aggregate research metrics ONLY. Never prints licensed OHLC bars.
// No production state, no orders, no new provider subscriptions or API keys.
import {evaluateCrossMarketsRealBarBacktest} from "../logic/engine25/crossMarketsActualBarStudyV1.js";
const origin="https://frye-market-backend-1.onrender.com";
const sources={
 ES:"/api/v1/futures/ohlc?symbol=ES&timeframe=4h&limit=900&debug=1",
 BTC:"/api/v1/futures/ohlc?symbol=BTC&timeframe=4h&limit=900&debug=1",
 QQQ:"/api/v1/ohlc?symbol=QQQ&timeframe=4h&limit=900",
 NVDA:"/api/v1/ohlc?symbol=NVDA&timeframe=4h&limit=900",
 VIX:"/api/v1/ohlc?symbol=I%3AVIX&timeframe=4h&limit=900"
};
const series={},metadata={};
for(const [symbol,path] of Object.entries(sources)){
 try{
  const response=await fetch(origin+path,{method:"GET",redirect:"error",
    signal:AbortSignal.timeout(24000),headers:{Accept:"application/json"}});
  if(!response.ok){metadata[symbol]={status:"HTTP_"+response.status};continue;}
  const declared=Number(response.headers.get("content-length")||0);
  if(declared>9e6){metadata[symbol]={status:"RESPONSE_TOO_LARGE"};continue;}
  const body=await response.text();
  if(body.length>9e6){metadata[symbol]={status:"RESPONSE_TOO_LARGE"};continue;}
  const obj=JSON.parse(body);
  const bars=Array.isArray(obj)?obj:obj?.bars;
  if(!Array.isArray(bars)){metadata[symbol]={status:"INVALID_FORMAT"};continue;}
  // Exclude latest bar (unverified finality). Do not assume already completed.
  series[symbol]=bars.slice(0,-1);
  metadata[symbol]={status:"RECEIVED",bars:series[symbol].length,
    contract:obj?.resolvedSymbol??null,
    firstOpen:bars[0]?.time??null,lastExcludedOpen:bars.at(-1)?.time??null};
 }catch(e){
  metadata[symbol]={status:e?.name==="TimeoutError"?"TIMEOUT":"UNAVAILABLE"};
 }
}
console.log(JSON.stringify({report:"HISTORICAL_SOURCE_RECEIPTS",metadata}));
const result=evaluateCrossMarketsRealBarBacktest({series});
console.log(JSON.stringify({report:"ES_CROSS_MARKETS_4H_HOLDOUT",...result}));
