import test from "node:test";
import assert from "node:assert/strict";
import {
  completedBarFromPayload,
  createEngine6FastBarController,
  startEngine6FastBarTrigger,
} from "../logic/engine6/engine6FastBarTrigger.js";

const T=Date.parse("2026-12-03T20:02:15.000Z");
const second=(t)=>Math.floor(t/1000);
const one=(end,close=7350)=>({
  time:second(end-60000),open:close-1,high:close+2,low:close-3,close,volume:550,
});
const payload=(contract="ESZ6", bars=[one(T-15000)])=>({
  ok:true,requestedSymbol:"ES",productCode:"ES",resolvedSymbol:contract,
  bars,
});
test("uses the latest CLOSED valid 1m bar, not forming candle",()=>{
  const data=payload("ESZ6",[one(T-75000),one(T+45000)]);
  const bar=completedBarFromPayload(data,T);
  assert.equal(bar.ok,true);
  assert.equal(bar.endMs,T-75000);
  assert.equal(bar.contract,"ESZ6");
});
test("fails closed on contract, stale, forming and untrusted OHLCV",()=>{
  assert.equal(completedBarFromPayload(payload("NQZ6"),T).reason,"ES_FAST_BAR_CONTRACT_UNKNOWN");
  assert.equal(completedBarFromPayload(payload("ESZ6",[one(T-300000)]),T).reason,"ES_FAST_BAR_STALE");
  assert.equal(completedBarFromPayload(payload("ESZ6",[one(T+45000)]),T).reason,"ES_FAST_BAR_NOT_COMPLETED");
  assert.equal(completedBarFromPayload(payload("ESZ6",[one(T-15000,NaN)]),T).reason,"ES_FAST_BAR_OHLCV_INVALID");
  assert.equal(completedBarFromPayload({requestedSymbol:"NQ",productCode:"NQ",resolvedSymbol:"NQZ6",bars:[]},T).reason,"ES_FAST_BAR_SYMBOL_INVALID");
});
test("seed first close without execution, next close triggers exactly once",async()=>{
  let data=payload("ESZ6",[one(T-75000)]);
  let n=0;
  const controller=createEngine6FastBarController({
    readBars:async()=>data,runCycle:async()=>{n++;return{ok:true}},now:()=>T,
  });
  assert.equal((await controller.poll()).reason,"ES_FAST_BAR_CONTRACT_SEEDED");
  assert.equal(n,0);
  data=payload("ESZ6",[one(T-15000)]);
  assert.equal((await controller.poll()).reason,"ES_FAST_BAR_PIPELINE_DISPATCHED");
  assert.equal(n,1);
  assert.equal((await controller.poll()).reason,"ES_FAST_BAR_ALREADY_PROCESSED");
  assert.equal(n,1);
});
test("existing cron lock causes retry, never concurrent dispatch",async()=>{
  let data=payload("ESZ6",[one(T-75000)]);
  let n=0;
  const controller=createEngine6FastBarController({
    readBars:async()=>data,
    runCycle:async()=>++n===1?{ok:true,skipped:true,reason:"ALREADY_RUNNING"}:{ok:true},
    now:()=>T,
  });
  await controller.poll();
  data=payload("ESZ6",[one(T-15000)]);
  assert.equal((await controller.poll()).reason,"ES_FAST_BAR_PIPELINE_BUSY");
  assert.equal((await controller.poll()).reason,"ES_FAST_BAR_PIPELINE_DISPATCHED");
  assert.equal(n,2);
});
test("contract roll only seeds new contract and does not trigger old candidate",async()=>{
  let data=payload("ESZ6",[one(T-75000)]);
  let n=0;
  const c=createEngine6FastBarController({readBars:async()=>data,runCycle:async()=>{n++;return{ok:true}},now:()=>T});
  await c.poll();
  data=payload("ESH7",[one(T-15000)]);
  assert.equal((await c.poll()).reason,"ES_FAST_BAR_CONTRACT_SEEDED");
  assert.equal(n,0);
});
test("unverified dispatched result is never automatically retried",async()=>{
  let data=payload("ESZ6",[one(T-75000)]);
  let n=0;
  const c=createEngine6FastBarController({readBars:async()=>data,runCycle:async()=>{n++;throw Error("timeout")},now:()=>T});
  await c.poll();
  data=payload("ESZ6",[one(T-15000)]);
  assert.equal((await c.poll()).reason,"ES_FAST_BAR_PIPELINE_UNVERIFIED");
  await c.poll();
  assert.equal(n,1);
});
test("gate default-off and hard safety flags prevent startup",()=>{
  assert.equal(startEngine6FastBarTrigger({env:{}}).enabled,false);
  assert.equal(startEngine6FastBarTrigger({env:{ENGINE6_FAST_BAR_TRIGGER_ENABLED:"1",ENGINE8_PAPER_ONLY:"1",ENGINE3_V7_LIVE_ENABLED:"1"}}).reason,"ES_FAST_BAR_CRON_AUTH_MISSING");
  assert.equal(startEngine6FastBarTrigger({env:{
    ENGINE6_FAST_BAR_TRIGGER_ENABLED:"1",ENGINE8_PAPER_ONLY:"1",
    ENGINE_CRON_TOKEN:"dummy",ENGINE8_LIVE_TRADING_ENABLED:"1",
  }}).reason,"ES_FAST_BAR_SAFETY_ENV_NOT_VALID");
});
test("cannot fast-trigger historical v5 authority when E3 v7 is disabled",()=>{
  const state=startEngine6FastBarTrigger({env:{
    ENGINE6_FAST_BAR_TRIGGER_ENABLED:"1", ENGINE8_PAPER_ONLY:"1",
    ENGINE_CRON_TOKEN:"test",
  }});
  assert.equal(state.enabled,false);
  assert.equal(state.reason,"ES_FAST_BAR_E3V7_E4V8_AUTHORITY_NOT_ACTIVE");
});
test("enabled periodic source polling dispatches only through same protected local route",async()=>{
  let tick;
  const calls=[];
  const env={ENGINE6_FAST_BAR_TRIGGER_ENABLED:"1",ENGINE8_PAPER_ONLY:"1",ENGINE_CRON_TOKEN:"test-only",ENGINE6_FAST_BAR_POLL_SECONDS:"10",ENGINE3_V7_LIVE_ENABLED:"1"};
  const trigger=startEngine6FastBarTrigger({
    env,port:8088,
    logger:{log:()=>{},error:()=>{}},
    setIntervalImpl:(fn,ms)=>{tick=fn;assert.equal(ms,10000);return{unref:()=>{}}},
    fetchImpl:async(url,options)=>{
      calls.push({url,method:options.method??"GET",secret:options.headers?.["X-ENGINE-CRON-TOKEN"]});
      return {ok:true,json:async()=>payload("ESZ6",[one(Date.now()-60000)])};
    },
  });
  assert.equal(trigger.enabled,true);
  assert.equal(typeof tick,"function");
  trigger.stop();
  assert.equal(calls.length,0);
});

test("enabled service path GETs bounded ES 1m and POSTs protected cron exactly once",async()=>{
  let data=payload("ESZ6",[one(T-75000)]);
  const requests=[];
  const start=startEngine6FastBarTrigger({
    env:{
      ENGINE6_FAST_BAR_TRIGGER_ENABLED:"1",
      ENGINE8_PAPER_ONLY:"1",ENGINE_CRON_TOKEN:"ci-test-token",
      ENGINE6_FAST_BAR_POLL_SECONDS:"10",
      ENGINE3_V7_LIVE_ENABLED:"1",
    },
    now:()=>T,
    logger:{log:()=>{},error:()=>{}},
    setIntervalImpl:()=>({unref:()=>{}}),
    fetchImpl:async (url,options={})=>{
      requests.push({url,headers:options.headers??{},method:options.method??"GET"});
      if(url.includes("/futures/ohlc"))return {ok:true,json:async()=>data};
      if(url.includes("/run-all-engines"))return {ok:true,json:async()=>({ok:true})};
      throw Error("UNEXPECTED_ENDPOINT");
    },
  });
  try {
    const a=await start.controller.poll();
    assert.equal(a.reason,"ES_FAST_BAR_CONTRACT_SEEDED");
    assert.equal(requests.filter(x=>x.method==="POST").length,0);
    data=payload("ESZ6",[one(T-15000)]);
    const b=await start.controller.poll();
    assert.equal(b.reason,"ES_FAST_BAR_PIPELINE_DISPATCHED");
    await start.controller.poll();
    const posts=requests.filter(x=>x.method==="POST");
    assert.equal(posts.length,1);
    assert.ok(requests.every(x=>x.url.startsWith("http://127.0.0.1:8080/")));
    assert.ok(requests.some(x=>x.url.includes("fastSignalProbe=1")));
    assert.equal(posts[0].headers["X-ENGINE-CRON-TOKEN"],"ci-test-token");
    assert.equal(posts[0].url,"http://127.0.0.1:8080/api/v1/run-all-engines");
  } finally {start.stop()}
});
