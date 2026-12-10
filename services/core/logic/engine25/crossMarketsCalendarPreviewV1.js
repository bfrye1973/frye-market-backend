// Engine25 Cross Markets — offline, calendar-qualified preview.
// Does NOT fetch, subscribe, mutate scores, or enable a production feature.
// A packet can inform the preview only after independently verified OHLC,
// session-calendar and source-specific complete 4h slot checks all succeed.
import {auditExpectedFourHourSlots} from "./crossMarketsBarContinuityV1.js";
import {buildCrossMarketsPreviewV1} from "./crossMarketsPreviewV1.js";

const identifiers=Object.freeze(["ES","BTC","WTI","BRENT","US10Y","US30Y","TLT","QQQ","NVDA","VIX"]);
const fixedSymbols=Object.freeze({
 US10Y:"US10Y",US30Y:"US30Y",TLT:"TLT",QQQ:"QQQ",NVDA:"NVDA",VIX:"I:VIX"
});
const futureRoots=Object.freeze({ES:"ES",BTC:"BTC",WTI:"CL",BRENT:"BZ"});
const correctSymbol=(id,symbol)=>{
 const root=futureRoots[id];
 return root?new RegExp("^"+root+"[FGHJKMNQUVXZ]\\\\d{1,2}$").test(symbol):
   fixedSymbols[id]===symbol;
};
export function buildCalendarQualifiedCrossMarketsPreviewV1({
  packets={},expectedByInstrument={},nowMs,
  flags={},smiSettings={kLength:50,dLength:5,emaLength:5}
}={}){
  const base={schema:"engine25.crossMarkets.calendarQualifiedPreview.v1",
    mode:"OFFLINE_RESEARCH_ONLY",noExecution:true,noPermissionCreated:true,
    noJournalWrite:true,noProviderCalls:true,noExistingScoresChanged:true};
  if(flags.ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED!=="YES")
    return {...base,status:"DISABLED",reason:"OWNER_APPROVAL_REQUIRED"};
  if(typeof nowMs!=="number"||!Number.isFinite(nowMs))
    return {...base,status:"UNAVAILABLE",reason:"INVALID_AS_OF"};
  const accepted={},audits={};
  for(const id of identifiers){
    const packet=packets[id],schedule=expectedByInstrument[id];
    if(!packet){audits[id]={status:"UNAVAILABLE",reason:"PACKET_MISSING"};continue;}
    // The canonical instrument name is not enough for futures: verify the
    // resolved physical contract (ESZ6/BTCZ6/CLZ6/BZZ6), preventing a hidden
    // contract roll inside a four-hour historical oscillator.
    if(packet.verified!==true||packet.proxy===true||
       packet.timestampType!=="OPEN_MS"||packet.timeframeMs!==14400000||
       typeof packet.sourceSymbol!=="string"||!correctSymbol(id,packet.sourceSymbol)){
      audits[id]={status:"UNVERIFIED",reason:"PACKET_PROVENANCE_UNVERIFIED"};continue;
    }
    const audit=auditExpectedFourHourSlots({
      instrument:packet.sourceSymbol,bars:packet.bars,
      expectedSlots:schedule?.slots,asOfMs:nowMs,
      calendarVerified:schedule?.verified===true,
      sourceVerified:packet.verified===true
    });
    audits[id]={status:audit.status,reason:audit.reason??null,
      expected:audit.expected??null,observed:audit.observed??null,
      missing:audit.missing?.length??null,unexpected:audit.unexpected?.length??null};
    if(audit.status==="COMPLETE")accepted[id]=packet;
  }
  const preview=buildCrossMarketsPreviewV1({
    packets:accepted,nowMs,
    flags:{ENGINE25_CROSS_MARKETS_PREVIEW_ENABLED:"YES"},
    smiSettings
  });
  return {...base,status:preview.status,acceptedInstruments:Object.keys(accepted),
    audits,preview};
}
