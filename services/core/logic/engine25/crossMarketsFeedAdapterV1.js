// Engine 25 Cross Markets v1 — existing-feed packet adapter.
// Pure/no network. The owning job provides pre-fetched bars and an exchange-aware
// OPEN/CLOSED/HALTED session status. Never manufactures an intraday bar from daily FRED.
// Distinguish verified source, interval, and bar timestamps before interpreting them.
import {analyzeCrossMarkets,CROSS_MARKETS} from "./crossMarketsV1.js";
export const CROSS_MARKET_SOURCES=Object.freeze({
  ES:{instrument:"ES",preferred:"EXISTING_FUTURES_OHLC"},
  WTI:{instrument:"CL",preferred:"ENGINE29_FUTURES_CL"},
  BRENT:{instrument:"BZ",preferred:"ENGINE29_FUTURES_BZ"},
  US10Y:{instrument:"US10Y",preferred:"VERIFIED_INTRADAY_YIELD_REQUIRED"},
  US30Y:{instrument:"US30Y",preferred:"VERIFIED_INTRADAY_YIELD_REQUIRED"},
  TLT:{instrument:"TLT",preferred:"ENGINE25_POLYGON_TLT"},
  BTC:{instrument:"BTC",preferred:"EXISTING_CME_BTC_FUTURES_OHLC"},
  QQQ:{instrument:"QQQ",preferred:"ENGINE25_POLYGON_QQQ"},
  NVDA:{instrument:"NVDA",preferred:"ENGINE25_POLYGON_NVDA"},
  VIX:{instrument:"I:VIX",preferred:"EXISTING_DIRECT_VIX"}
});
const num=v=>typeof v==="number"&&Number.isFinite(v);
const symbols=Object.keys(CROSS_MARKET_SOURCES);
export function normalizeCrossMarketsPackets({packets={},timeframeMs=14400000}={}){
  const series={},rejections={};
  for(const id of symbols){
    const p=packets[id];
    if(!p){rejections[id]="PACKET_MISSING";continue;}
    if(p.verified!==true){rejections[id]="PROVENANCE_UNVERIFIED";continue;}
    if(p.proxy===true){rejections[id]="PROXY_NOT_ACCEPTED";continue;}
    if(p.timeframeMs!==timeframeMs){rejections[id]="TIMEFRAME_MISMATCH";continue;}
    if(!["OPEN","CLOSED","HALTED"].includes(p.sessionStatus)){rejections[id]="SESSION_UNVERIFIED";continue;}
    if(p.timestampType!=="OPEN_MS"){rejections[id]="TIMESTAMP_CONTRACT_UNVERIFIED";continue;}
    if(!Array.isArray(p.bars)){rejections[id]="NO_OHLC_BARS";continue;}
    const rows=[];
    for(const b of p.bars){
      const t=b?.time??b?.t, h=b?.high??b?.h, l=b?.low??b?.l, c=b?.close??b?.c;
      if(![t,h,l,c].every(num)||h<l||c<l||c>h)continue;
      const end=num(b.endTime)?b.endTime:t+timeframeMs;
      if(end<=t||end>t+timeframeMs)continue;
      rows.push({time:t,endTime:end,high:h,low:l,close:c});
    }
    // Provenance and timestamps remain attached in the resulting observation.
    series[id]={bars:rows,timeframeMs,frequency:"4h",sessionStatus:p.sessionStatus,
      source:`${p.provider??"UNKNOWN"}:${p.sourceSymbol??CROSS_MARKET_SOURCES[id].instrument}`};
  }
  return {series,rejections,requiredSymbols:symbols,groups:CROSS_MARKETS};
}
export function analyzeExistingCrossMarkets({packets={},nowMs,timeframeMs=14400000,settings,maxAgeMs}={}){
  const adapted=normalizeCrossMarketsPackets({packets,timeframeMs});
  const result=analyzeCrossMarkets({series:adapted.series,nowMs,timeframeMs,settings,maxAgeMs});
  return {...result,sourceRejections:adapted.rejections,
    inputContract:"engine25.crossMarkets.feedPackets.v1",providerConnectionsOpened:0};
}


// Deterministic conversion from the EXISTING futures OHLC route's debug JSON.
// The route emits bar.time in UNIX SECONDS; analytics require OPEN time in ms.
// The caller MUST supply a trusted response and externally verified session
// status; this function never makes a provider or network request.
const FUTURES_PRODUCTS=Object.freeze({ES:"ES",BTC:"BTC",WTI:"CL",BRENT:"BZ"});
export function packetFromExistingFuturesOhlc({instrument,payload,
  sessionStatus,trustExistingRoute=false}={}){
  const root=FUTURES_PRODUCTS[instrument];
  if(!root)throw Error("FUTURES_PRODUCT_NOT_SUPPORTED");
  if(trustExistingRoute!==true)throw Error("UNTRUSTED_ROUTE_PAYLOAD");
  if(!["OPEN","CLOSED","HALTED"].includes(sessionStatus))throw Error("SESSION_UNVERIFIED");
  if(payload?.ok!==true||payload?.timeframe!=="4h"||
    payload?.productCode!==root||!Array.isArray(payload?.bars))throw Error("FUTURES_ROUTE_CONTRACT_MISMATCH");
  const contract=String(payload.resolvedSymbol||"").toUpperCase();
  if(!new RegExp(`^${root}[FGHJKMNQUVXZ]\\d{1,2}$`).test(contract))
    throw Error("FUTURES_RESOLVED_CONTRACT_UNVERIFIED");
  const rows=payload.bars.map(b=>{
    // Normal route time is seconds. Reject ms/ns to avoid silent conversions
    // from incompatible provider shapes; caller must use debug=1.
    const t=b?.time;
    if(!num(t)||!Number.isInteger(t)||t<1e9||t>1e11||
      ![b?.high,b?.low,b?.close].every(num))return null;
    return {time:t*1000,high:b.high,low:b.low,close:b.close};
  }).filter(Boolean);
  return {verified:true,proxy:false,timeframeMs:14400000,timestampType:"OPEN_MS",
    provider:"EXISTING_FUTURES_OHLC",sourceSymbol:contract,
    sessionStatus,contractSpecific:true,bars:rows};
}


// Verified 4h equity/ETF/direct-index candles from an existing licensed
// source. Requires explicit end times because 9:30-16:00 ET equity sessions
// include a shortened final 4h window (and exchange early closes).
// An unverified historical timestamp or daily Engine25 summary is rejected.
// No calendar is fabricated from the wall clock or UTC alone.
const EQUITY_ROOTS=Object.freeze({QQQ:"QQQ",NVDA:"NVDA",TLT:"TLT",VIX:"I:VIX"});
export function packetFromVerifiedEquity4h({instrument,payload,sessionStatus,
  trustSource=false}={}){
  const expected=EQUITY_ROOTS[instrument];
  if(!expected)throw Error("EQUITY_INSTRUMENT_UNSUPPORTED");
  if(trustSource!==true||payload?.verified!==true||
    payload?.providerLicensed!==true)throw Error("EQUITY_PROVENANCE_UNVERIFIED");
  if(payload?.sourceSymbol!==expected||payload?.timeframe!=="4h"||
    payload?.timestampType!=="OPEN_MS"||!Array.isArray(payload?.bars))
    throw Error("EQUITY_OHLC_CONTRACT_MISMATCH");
  if(!["OPEN","CLOSED","HALTED"].includes(sessionStatus))
    throw Error("EQUITY_SESSION_UNVERIFIED");
  if(payload.bars.length===0)throw Error("EQUITY_EMPTY_BAR_SET");
  const bars=[];
  for(const b of payload.bars){
    const time=b?.time,end=b?.endTime;
    if(![time,end,b?.high,b?.low,b?.close].every(num)||
      !Number.isInteger(time)||!Number.isInteger(end)||
      time<1e12||end<=time||end-time>14400000||
      b.low>b.high||b.close<b.low||b.close>b.high)
      throw Error("EQUITY_BAR_FINALITY_UNVERIFIED");
    // For each abbreviated bar, the upstream session-aware aggregator MUST
    // certify the actual end time, rather than assume open+4h.
    if(b.completed!==true)throw Error("EQUITY_BAR_NOT_FINAL");
    bars.push({time,endTime:end,high:b.high,low:b.low,close:b.close});
  }
  return {verified:true,proxy:false,timeframeMs:14400000,
    timestampType:"OPEN_MS",provider:payload.provider,
    sourceSymbol:expected,sessionStatus,bars};
}


// Adapt the EXISTING /api/v1/ohlc?timeframe=4h equity route, whose bars
// use unix SECONDS, only when an independent, verified exchange-session map
// identifies each completed 4h/RTH bar's exact open AND close in milliseconds.
// Provider 4h aggregation is not assumed TradingView RTH-aligned.
// No API call is made here. Data are not eligible if they cannot be matched
// one-to-one with session-qualified open times.
export function packetFromExistingStockOhlc({instrument,bars,verifiedSessions,
  sessionStatus,trustExistingRoute=false,trustSessionCalendar=false}={}){
  if(!EQUITY_ROOTS[instrument])throw Error("STOCK_INSTRUMENT_UNSUPPORTED");
  if(trustExistingRoute!==true||trustSessionCalendar!==true)
    throw Error("STOCK_ROUTE_OR_CALENDAR_UNVERIFIED");
  if(!Array.isArray(bars)||!Array.isArray(verifiedSessions)||!bars.length)
    throw Error("STOCK_BARS_OR_SESSIONS_MISSING");
  const rows=bars.map(b=>{
    const seconds=b?.time;
    if(!Number.isInteger(seconds)||seconds<1e9||seconds>1e11)
      throw Error("STOCK_ROUTE_TIMESTAMP_UNVERIFIED");
    const openMs=seconds*1000;
    const matches=verifiedSessions.filter(s=>s?.openMs===openMs &&
      s?.sourceSymbol===EQUITY_ROOTS[instrument] &&
      s?.verified===true && s?.completed===true);
    if(matches.length!==1)throw Error("STOCK_BAR_CALENDAR_ALIGNMENT_UNVERIFIED");
    const closeMs=matches[0].closeMs;
    if(!num(closeMs)||closeMs<=openMs||closeMs-openMs>14400000)
      throw Error("STOCK_BAR_END_UNVERIFIED");
    if(![b?.high,b?.low,b?.close].every(num)||b.low>b.high||
      b.close<b.low||b.close>b.high)throw Error("STOCK_BAR_PRICE_INVALID");
    return {time:openMs,endTime:closeMs,
      high:b.high,low:b.low,close:b.close,completed:true};
  });
  return packetFromVerifiedEquity4h({instrument,sessionStatus,trustSource:true,
    payload:{verified:true,providerLicensed:true,
      provider:"EXISTING_STOCK_OHLC_WITH_VERIFIED_SESSION_CALENDAR",
      sourceSymbol:EQUITY_ROOTS[instrument],timeframe:"4h",
      timestampType:"OPEN_MS",bars:rows}});
}
