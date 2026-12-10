// Engine25 Cross Markets — direct read-only bridge to existing Core OHLC routes.
// NO new provider connection/subscription: uses one already-existing backend
// origin and its /api/v1/futures/ohlc and /api/v1/ohlc handlers.
// Isolated, not mounted on any production HTTP route or scheduler.
// The caller must provide independent exchange session and bar-finality maps.
import {packetFromExistingFuturesOhlc,packetFromExistingStockOhlc} from "./crossMarketsFeedAdapterV1.js";
import {buildCalendarQualifiedCrossMarketsPreviewV1} from "./crossMarketsCalendarPreviewV1.js";

const FUTURES=Object.freeze({ES:"ES",BTC:"BTC",WTI:"CL",BRENT:"BZ"});
const EQUITIES=Object.freeze({QQQ:"QQQ",NVDA:"NVDA",TLT:"TLT"});
const VIX="I:VIX";
const ALL=Object.freeze([...Object.keys(FUTURES),...Object.keys(EQUITIES),"VIX"]);
const permittedHost=(raw)=>{
  if(typeof raw!=="string"||!raw)throw Error("BASE_URL_REQUIRED");
  const parsed=new URL(raw);
  // Explicit backend origin only; no redirects or query/path injection.
  if(!["http:","https:"].includes(parsed.protocol)||parsed.username||
     parsed.password||parsed.search||parsed.hash||
     parsed.pathname!=="/")throw Error("INVALID_BACKEND_ORIGIN");
  return parsed.origin;
};
// Futures OHLC route exposes OPEN seconds only. Add a verified close time
// exclusively when a matching exchange-calendar slot was supplied.
const qualifyFuturesEnds=(packet,schedule,nowMs)=>{
 if(schedule?.verified!==true||!Array.isArray(schedule.slots))return packet;
 return {...packet,bars:packet.bars.map(bar=>{
   const matches=schedule.slots.filter(slot=>slot.verified===true&&
     slot.sourceSymbol===packet.sourceSymbol&&slot.start===bar.time&&
     typeof slot.end==="number"&&slot.end>bar.time&&slot.end<=nowMs&&
     slot.end-bar.time<=14400000);
   return matches.length===1?{...bar,endTime:matches[0].end}:bar;
 })};
};
const marketStatus=(sessions,id)=>{
  const state=sessions?.[id];
  if(!["OPEN","CLOSED","HALTED"].includes(state))throw Error("EXCHANGE_SESSION_UNVERIFIED");
  return state;
};
async function readRoute({origin,path,fetchFn,timeoutMs,maxResponseBytes}){
  const controller=new AbortController();
  // In Node, AbortSignal.timeout is available; no background timers/jobs.
  const signal=AbortSignal.timeout(timeoutMs);
  const response=await fetchFn(origin+path,{method:"GET",headers:{Accept:"application/json"},
    signal,redirect:"error",cache:"no-store"});
  if(!response?.ok)throw Error("EXISTING_ROUTE_HTTP_"+(response?.status??"FAILED"));
  const size=Number(response.headers?.get?.("content-length")??0);
  if(size>maxResponseBytes)throw Error("OHLC_RESPONSE_TOO_LARGE");
  const txt=await response.text();
  if(txt.length>maxResponseBytes)throw Error("OHLC_RESPONSE_TOO_LARGE");
  try{return JSON.parse(txt)}catch{throw Error("OHLC_RESPONSE_INVALID_JSON")}
}
export async function fetchExistingCrossMarketsReadOnly({
 backendOrigin,fetchFn=globalThis.fetch,nowMs=Date.now(),
 sessions={},verifiedBarSessions={},expectedByInstrument={},
 flags={},limit=250,timeoutMs=12000,maxResponseBytes=2_500_000
}={}){
 const base={schema:"engine25.crossMarkets.existingRoutesBridge.v1",mode:"READ_ONLY",
  noProviderSubscriptions:true,noOrders:true,noExecution:true,
  noPermissionsChanged:true,noJournalWrite:true};
 if(flags.ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED!=="YES")
   return {...base,status:"DISABLED",reason:"OWNER_APPROVAL_REQUIRED"};
 if(typeof fetchFn!=="function"||!Number.isFinite(nowMs)||
    !Number.isInteger(limit)||limit<55||limit>500||
    !Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>30000||
    !Number.isInteger(maxResponseBytes)||maxResponseBytes<10000||
    maxResponseBytes>5000000)throw Error("INVALID_READ_ONLY_BRIDGE_SETTINGS");
 const origin=permittedHost(backendOrigin);
 const packets={},sourceErrors={};
 for(const [id,code] of Object.entries(FUTURES)){
   try{
     const state=marketStatus(sessions,id);
     const path=`/api/v1/futures/ohlc?symbol=${code}&timeframe=4h&limit=${limit}&debug=1`;
     const payload=await readRoute({origin,path,fetchFn,timeoutMs,maxResponseBytes});
     packets[id]=qualifyFuturesEnds(packetFromExistingFuturesOhlc({
       instrument:id,payload,sessionStatus:state,trustExistingRoute:true
     }),expectedByInstrument[id],nowMs);
   }catch(e){sourceErrors[id]=String(e?.message||e)}
 }
 for(const [id,code] of Object.entries(EQUITIES)){
   try{
     const state=marketStatus(sessions,id);
     const path=`/api/v1/ohlc?symbol=${code}&timeframe=4h&limit=${limit}`;
     const bars=await readRoute({origin,path,fetchFn,timeoutMs,maxResponseBytes});
     packets[id]=packetFromExistingStockOhlc({instrument:id,bars,
       verifiedSessions:verifiedBarSessions[id],sessionStatus:state,
       trustExistingRoute:true,trustSessionCalendar:true});
   }catch(e){sourceErrors[id]=String(e?.message||e)}
 }
 // Direct I:VIX 4h provenance is not confirmed for the generic stock route.
 // Do not substitute UVXY or assume a valid VIX OHLC contract.
 sourceErrors.VIX="DIRECT_VIX_4H_ROUTE_NOT_VERIFIED";
 sourceErrors.US10Y="INTRADAY_YIELD_SOURCE_NOT_VERIFIED";
 sourceErrors.US30Y="INTRADAY_YIELD_SOURCE_NOT_VERIFIED";
 const preview=buildCalendarQualifiedCrossMarketsPreviewV1({
   packets,expectedByInstrument,nowMs,
   flags:{ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED:"YES"}
 });
 return {...base,status:preview.status,queriedExistingRoutes:true,
   requestedInstruments:ALL,receivedInstruments:Object.keys(packets),
   sourceErrors,preview};
}
