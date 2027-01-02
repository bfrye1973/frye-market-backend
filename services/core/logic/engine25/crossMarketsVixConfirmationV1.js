// Engine 25 — ES/VIX inverse momentum confirmation. Observation only.
// VIX is an inverse *context* for ES, not a mechanically perfect inverse.
// Evaluate momentum DIRECTION, not whether either SMI numeric level is +/-.
// Calendar-qualified real series may be CURRENT; provisional source probes
// must retain PROVISIONAL status and must never imply a trading signal.
const valid=n=>typeof n==="number"&&Number.isFinite(n);
const D=new Set(["RISING","FALLING"]);
export function describeInverseVixConfirmation({es,vix,
  requireCurrent=true,maxAsOfSkewMs=8*3600000}={}){
 const base={schema:"engine25.crossMarkets.vixInverse.v1",
   interpretation:"DESCRIPTIVE_ONLY_NOT_A_TRADE_SIGNAL",
   noExecution:true,noPermissionCreated:true,
   esSmiDirection:es?.smi?.direction??"UNAVAILABLE",
   vixSmiDirection:vix?.smi?.direction??"UNAVAILABLE"};
 if(!valid(maxAsOfSkewMs)||maxAsOfSkewMs<0)
   throw Error("INVALID_MAX_TIMESTAMP_SKEW");
 if(!D.has(es?.smi?.direction)||!D.has(vix?.smi?.direction))
   return {...base,status:"UNAVAILABLE",reason:"SMI_DIRECTION_UNAVAILABLE"};
 if(requireCurrent&&(es?.status!=="CURRENT"||vix?.status!=="CURRENT"))
   return {...base,status:"UNAVAILABLE",reason:"MARKET_DATA_NOT_CURRENT"};
 if(!valid(es?.asOf)||!valid(vix?.asOf))
   return {...base,status:"UNAVAILABLE",reason:"OBSERVATION_TIMES_UNVERIFIED"};
 const skew=Math.abs(es.asOf-vix.asOf);
 if(skew>maxAsOfSkewMs)
   return {...base,status:"UNAVAILABLE",reason:"AS_OF_SKEW_EXCEEDS_LIMIT",
     timestampSkewMs:skew};
 const e=es.smi.direction,v=vix.smi.direction;
 const state=e==="FALLING"&&v==="RISING"?
  "BEARISH_ES_PRESSURE_CONFIRMED_BY_VIX":
  e==="RISING"&&v==="FALLING"?
  "BULLISH_ES_MOMENTUM_SUPPORTED_BY_VIX":
  "ES_VIX_DIRECTIONAL_DIVERGENCE";
 return {...base,status:requireCurrent?"CURRENT":"PROVISIONAL",
   state,timestampSkewMs:skew,
   note:"Momentum co-movement is an observation, not proof of causation or a confirmed price-structure reversal."};
}
