// Read-only one-time source compatibility check. Do not label an unverified
// instrument index as a supported live feed. No licensed bars or keys in logs.
import {describeIndexBreadthDirection} from "../logic/engine25/crossMarketsIndexBreadthDirectionV1.js";
const base="https://frye-market-backend-1.onrender.com";
const roots={
 ES:"/api/v1/futures/ohlc?symbol=ES&timeframe=1h&limit=120&debug=1",
 NDX:"/api/v1/ohlc?symbol=I%3ANDX&timeframe=1h&limit=120",
 QQQ:"/api/v1/ohlc?symbol=QQQ&timeframe=1h&limit=120",
 NVDA:"/api/v1/ohlc?symbol=NVDA&timeframe=1h&limit=120",
 VIX:"/api/v1/ohlc?symbol=I%3AVIX&timeframe=1h&limit=120",
 DJI:"/api/v1/ohlc?symbol=I%3ADJI&timeframe=1h&limit=120",
 MDY:"/api/v1/ohlc?symbol=MDY&timeframe=1h&limit=120",
 IWM:"/api/v1/ohlc?symbol=IWM&timeframe=1h&limit=120",
 SPX:"/api/v1/ohlc?symbol=I%3ASPX&timeframe=1h&limit=120"
};
const series={},sourceErrors={},status={};
for(const [id,path] of Object.entries(roots)){
 try{
  const r=await fetch(base+path,{method:"GET",headers:{Accept:"application/json"},
   redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!r.ok){status[id]={status:"HTTP_"+r.status};sourceErrors[id]="HTTP_"+r.status;continue;}
  const size=Number(r.headers.get("content-length")||0);
  if(size>1500000){status[id]={status:"TOO_LARGE"};sourceErrors[id]="TOO_LARGE";continue;}
  const raw=await r.text();if(raw.length>1500000){status[id]={status:"TOO_LARGE"};sourceErrors[id]="TOO_LARGE";continue;}
  const value=JSON.parse(raw);const bars=Array.isArray(value)?value:value?.bars;
  if(!Array.isArray(bars)){status[id]={status:"INVALID_FORMAT"};sourceErrors[id]="INVALID_FORMAT";continue;}
  series[id]=bars.slice(0,-1);
  status[id]={status:"RECEIVED",bars:series[id].length,
   resolvedContract:value?.resolvedSymbol??null,
   firstOpen:bars[0]?.time??null,lastExcludedOpen:bars.at(-1)?.time??null};
 }catch(e){const error=e?.name==="TimeoutError"?"TIMEOUT":"SOURCE_ERROR";
  status[id]={status:error};sourceErrors[id]=error;}
}
console.log(JSON.stringify({report:"INDEX_BREADTH_READ_ONLY_SOURCES",status}));
const now=Date.now();
const result=describeIndexBreadthDirection({
 series,asOfMs:now,verifiedSessions:false,includeSPX:false,
 sourceErrors
});
// No forged exchange-session bar completion claims. Print compact report only.
console.log(JSON.stringify({report:"INDEX_BREADTH_PROVISIONAL_ASSESSMENT",
  asOf:now,status:result.status,direction:result.direction,state:result.state,
  missing:result.missing,groups:result.groups,
  members:Object.fromEntries(Object.entries(result.members).map(([id,x])=>
   [id,{status:x.status,direction:x.direction??null,
    availableAt:x.availableAt??null,reason:x.reason??null}]))}));
