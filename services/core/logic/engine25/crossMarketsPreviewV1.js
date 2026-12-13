// Engine 25 Cross Markets: default-OFF preview assembler.
// Uses only validated pre-fetched packets and pure read-only calculations.
// This is NOT mounted on any production route or scheduler.
import {analyzeExistingCrossMarkets} from "./crossMarketsFeedAdapterV1.js";
import {describeCrossMarkets} from "./crossMarketsAssessmentV1.js";
export function buildCrossMarketsPreviewV1({packets={},nowMs,flags={},
  smiSettings={kLength:50,dLength:5,emaLength:5}}={}){
  const base={schema:"engine25.crossMarkets.preview.v1",mode:"READ_ONLY",
    enabled:false,noExecution:true,noPermissionCreated:true,noJournalWrite:true,
    noProviderCalls:true,noExistingScoresChanged:true};
  if(flags.ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED!=="YES")
    return {...base,status:"DISABLED",reason:"OWNER_APPROVAL_REQUIRED"};
  if(typeof nowMs!=="number"||!Number.isFinite(nowMs))
    return {...base,status:"UNAVAILABLE",reason:"INVALID_AS_OF"};
  try{
    const observation=analyzeExistingCrossMarkets({
      packets,nowMs,settings:smiSettings
    });
    const assessment=describeCrossMarkets({snapshot:observation});
    return {...base,enabled:true,status:observation.status,
      asOf:nowMs,observation,assessment,
      previewOnly:true,providerConnectionsOpened:0};
  }catch{
    // No invalid input can flip the preview into a positive-looking state.
    return {...base,enabled:true,status:"UNAVAILABLE",
      reason:"INPUT_OR_CALCULATION_FAILED",previewOnly:true};
  }
}
