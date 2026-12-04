// Engine 6 vNext: optional completed ES 1-minute bar trigger for the EXISTING
// authorized run-all-engines pipeline. This module never creates permissions,
// orders, or a separate trading decision. Default OFF.
//
// On each newly completed source-valid bar, trigger the same protected pipeline
// that computes E3 v7, E4 v8 and the official Engine6 permission together,
// followed by the unchanged protected PAPER execution job.
// The normal 3-minute cron remains a fallback; its IS_RUNNING lock prevents
// competing cycles in the same process. Durable Engine8 duplicate safeguards
// are still authoritative across processes.
const ONE_MINUTE_MS = 60_000;
const ES_TICKER = /^ES[FGHJKMNQUVXZ][0-9]{1,2}$/;
const integer = (v, fallback) => Number.isInteger(Number(v)) ? Number(v) : fallback;
const closeTimeMs = bar => {
  const t = Number(bar?.time);
  return Number.isFinite(t) && t > 0 ? (t > 1e12 ? t : t * 1000) + ONE_MINUTE_MS : null;
};

export function completedBarFromPayload(payload, nowMs = Date.now(), {
  minCloseLagMs = 2500,
  maxBarAgeMs = 150000,
} = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, reason: "ES_FAST_BAR_PAYLOAD_INVALID" };
  }
  if (payload.requestedSymbol !== "ES" || payload.productCode !== "ES") {
    return { ok: false, reason: "ES_FAST_BAR_SYMBOL_INVALID" };
  }
  const contract = String(payload.resolvedSymbol ?? "").toUpperCase();
  if (!ES_TICKER.test(contract)) {
    return { ok: false, reason: "ES_FAST_BAR_CONTRACT_UNKNOWN" };
  }
  const arr = Array.isArray(payload.bars) ? payload.bars : [];
  const completed = arr.map(b => ({ bar: b, end: closeTimeMs(b) }))
    .filter(x => x.end && x.end <= nowMs - minCloseLagMs)
    .sort((a, b) => b.end - a.end);
  if (!completed.length) return { ok: false, reason: "ES_FAST_BAR_NOT_COMPLETED" };
  const latest = completed[0];
  const price = Number(latest.bar?.close);
  if (!Number.isFinite(price) || price <= 0 ||
      !Number.isFinite(Number(latest.bar?.open)) ||
      !Number.isFinite(Number(latest.bar?.high)) ||
      !Number.isFinite(Number(latest.bar?.low)) ||
      !Number.isFinite(Number(latest.bar?.volume))) {
    return { ok: false, reason: "ES_FAST_BAR_OHLCV_INVALID" };
  }
  const ageMs = nowMs - latest.end;
  if (ageMs > maxBarAgeMs || ageMs < 0) {
    return { ok: false, reason: "ES_FAST_BAR_STALE", ageMs };
  }
  return {
    ok: true, contract, endMs: latest.end, ageMs,
    key: `${contract}:${latest.end}`,
    price,
    source: "ES_FUTURES_OHLC_COMPLETED_1M",
  };
}

/**
 * State machine with dependency-injected transport:
 * readBars(): Promise<{... GET /api/v1/futures/ohlc?symbol=ES&timeframe=1m ...}>
 * runCycle(): Promise<{ok:boolean, skipped?:boolean, reason?:string}>
 * Called serially; no background behavior unless start() is called.
 */
export function createEngine6FastBarController({
  readBars,
  runCycle,
  now = () => Date.now(),
  onRecord = () => {},
  maxBarAgeMs = 150000,
} = {}) {
  if (typeof readBars !== "function" || typeof runCycle !== "function")
    throw new TypeError("ES_FAST_BAR_DEPENDENCIES_MISSING");
  let busy = false;
  let lastKey = null;
  let lastContract = null;
  let pendingKey = null;
  let attempts = 0;
  async function poll() {
    if (busy) return {ok:true,skipped:true,reason:"ES_FAST_BAR_POLL_IN_PROGRESS"};
    busy = true;
    try {
      let payload;
      try { payload = await readBars(); }
      catch { return {ok:false,reason:"ES_FAST_BAR_FEED_UNAVAILABLE"}; }
      const bar = completedBarFromPayload(payload, now(), {maxBarAgeMs});
      if (!bar.ok) return bar;
      if (lastContract !== bar.contract) {
        // Contract rolls are not signals; seed without executing.
        lastContract = bar.contract;
        lastKey = bar.key;
        pendingKey = null;
        attempts = 0;
        return {ok:true,skipped:true,reason:"ES_FAST_BAR_CONTRACT_SEEDED",contract:bar.contract};
      }
      if (lastKey === bar.key && pendingKey !== bar.key) {
        return {ok:true,skipped:true,reason:"ES_FAST_BAR_ALREADY_PROCESSED"};
      }
      if (pendingKey !== bar.key) {
        pendingKey = bar.key;
        attempts = 0;
      }
      attempts++;
      let result;
      try { result = await runCycle(bar); }
      catch { result = {ok:false,reason:"ES_FAST_BAR_PIPELINE_ERROR"}; }
      if (result?.skipped === true && result?.reason === "ALREADY_RUNNING") {
        // Existing pipeline owns the lock. Retry this bar next poll, at
        // most within its freshness window. Never overlap the pipeline.
        const receipt={ok:true,skipped:true,reason:"ES_FAST_BAR_PIPELINE_BUSY",barKey:bar.key,attempts};
        onRecord(receipt);
        return receipt;
      }
      // Unknown / failed dispatch is NOT retried automatically: a timeout can
      // mean the pipeline accepted the request. Dedupe and Journal remain safe.
      lastKey = bar.key;
      pendingKey = null;
      const receipt = {
        ok: result?.ok === true,
        dispatched: true,
        reason: result?.ok === true ? "ES_FAST_BAR_PIPELINE_DISPATCHED" :
          "ES_FAST_BAR_PIPELINE_UNVERIFIED",
        barKey: bar.key, contract: bar.contract, barAgeMs: bar.ageMs,
        at: new Date(now()).toISOString(),
      };
      onRecord(receipt);
      return receipt;
    } finally { busy = false; }
  }
  return {
    poll,
    status: () => ({ busy, lastKey, lastContract, pendingKey, attempts }),
  };
}

// Run from the existing Backend1 HTTP service only. All calls loop back to the
// same trusted local service. Never expose ENGINE_CRON_TOKEN in an HTTP log.
export function startEngine6FastBarTrigger({
  env = process.env,
  port = Number(env.PORT) || 8080,
  logger = console,
  fetchImpl = fetch,
  setIntervalImpl = setInterval,
  now = () => Date.now(),
} = {}) {
  if (env.ENGINE6_FAST_BAR_TRIGGER_ENABLED !== "1") {
    return {enabled:false,reason:"ES_FAST_BAR_TRIGGER_DISABLED"};
  }
  if (env.ENGINE8_PAPER_ONLY !== "1" ||
      env.ENGINE8_LIVE_TRADING_ENABLED === "1" ||
      env.ENGINE8_ALLOW_LIVE_FUTURES === "1" ||
      env.REPLAY_MODE === "1" || env.ENGINE12_REPLAY_MODE === "1") {
    return {enabled:false,reason:"ES_FAST_BAR_SAFETY_ENV_NOT_VALID"};
  }
  const v7Live = ["1","yes","true","on"].includes(String(env.ENGINE3_V7_LIVE_ENABLED??"").toLowerCase());
  const v8Enabled = !["0","no","false","off"].includes(String(env.ENGINE4_V8_ENABLED??"").toLowerCase());
  if (!v7Live || !v8Enabled) {
    return {enabled:false,reason:"ES_FAST_BAR_E3V7_E4V8_AUTHORITY_NOT_ACTIVE"};
  }
  const token = String(env.ENGINE_CRON_TOKEN ?? "");
  if (!token) return {enabled:false,reason:"ES_FAST_BAR_CRON_AUTH_MISSING"};
  const seconds = Math.min(30,Math.max(5,integer(env.ENGINE6_FAST_BAR_POLL_SECONDS,10)));
  const base = `http://127.0.0.1:${port}`;
  const request = async (url, options = {}, timeoutMs = 18000) => {
    const controller=new AbortController();
    const handle=setTimeout(()=>controller.abort(),timeoutMs);
    try {
      const response=await fetchImpl(url,{...options,signal:controller.signal});
      if (!response.ok) throw new Error(`HTTP_${response.status}`);
      const data=await response.json();
      return data;
    } finally { clearTimeout(handle); }
  };
  const controller=createEngine6FastBarController({
    now,
    readBars: ()=>request(
      `${base}/api/v1/futures/ohlc?symbol=ES&timeframe=1m&limit=3&debug=1&fastSignalProbe=1`
    ),
    runCycle: bar=>request(`${base}/api/v1/run-all-engines`, {
      method:"POST",
      headers:{"X-ENGINE-CRON-TOKEN":token,"Content-Type":"application/json"},
      body:JSON.stringify({reason:"ES_COMPLETED_1M",sourceBarKey:bar.key}),
    },120000),
    onRecord: receipt=>logger.log("[engine6-fast-bar]",JSON.stringify(receipt)),
  });
  const timer=setIntervalImpl(()=>{
    controller.poll().then(result=>{
      if(result.ok!==true) logger.error("[engine6-fast-bar] source/dispatch unavailable",result.reason);
    }).catch(e=>logger.error("[engine6-fast-bar] unexpected",String(e?.message??e).slice(0,120)));
  },seconds*1000);
  timer?.unref?.();
  return {enabled:true,intervalSeconds:seconds,controller,stop:()=>clearInterval(timer)};
}
