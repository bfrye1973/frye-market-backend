// Cross Markets V1: contract-specific futures provenance verifier.
// READ ONLY. Never splices or back-adjusts contracts. A roll crossing is a
// boundary where study windows must stop unless independent adjustment and
// exchange-calendars were approved separately. No provider calls.
const NUM = x => typeof x === "number" && Number.isFinite(x);
const ROOTS = Object.freeze({ES:"ES",BTC:"BTC",WTI:"CL",BRENT:"BZ"});
const CODE = "[FGHJKMNQUVXZ]\\d{1,2}";

export function auditFuturesContractSegments({instrument,segments=[],nowMs,
  timeframeMs=14400000}={}){
  const root=ROOTS[instrument];
  if(!root || !NUM(nowMs) || !NUM(timeframeMs) || timeframeMs<=0 ||
    !Array.isArray(segments))throw Error("INVALID_CONTRACT_AUDIT_INPUT");
  const errors=[],verified=[];
  for(let index=0;index<segments.length;index++){
    const segment=segments[index];
    const contract=String(segment?.resolvedSymbol||"").toUpperCase();
    if(!new RegExp("^"+root+CODE+"$").test(contract)){
      errors.push({index,reason:"UNVERIFIED_OUTRIGHT_CONTRACT"});continue;
    }
    if(segment.verified!==true||segment.contractSpecific!==true||
      segment.adjustment!=="NONE"||segment.timestampType!=="OPEN_MS"){
      errors.push({index,reason:"CONTRACT_PROVENANCE_UNVERIFIED"});continue;
    }
    if(!Array.isArray(segment.bars)||!segment.bars.length){
      errors.push({index,reason:"EMPTY_CONTRACT_BAR_SEGMENT"});continue;
    }
    const bars=segment.bars.map(b=>({...b}));
    if(bars.some(b=>![b.time,b.endTime,b.high,b.low,b.close].every(NUM)||
      b.endTime<=b.time||b.endTime-b.time>timeframeMs||
      b.endTime>nowMs||b.low>b.high||b.close<b.low||b.close>b.high)){
      errors.push({index,reason:"INVALID_OR_UNFINISHED_CONTRACT_BARS"});continue;
    }
    bars.sort((a,b)=>a.time-b.time);
    if(bars.some((b,i)=>i>0&&b.time<bars[i-1].endTime)){
      errors.push({index,reason:"DUPLICATE_OR_OVERLAPPING_CONTRACT_BARS"});continue;
    }
    // Any internal discontinuity is preserved and explicitly marked; no gap-fill.
    const gaps=[];
    for(let i=1;i<bars.length;i++){
      if(bars[i].time>bars[i-1].endTime)
        gaps.push({start:bars[i-1].endTime,end:bars[i].time});
    }
    verified.push({contract,start:bars[0].time,end:bars.at(-1).endTime,
      count:bars.length,gaps,source:segment.source??null});
  }
  verified.sort((a,b)=>a.start-b.start||a.contract.localeCompare(b.contract));
  // Even different contracts in the same timeframe may overlap around rolls.
  // Preserve as separate histories, not a synthetic "continuous" OHLC series.
  const overlap=[];
  for(let i=1;i<verified.length;i++){
    if(verified[i].start<verified[i-1].end)
      overlap.push({earlier:verified[i-1].contract,later:verified[i].contract,
        start:verified[i].start,end:Math.min(verified[i-1].end,verified[i].end)});
  }
  const allGaps=verified.flatMap(x=>x.gaps.map(g=>({...g,contract:x.contract})));
  const single=verified.length===1&&errors.length===0&&allGaps.length===0;
  return {schema:"engine25.crossMarkets.futuresContractAudit.v1",
    instrument,status:single?"SINGLE_CONTRACT_CONTIGUOUS":
      errors.length||overlap.length?"REJECTED":"SEGMENTED_NOT_COMBINABLE",
    segments:verified,errors,overlap,gaps:allGaps,
    rollComparability:"NO_CROSS_CONTRACT_SMI_OR_PRICE_STRUCTURE",
    isCombinedSeriesEligible:single,
    noExecution:true,noPermissionCreated:true};
}
