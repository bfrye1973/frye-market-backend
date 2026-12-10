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
