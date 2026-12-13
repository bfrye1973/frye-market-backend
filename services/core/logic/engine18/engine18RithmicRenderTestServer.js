// Standalone read-only Rithmic Test connectivity probe on dedicated Render Free service.
// Does not import any live trading, chart, Ironbeam, or recording code.
// No authentication data or raw market data is exposed over HTTP or persisted.
import http from 'node:http';
import {probeRithmicTest} from './engine18RithmicTestProbe.js';
import {probeRithmicDbo} from './engine18RithmicDboEntitlementProbe.js';
import {runConformance} from './engine18RithmicConformanceTest.js';
import {runPaperStepA} from './engine18RithmicPaperProbe.js';
import {runPaperDboStepB} from './engine18RithmicPaperDboProbe.js';
import {runPaperHistoryReplay} from './engine18RithmicPaperHistoryReplay.js';
import {parseOwnerZones} from './engine18LiquidityMap.js';
import {createLiveRunner,createLiveHttpHandler,loadOwnerZoneText} from './engine18LiveRunner.js';
import {createOwnerZoneSource} from './engine18OwnerZoneSource.js';
import {createZoneFinderLive,makeOhlcFetcher} from './engine2ZoneFinderLive.js';
import {createLiveSession,isGlobexOpen} from './engine18RithmicLiveSession.js';
import {runHistoryDepthTest} from './engine18HistoryDepthTest.js';
import {runHistoryPull,pullSummary} from './engine18HistoryPull.js';
import {createBookAccuracy} from './engine18BookAccuracy.js';
import {createLiveBook,createBookMinuteStep,enrichSnapshotForOwner,publicOrderBookStub,ownerAuthorized,orderBookEnabled} from './engine18LiveBook.js';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
// Owner hand-drawn zones: read-only; never written or modified here.
function loadOwnerZones(){try{return parseOwnerZones(fs.readFileSync(fileURLToPath(new URL('../../data/es-smz-manual-zones.txt',import.meta.url)),'utf8'))}catch{return []}}
const port=Number(process.env.PORT||10000);
const host='0.0.0.0';
const status={phase:'STARTING',readOnly:true,attempts:0,completed:false,connected:false};
function limitedText(x){return typeof x==='string'&&/^[0-9]{1,6}$/.test(x)?x:'UNRECOGNIZED'}
// LIVE WORKER mode (owner-authorized live v1 test, Nov 30 2026). Takes precedence over every probe mode.
const LIVE=process.env.RITHMIC_LIVE_WORKER_ENABLED==='YES';
let live=null;
if(LIVE){
 // Order book (Plan B): OFF unless ENGINE18_ORDER_BOOK_ENABLED=YES (requires Engine 18D pass of this SHA + owner OK).
 // Wall tracking runs once per completed minute from the runner (never from HTTP); live prints feed the minute tape.
 // Accuracy measurement (descriptive only, owner-only report): frozen estimate vs fresh snapshot at each 60 s refresh.
 const accuracy=orderBookEnabled()?createBookAccuracy():null;
 const liveBook=orderBookEnabled()?createLiveBook({symbol:process.env.RITHMIC_PAPER_SYMBOL||'ESZ6',accuracy}):null;
 const minuteStep=liveBook?createBookMinuteStep({liveBook}):null;
 const runner=createLiveRunner(minuteStep?{workerParams:{onLiveTrade:tr=>minuteStep.tape.add(tr)},
  onMinute:s=>minuteStep.step(s,{sessionKey:s?.session?.start??null})}:{});
 if(accuracy)accuracy.setBboSource(()=>{const b=runner.health()?.builder;return b?{bid:b.bid,ask:b.ask}:null});
 if(accuracy)setInterval(()=>{try{const r=accuracy.report();const d=r.days.at(-1);if(d)console.log('ENGINE18_BOOK_ACCURACY '+JSON.stringify({day:d.day,refreshes:d.refreshesCompared,
  keys:{abs:d.keys.absErrorPct,bias:d.keys.signedBiasPct,p90:d.keys.p90AbsErrorQty,cov:d.keys.coveragePct,missed:d.keys.missedLevels,amb:d.keys.ambiguousSharePct},
  near:{abs:d.nearTouch.absErrorPct,bias:d.nearTouch.signedBiasPct,p90:d.nearTouch.p90AbsErrorQty,cov:d.nearTouch.coveragePct,missed:d.nearTouch.missedLevels,amb:d.nearTouch.ambiguousSharePct},
  bbo:d.bboCheck.exactPct,bbo1:d.bboCheck.withinOneTickPct,durMs:d.refreshDurationMs.median,cpu:d.cpuMsPerMin.median,rss:d.rssMb.last}))}catch{}},600000).unref?.();
 let session=null;
 try{session=createLiveSession({onMessage:m=>runner.onMessage(m),onWarm:mins=>runner.warm(mins),onLog:x=>console.log(x),book:liveBook})}
 catch(e){console.log('ENGINE18_LIVE_CONFIG_FAILED '+(/missing|only|explicit|invalid/.test(e?.message||'')?String(e.message).replace(/[^\w ,()\/.-]/g,''):'sanitized'))}
 // Owner zones: the owner's CURRENT file on main (owner decision Dec 1 2026); bundled copy = fallback only. Read-only.
 const zoneSource=createOwnerZoneSource({parse:parseOwnerZones,fallbackText:loadOwnerZoneText(),onLog:x=>console.log(x),
  onChange:z=>{try{const r=runner.setOwnerZones({zones:z.zones,text:z.text,info:{source:z.source,fetchedAt:z.fetchedAt,hash:z.hash,zones:z.zones.length}});
   console.log('ENGINE18_OWNER_ZONES_APPLIED '+JSON.stringify(r))}catch(e){console.log('ENGINE18_OWNER_ZONES_APPLY_FAILED '+String(e?.message||e).slice(0,100))}}});
 // Engine 2 Zone Finder: AI proposals (shadow) for the chart toggle. Read-only.
 const zoneFinder=process.env.ENGINE2_ZONE_FINDER_ENABLED==='NO'?null:createZoneFinderLive({fetchBars:makeOhlcFetcher(),
  getSessionProfile:()=>runner.snapshot()?.profile||null,getPrice:()=>runner.snapshot()?.price??null,
  getOwnerZones:()=>zoneSource.current().zones,onLog:x=>console.log(x)});
 const health=()=>({...(session?session.health():{phase:'CONFIG_FAILED'}),worker:runner.health(),ownerZones:zoneSource.health()});
 const fullSnapshot=(req=null)=>{let s=runner.snapshot();if(!s)return s;
  // Resting quantities and wall readings only for the owner key (18D: CORS is not authentication).
  if(liveBook){try{s=ownerAuthorized(req)?enrichSnapshotForOwner(s,{liveBook,minuteStep}):publicOrderBookStub(s,liveBook)}catch(e){s.orderBook={enabled:true,error:String(e?.message||e).slice(0,120)}}}
  return {...s,ownerZonesSource:zoneSource.health(),...(zoneFinder?{zoneFinder:zoneFinder.snapshot()}:{})}};
 live={runner,session,health,zoneSource,zoneFinder,accuracy,handler:createLiveHttpHandler({getSnapshot:req=>fullSnapshot(req),getHealth:health,
  getWatched:()=>runner.watchedLevels(),addWatched:x=>runner.addWatchedLevel(x),
  env:{...process.env,ENGINE18_LIVE_ENDPOINT_ENABLED:'YES'}})};
}
const app=http.createServer((req,res)=>{
 // History pull (owner GO Dec 13): owner key only. Summary, or one UTC day of minutes. Never logged or persisted here.
 if(live&&req.method==='GET'&&(req.url==='/engine18/history-pull'||req.url?.startsWith('/engine18/history-pull?'))){
  const ok=ownerAuthorized(req);let body;
  if(!ok)body={error:'OWNER_KEY_REQUIRED'};
  else{const d=new URL(req.url,'http://x').searchParams.get('date');
   if(!d)body=pullSummary(live.historyPull);
   else if(!/^\d{4}-\d{2}-\d{2}$/.test(d))body={error:'date must be YYYY-MM-DD'};
   else body={symbol:live.historyPull?.symbol??null,date:d,phase:live.historyPull?.phase??'NOT_RUN',minutes:live.historyPull?.days?.[d]??[]}}
  res.writeHead(ok?(body.error?400:200):403,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body));return}
 if(live&&req.url==='/engine18/history-depth'&&req.method==='GET'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(live.depthTest||{phase:'NOT_RUN'}));return}
 // Owner-only accuracy report (descriptive; counts and sums only, no raw book data).
 if(live&&req.method==='GET'&&(req.url==='/engine18/book-accuracy'||req.url?.startsWith('/engine18/book-accuracy?'))){
  const ok=live.accuracy&&ownerAuthorized(req);res.writeHead(ok?200:live.accuracy?403:404,{'content-type':'application/json','cache-control':'no-store'});
  res.end(JSON.stringify(ok?live.accuracy.report():{error:live.accuracy?'OWNER_KEY_REQUIRED':'ORDER_BOOK_DISABLED'}));return}
 if(live&&live.handler(req,res))return;
 if(live&&req.url==='/health'&&req.method==='GET'){const h=live.health();
  res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
  res.end(JSON.stringify({service:'engine18.liveWorker.v1',readOnly:true,trading:false,recording:false,phase:h.phase,
   connected:!!h.connected,contract:h.contract??null,lastTradeAt:h.lastTradeAt??null,reconnects:h.reconnects??0}));return}
 if(req.url!=='/health'||req.method!=='GET'){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
 // Do not expose system names, vendor codes, credential details, or market data.
 res.end(JSON.stringify({service:'engine18.rithmicTestProbe.v1',phase:status.phase,
  readOnly:true,completed:status.completed,connected:status.connected}));
});
app.listen(port,host,()=>{
 console.log('RITHMIC_TEST_SERVICE_READY readOnly=true noRecorder=true noTrading=true');
 if(LIVE){
  console.log('ENGINE18_LIVE_WORKER_START readOnly=true trading=false recording=false orderBook='+(orderBookEnabled()?'PLAN_B_UNVERIFIED':'false'));
  live.zoneSource.start();setTimeout(()=>live.zoneFinder?.start(),120000).unref?.(); // finder after warm start so the session profile exists
  // One-time history depth test (owner GO Dec 4): only with ENGINE18_HISTORY_DEPTH_TEST=YES and Globex CLOSED, and it
  // finishes BEFORE the live session starts, so there is never a second market-data session. Summary only.
  const startLive=()=>{if(live.session){live.runner.start();live.session.start().catch(()=>console.log('ENGINE18_LIVE_LOOP_FAILED sanitized'))}};
  // One-time HISTORY PULL (owner GO Dec 13): same rules as the depth test: Globex CLOSED, finishes (or stops at the
  // open) BEFORE the live session starts. Bars stay in memory for the owner-key endpoint only.
  if(process.env.ENGINE18_HISTORY_PULL==='YES'&&!isGlobexOpen(Date.now())){
   live.historyPull={phase:'RUNNING',days:{}};console.log('ENGINE18_HISTORY_PULL_START readOnly=true');
   runHistoryPull({isOpen:()=>isGlobexOpen(Date.now()),onLog:x=>console.log(x),onProgress:p=>{live.historyPull=p}})
    .then(r=>{live.historyPull=r;const sm=pullSummary(r);console.log('ENGINE18_HISTORY_PULL_DONE '+JSON.stringify({phase:r.phase,symbol:r.symbol,
     windows:r.windows.map(w=>[w.start.slice(0,10),w.stopReason,w.minutes??0]),days:sm.days.length,minutes:sm.days.reduce((a,d)=>a+d.minutes,0)}))})
    .catch(e=>{live.historyPull={phase:'FAILED',error:/range|symbol|date/.test(e?.message||'')?String(e.message).slice(0,80):'sanitized',days:{}};
     console.log('ENGINE18_HISTORY_PULL_FAILED '+live.historyPull.error)}).finally(startLive);
  }else
  if(process.env.ENGINE18_HISTORY_DEPTH_TEST==='YES'&&!isGlobexOpen(Date.now())){
   live.depthTest={phase:'RUNNING'};console.log('ENGINE18_HISTORY_DEPTH_TEST_START readOnly=true');
   runHistoryDepthTest({onLog:x=>console.log(x)}).then(r=>{live.depthTest=r;console.log('ENGINE18_HISTORY_DEPTH_TEST_DONE '+JSON.stringify({earliestWithVolume:r.earliestWithVolume,
     probes:r.probes.map(p=>[p.symbol,p.date,p.bar,p.stopReason,p.bars??0,p.totalVolume??0])}))})
    .catch(()=>{live.depthTest={phase:'FAILED'};console.log('ENGINE18_HISTORY_DEPTH_TEST_FAILED sanitized')}).finally(startLive);
  }else startLive();
  // Compact status line every 5 minutes (no market data values beyond price/time).
  const statusLine=()=>{const h=live.health();const s=live.runner.snapshot();
   console.log('ENGINE18_LIVE_STATUS '+JSON.stringify({phase:h.phase,connected:h.connected,subscribed:h.subscribed,trades:h.trades,
    reconnects:h.reconnects,forcedLogouts:h.forcedLogouts,lastStop:h.lastStopReason,warm:h.warmStart,
    snapshotTime:s?.time??null,price:s?.price??null,lines:(s?.lines||[]).map(l=>l.side+' '+l.price+' '+(l.state||'')+(l.sweepsCounted!=null?' sweeps='+l.sweepsCounted+' pokes='+l.pokes:'')+(l.underTest?' UNDER_TEST':'')+' exOZ='+l.strengthExOwnerZone),
    session:s?.session?{start:s.session.start,startMst:s.session.startMst,sessionsSeen:s.session.sessionsSeen,minutes:s.session.minutes}:null,
    profile:s?.profile?{poc:s.profile.poc,vah:s.profile.vah,val:s.profile.val,bins:s.profile.bins.length,binPts:s.profile.binPts,approxShare:s.profile.approxShare,sessionStart:s.profile.sessionStart}:null,
    profile3d:s?.profile3d?{poc:s.profile3d.poc,vah:s.profile3d.vah,val:s.profile3d.val,sessions:s.profile3d.sessionsIncluded}:null,
    watchLines:(s?.watchLines||[]).map(w=>w.label),priorSessionLines:(s?.lines||[]).filter(l=>l.priorSession).map(l=>l.price),
    read:s?.currentRead?.type??null,watched:(s?.watchedLevels||[]).map(w=>w.id+' '+w.price+' '+w.state+' sweeps='+w.sweepCount+' pokes='+(w.pokeCount??0)+' vote='+(w.vote??'-')+(w.voteWarnings?.length?'/'+w.voteWarnings.join('+'):'')),
    votes:(s?.votes||[]).map(v=>v.kind[0]+':'+v.price+'='+v.vote+(v.warnings?.length?'/'+v.warnings.join('+'):'')),builder:h.worker?.builder}))};
  setTimeout(statusLine,90000).unref?.();setInterval(statusLine,300000).unref?.();
  const shutdown=()=>{console.log('ENGINE18_LIVE_SHUTDOWN');live.runner.stop();
   Promise.race([live.session?.stop(),new Promise(r=>setTimeout(r,9000))]).finally(()=>process.exit(0))};
  process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
  return;
 }
 // Paper Step A (read-only BBO/LastTrade, <=120s). Takes precedence and runs alone.
 if(process.env.RITHMIC_PAPER_CONNECT_ENABLED==='YES'&&process.env.RITHMIC_PAPER_HISTORY_ENABLED==='YES'){
  if(status.attempts++)return;
  status.phase='PAPER_HISTORY_RUNNING';
  console.log('RITHMIC_PAPER_HISTORY_START readOnly=true plant=HISTORY trading=false recording=false');
  runPaperHistoryReplay({ownerZones:loadOwnerZones(),onStatus:s=>{status.phase='PAPER_HISTORY_'+s.phase}}).then(r=>{
   const {minutes,flowReads,liquidityMap,...rest}=r;status.phase='PAPER_HISTORY_'+r.stopReason;
   for(const cp of liquidityMap||[])console.log('RITHMIC_PAPER_HISTORY_MAP '+JSON.stringify(cp));
   console.log('RITHMIC_PAPER_HISTORY_SWEEPS '+JSON.stringify(liquidityMap?.sweepEvents||[]));
   for(let i=0;i<(flowReads||[]).length;i+=25)
    console.log('RITHMIC_PAPER_HISTORY_FLOWREADS '+i+' '+JSON.stringify(flowReads.slice(i,i+25)));
   console.log('RITHMIC_PAPER_HISTORY_RESULT '+JSON.stringify(rest));
   for(let i=0;i<(minutes||[]).length;i+=30)
    console.log('RITHMIC_PAPER_HISTORY_MINUTES '+i+' '+JSON.stringify(minutes.slice(i,i+30)));
  }).catch(e=>{status.phase='PAPER_HISTORY_FAILED';
   const m=e?.message||'';console.log('RITHMIC_PAPER_HISTORY_FAILED '+(/disabled|missing|window|level/.test(m)?m.replace(/[^\w ,<=>()\/.-]/g,''):'sanitized'))})
   .finally(()=>{status.completed=true;status.connected=false});
  return;
 }
 if(process.env.RITHMIC_PAPER_CONNECT_ENABLED==='YES'){
  if(status.attempts++)return;
  status.phase='PAPER_STEP_A_RUNNING';
  const dbo=process.env.RITHMIC_PAPER_DBO_ENABLED==='YES';
  const label=dbo?'RITHMIC_PAPER_DBO':'RITHMIC_PAPER_STEP_A';
  console.log(label+'_START readOnly=true trading=false recording=false');
  const onStatus=s=>{status.phase='PAPER_'+s.phase;status.connected=s.phase==='STREAMING'};
  (dbo?runPaperDboStepB({onStatus}):runPaperStepA({onStatus}))
   .then(r=>{status.phase='PAPER_'+r.verdict;
    // Render truncates very long log lines: Plan B goes on its own line; failure lists are capped.
    const {planB,...rest}=r;const cap=b=>{const f=b?.stats?.failures;if(Array.isArray(f)&&f.length>20){b.stats.failuresTotal=f.length;b.stats.failures=f.slice(0,20)}};
    cap(rest.observeBook);cap(rest.strictBook);
    if(planB)console.log(label+'_PLANB '+JSON.stringify(planB));
    console.log(label+'_RESULT '+JSON.stringify(rest))})
   .catch(e=>{status.phase='PAPER_FAILED';
    const disabled=/disabled|missing/.test(e?.message||'');
    console.log(label+'_FAILED '+(disabled?(e.message.match(/\(([A-Z_/]+)\)/)?.[1]||'CONFIG'):'sanitized'))})
   .finally(()=>{status.completed=true;status.connected=false});
  return;
 }
 if(process.env.RITHMIC_TEST_CONFORMANCE_LOGIN_ENABLED==='YES'){
  if(status.attempts++)return;
  status.phase='CONFORMANCE_STARTING';
  console.log('RITHMIC_CONFORMANCE_SESSION_START requestedPlant=ORDER_PLANT trading=false');
  runConformance({maxRunMs:2*60*60*1000,onStatus:state=>{
    status.phase=state.phase;status.connected=state.connected===true;
    if(state.phase==='CONNECTED'&&state.heartbeatResponses===0)
      console.log('RITHMIC_CONFORMANCE_CONNECTED authenticated=true plant=ORDER_PLANT readOnly=true');
    if(state.phase==='STOPPED')console.log('RITHMIC_CONFORMANCE_STOP '+state.stopReason);
  }}).catch(()=>{status.phase='CONFORMANCE_FAILED';status.connected=false;
    console.log('RITHMIC_CONFORMANCE_FAILED sanitized');
  }).finally(()=>{status.completed=true;status.connected=false;});
  return;
 }
 if(process.env.RITHMIC_TEST_CONNECT_ENABLED!=='YES'){
  status.phase='DISABLED';status.completed=true;
  console.log('RITHMIC_TEST_CONNECT_DISABLED');
  return;
 }
 if(status.attempts!==0)return;
 status.attempts=1;status.phase='PROBING';
 const doDbo=process.env.RITHMIC_TEST_DBO_PROBE_ENABLED==='YES';
 const operation=doDbo?probeRithmicDbo({timeoutMs:30000}):probeRithmicTest({timeoutMs:12000});
 operation.then(result=>{
  if(doDbo){
   status.phase=result.stage==='DBO_ENTITLEMENT'?'DBO_OBSERVED':'DBO_BLOCKED';
   console.log('RITHMIC_TEST_DBO_RESULT '+JSON.stringify({
    stage:result.stage,authenticated:result.authenticated===true,
    reason:result.reason,counts:result.counts,codes:result.codes,
    sawOrderUpdate:result.sawOrderUpdate===true,bookValid:false,readOnly:true,
    observedMs:result.observedMs,snapshotOrders:result.snapshotOrders,
    snapshotLevels:result.snapshotLevels,distinctSnapshotPrices:result.distinctSnapshotPrices,
    bestBid:result.bestBid,bestAsk:result.bestAsk,
    updateKinds:result.updateKinds,firstSequence:result.firstSequence,
    lastSequence:result.lastSequence,
    nonIncreasingSequences:result.nonIncreasingSequences,
    positiveSequenceJumps:result.positiveSequenceJumps,
    firstUpdateElapsedMs:result.firstUpdateElapsedMs,
    lastUpdateElapsedMs:result.lastUpdateElapsedMs,
    updateCountsPerSecond:result.updateCountsPerSecond}));
   return;
  }
  status.phase=result.stage==='LOGIN'&&result.authenticated?'AUTHENTICATED':
    result.stage==='LOGIN'?'LOGIN_REJECTED':'SYSTEM_UNAVAILABLE';
  console.log('RITHMIC_TEST_RESULT '+JSON.stringify({
    stage:result.stage,authenticated:result.authenticated===true,
    testAvailable:result.testAvailable===true,
    responseCodes:(result.rpCodes||[]).map(limitedText),
    readOnly:true,receivedDbo:false
  }));
 }).catch(()=>{
  status.phase='PROBE_FAILED';
  // Do not print errors, server strings, response bodies or credentials.
  console.log('RITHMIC_TEST_PROBE_FAILED connection_or_protocol_error');
 }).finally(()=>{status.completed=true;});
});
