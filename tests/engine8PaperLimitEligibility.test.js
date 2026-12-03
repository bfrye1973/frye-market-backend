import test from "node:test";
import assert from "node:assert/strict";
import { assessMarketablePaperLimit, assessWorkingPaperLimit } from "../services/core/logic/trading/engine8PaperLimitEligibility.js";
const submittedAt="2026-12-03T06:01:10.000Z",sessionEndAt="2026-12-03T06:05:00.000Z";
const minute=(n,low,high)=>({startAt:`2026-12-03T06:0${n}:00.000Z`,endAt:`2026-12-03T06:0${n+1}:00.000Z`,low,high});
const quote={bid:7405,ask:7406,observedAt:submittedAt};
const evalOrder=(side,bars,evaluatedAt=sessionEndAt)=>assessWorkingPaperLimit({side,limitPrice:7432.75,submittedAt,sessionEndAt,evaluatedAt,bars});
test("marketable sell fills at bid, not its lower limit",()=>{
 assert.equal(assessMarketablePaperLimit({side:"SELL",limitPrice:7400,quote,decisionAt:submittedAt}).fillPrice,7405);
});
test("marketable buy fills at ask, not its higher limit",()=>{
 assert.equal(assessMarketablePaperLimit({side:"BUY",limitPrice:7410,quote,decisionAt:submittedAt}).fillPrice,7406);
});
test("nonmarketable sell stays WORKING",()=>{
 assert.equal(assessMarketablePaperLimit({side:"SELL",limitPrice:7432.75,quote,decisionAt:submittedAt}).state,"WORKING");
});
test("missing, stale or future quote never fills",()=>{
 for(const q of [undefined,{...quote,observedAt:"2026-12-03T06:00:00Z"},{...quote,observedAt:"2026-12-03T06:02:00Z"}])
  assert.equal(assessMarketablePaperLimit({side:"SELL",limitPrice:7400,quote:q,decisionAt:submittedAt}).state,"UNKNOWN");
});
test("sell fills on first post-submission closed touch, not earlier candles",()=>{
 const r=evalOrder("SELL",[minute(2,7400,7421),minute(3,7410,7433),minute(4,7400,7450)]);
 assert.equal(r.state,"FILLED");assert.equal(r.fillPrice,7432.75);
 assert.equal(r.filledAt,"2026-12-03T06:04:00.000Z");
});
test("unreached buy expires only with complete coverage",()=>{
 assert.equal(evalOrder("BUY",[minute(2,7440,7450),minute(3,7440,7450),minute(4,7440,7450)]).state,"EXPIRED");
});
test("missing minute is UNKNOWN instead of false expiry",()=>{
 assert.equal(evalOrder("SELL",[minute(2,7400,7421),minute(4,7400,7422)]).reason,"MINUTE_BAR_COVERAGE_GAP");
});
test("submission minute is not used to fabricate a touch",()=>{
 assert.equal(evalOrder("SELL",[minute(1,7400,7500),minute(2,7400,7421)],"2026-12-03T06:03:00.000Z").state,"WORKING");
});
test("unclosed or duplicate bars are UNKNOWN",()=>{
 assert.equal(evalOrder("SELL",[minute(2,7400,7500)],"2026-12-03T06:02:30.000Z").state,"UNKNOWN");
 assert.equal(evalOrder("SELL",[minute(2,7400,7500),minute(2,7400,7500)]).reason,"DUPLICATE_MINUTE_BAR");
});
test("complete, untouched current window remains WORKING",()=>{
 assert.equal(evalOrder("SELL",[minute(2,7400,7420)],"2026-12-03T06:03:00.000Z").state,"WORKING");
});
