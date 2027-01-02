// Engine25 1-hour leading markets research, one-time read-only.
// Existing OHLC routes only. No licensed raw OHLC output, credentials,
// backend changes, execution, subscriptions or scheduler.
import {studyHourlyCrossMarketLeads} from "../logic/engine25/crossMarketsHourlyLeadStudyV1.js";
import {investigateHourlyEsSelloffs} from "../logic/engine25/crossMarketsHourlyEventInvestigationV1.js";
const BASE="https://frye-market-backend-1.onrender.com";
const urls={
 ES:"/api/v1/futures/ohlc?symbol=ES&timeframe=1h&limit=1500&debug=1",
 BTC:"/api/v1/futures/ohlc?symbol=BTC&timeframe=1h&limit=1500&debug=1",
 QQQ:"/api/v1/ohlc?symbol=QQQ&timeframe=1h&limit=1500",
 NVDA:"/api/v1/ohlc?symbol=NVDA&timeframe=1h&limit=1500",
 VIX:"/api/v1/ohlc?symbol=I%3AVIX&timeframe=1h&limit=1500",
 TLT:"/api/v1/ohlc?symbol=TLT&timeframe=1h&limit=1500"
};
const series={},sources={};
for(const [id,path] of Object.entries(urls)){
 try{
  const r=await fetch(BASE+path,{method:"GET",redirect:"error",
    cache:"no-store",headers:{Accept:"application/json"},
    signal:AbortSignal.timeout(25000)});
  if(!r.ok){sources[id]={status:"HTTP_"+r.status};continue;}
  const declared=Number(r.headers.get("content-length")||0);
  if(declared>12e6){sources[id]={status:"OVERSIZED"};continue;}
  const txt=await r.text();
  if(txt.length>12e6){sources[id]={status:"OVERSIZED"};continue;}
  const parsed=JSON.parse(txt);
  const bars=Array.isArray(parsed)?parsed:parsed?.bars;
  if(!Array.isArray(bars)){sources[id]={status:"UNEXPECTED_FORMAT"};continue;}
  series[id]=bars.slice(0,-1); // drop potentially forming final hour
  sources[id]={status:"RECEIVED",bars:series[id].length,
    contract:parsed?.resolvedSymbol??null,
    firstOpen:bars[0]?.time??null,
    latestExcludedOpen:bars.at(-1)?.time??null};
 }catch(e){sources[id]={status:e?.name==="TimeoutError"?"TIMEOUT":"UNAVAILABLE"};}
}
console.log(JSON.stringify({report:"HOURLY_REAL_SOURCE_STATUS",sources}));
console.log(JSON.stringify({
 report:"HOURLY_ES_SELLOFF_LEADING_MARKET_STUDY",
 ...studyHourlyCrossMarketLeads({series})
}));

const investigation=investigateHourlyEsSelloffs({series});
const {selloffCases,...aggregate}=investigation;
console.log(JSON.stringify({report:"ES_HOURLY_SELLOFF_EVENT_INVESTIGATION",...aggregate}));
console.log(JSON.stringify({report:"ES_HOURLY_SELLOFF_CASES",cases:selloffCases}));
