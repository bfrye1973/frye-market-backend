// Cross Markets V1 — strict expected-slot validation from an independently
// verified exchange calendar. Pure/offline and NON-trading.
// "expected" must be the actual 4h or shortened exchange-session candle
// boundaries, not a fabricated UTC grid. Missing required candles fail closed.
// Source is a point-in-time calendar/receipt supplied by the caller.
const finite = x => typeof x==="number" && Number.isFinite(x);
export function auditExpectedFourHourSlots({instrument,bars=[],expectedSlots=[],
  asOfMs,calendarVerified=false,sourceVerified=false,
  timeframeMs=14400000}={}){
  const base={schema:"engine25.crossMarkets.expectedSlotAudit.v1",instrument,
    mode:"READ_ONLY",noExecution:true,noPermissionCreated:true,noJournalWrite:true};
  if(!instrument||!finite(asOfMs)||!finite(timeframeMs)||timeframeMs<=0||
     calendarVerified!==true||sourceVerified!==true||
     !Array.isArray(bars)||!Array.isArray(expectedSlots))
    return {...base,status:"UNVERIFIED",reason:"CALENDAR_OR_SOURCE_NOT_VERIFIED"};
  const slots=expectedSlots.map(s=>({
    start:s?.start,end:s?.end,verified:s?.verified,
    sessionId:s?.sessionId,sourceSymbol:s?.sourceSymbol
  }));
  if(!slots.length||slots.some(s=>!finite(s.start)||!finite(s.end)||
      s.end<=s.start||s.end-s.start>timeframeMs||s.end>asOfMs||
      s.verified!==true||s.sourceSymbol!==instrument||
      typeof s.sessionId!=="string"||!s.sessionId))
    return {...base,status:"REJECTED",reason:"INVALID_EXPECTED_SLOTS"};
  slots.sort((a,b)=>a.start-b.start);
  if(slots.some((s,i)=>i>0&&s.start<slots[i-1].end))
    return {...base,status:"REJECTED",reason:"OVERLAPPING_EXPECTED_SLOTS"};
  const seen=new Map();let malformed=0;
  for(const b of bars){
    if(!b||![b.time,b.endTime,b.high,b.low,b.close].every(finite)||
      b.endTime<=b.time||b.endTime>asOfMs||
      b.high<b.low||b.close<b.low||b.close>b.high){
      malformed++;continue;
    }
    const k=`${b.time}:${b.endTime}`;
    seen.set(k,(seen.get(k)||0)+1);
  }
  const missing=[],duplicates=[];
  for(const s of slots){
    const count=seen.get(`${s.start}:${s.end}`)||0;
    if(count===0)missing.push({start:s.start,end:s.end,sessionId:s.sessionId});
    if(count>1)duplicates.push({start:s.start,end:s.end,count});
  }
  const expectedKeys=new Set(slots.map(s=>`${s.start}:${s.end}`));
  const unexpected=[...seen.keys()].filter(k=>!expectedKeys.has(k));
  const status=malformed||missing.length||duplicates.length||unexpected.length?
    "REJECTED":"COMPLETE";
  return {...base,status,expected:slots.length,observed:bars.length,
    reason:status==="COMPLETE"?null:"INCOMPLETE_OR_INCOMPATIBLE_4H_SERIES",
    missing:missing.slice(0,20),duplicates:duplicates.slice(0,20),
    unexpected:unexpected.slice(0,20),malformedCount:malformed,
    caution:"Completeness requires an independently verified source-specific exchange calendar."};
}
