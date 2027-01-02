// Cross Markets isolated offline acceptance utility. No HTTP, no credentials,
// no vendor subscriptions, no engine state mutation, no execution.
// Input payloads must be supplied locally by an authorized read-only capture
// already verified by the engineer; never commit licensed market data.
import {packetFromExistingFuturesOhlc,packetFromVerifiedEquity4h} from "./crossMarketsFeedAdapterV1.js";
import {buildCrossMarketsPreviewV1} from "./crossMarketsPreviewV1.js";

export const FUTURES_KEYS=Object.freeze(["ES","BTC","WTI","BRENT"]);
export const EQUITY_KEYS=Object.freeze(["QQQ","NVDA","TLT","VIX"]);

export function validateOfflineCrossMarketsCapture({capture,nowMs}={}){
  const errors={};const packets={};
  if(!capture||typeof capture!=="object"||!Number.isFinite(nowMs))
    return {ok:false,errors:{capture:"INVALID_CAPTURE_OR_CLOCK"},packets:{}};
  for(const symbol of FUTURES_KEYS){
    const input=capture.futures?.[symbol];
    if(!input){errors[symbol]="CAPTURE_UNAVAILABLE";continue;}
    try{
      packets[symbol]=packetFromExistingFuturesOhlc({
        instrument:symbol,payload:input.payload,sessionStatus:input.sessionStatus,
        trustExistingRoute:input.trusted===true
      });
    }catch(e){errors[symbol]=e?.message||"FUTURES_VALIDATION_FAILED";}
  }
  for(const symbol of EQUITY_KEYS){
    const input=capture.equity?.[symbol];
    if(!input){errors[symbol]="CAPTURE_UNAVAILABLE";continue;}
    try{
      packets[symbol]=packetFromVerifiedEquity4h({
        instrument:symbol,payload:input.payload,sessionStatus:input.sessionStatus,
        trustSource:input.trusted===true
      });
    }catch(e){errors[symbol]=e?.message||"EQUITY_VALIDATION_FAILED";}
  }
  // US10Y/US30Y require separately verified intraday-yield packets.
  // Never substitute daily FRED yields for 4-hour rates.
  for(const key of ["US10Y","US30Y"])
    errors[key]="VERIFIED_INTRADAY_YIELD_SOURCE_PENDING";
  return {ok:Object.keys(errors).length===0,errors,packets};
}
export function buildOfflineCrossMarketsReport({capture,nowMs}={}){
  const validation=validateOfflineCrossMarketsCapture({capture,nowMs});
  if(!Number.isFinite(nowMs))
    return {schema:"engine25.crossMarkets.offlineReport.v1",ok:false,
      errors:validation.errors,noExecution:true};
  const preview=buildCrossMarketsPreviewV1({
    packets:validation.packets,nowMs,
    flags:{ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED:"YES"}
  });
  return {schema:"engine25.crossMarkets.offlineReport.v1",
    mode:"OFFLINE_RESEARCH_ONLY",ok:validation.ok,
    receivedInstruments:Object.keys(validation.packets),
    inputErrors:validation.errors,preview,
    noNetwork:true,noExecution:true,noJournalWrite:true,
    noPermissionsChanged:true};
}
