import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteBuilder,createLiveCore,createLiveWorker} from '../logic/engine18/engine18LiveWorker.js';
import {replayLiquidityMap} from '../logic/engine18/engine18RithmicPaperHistoryReplay.js';
import {parseOwnerZones} from '../logic/engine18/engine18LiquidityMap.js';

const T0=1795617000; // 14:30 UTC (RTH open), synthetic
// Synthetic Case-001-shaped day: drift to 7000, sweep to 6992, reclaim, run to 7100 (no licensed data).
const sweepDay=(n=180)=>{const mins=[];let p=7015;
 for(let i=0;i<n;i++){let o=p,h,l,c;
  if(i<15){c=7015-i*0.5;h=Math.max(o,c)+1;l=Math.min(o,c)-1}
  else if(i<17){c=6995;h=7001;l=6992}
  else if(i===17){c=7003;h=7004;l=6996}
  else if(i===18){c=7004;h=7005;l=7001}
  else{c=Math.min(7100,7004+(i-18)*1.5);h=c+1;l=c-1}
  mins.push({t:T0+i*60,o,h,l,c,v:3000,buyAtAsk:i>=15&&i<17?2000:1500,sellAtBid:i>=15&&i<17?1000:1500});p=c}
 return mins};
const parity={evaluateEveryMin:30,profileEveryMin:30,profileSession:'RTH',profileWarmStart:false};

test('minute builder: real trades only, aggressor split, snapshot skipped, unknown aggressor via BBO, tick closes',()=>{
 const b=createMinuteBuilder();const us=s=>(T0+s)*1e6;
 assert.deepEqual(b.ingest({kind:'BBO',presence:3,bid:7000,ask:7000.25,ts:us(0)}),[]);
 b.ingest({kind:'TRADE',presence:1,snapshot:true,price:7000,size:9,aggressor:1,ts:us(1)});      // snapshot: skipped
 b.ingest({kind:'TRADE',presence:2,price:7000,size:9,aggressor:1,ts:us(1)});                    // not a trade
 b.ingest({kind:'TRADE',presence:null,price:7000,size:9,aggressor:1,ts:us(1)});                 // unknown presence
 b.ingest({kind:'TRADE',presence:1,price:7000.25,size:3,aggressor:1,ts:us(2)});
 b.ingest({kind:'TRADE',presence:1,price:7000,size:5,aggressor:2,ts:us(3)});
 b.ingest({kind:'TRADE',presence:1,price:7000.25,size:2,aggressor:null,ts:us(4)});              // at ask -> buyer
 const out=b.ingest({kind:'TRADE',presence:1,price:7001,size:1,aggressor:1,ts:us(61)});        // next minute closes prior
 assert.equal(out.length,1);
 assert.deepEqual(out[0],{t:T0,o:7000.25,h:7000.25,l:7000,c:7000.25,v:10,sellAtBid:5,buyAtAsk:5,trades:3,
  src:'LIVE',aggressorQty:8,inferredQty:2,unclassifiedQty:0,partialStart:true});   // 8 exchange-flagged + 2 BBO-inferred (estimate)
 assert.equal(b.stats().skippedSnapshot,1);assert.equal(b.stats().unknownAggressor,1);
 assert.deepEqual(b.tick(T0+60+61),[]);assert.equal(b.tick(T0+120+2).length,1,'wall clock closes the open minute');
});

test('parity: live core with replay cadence draws the same lines as replayLiquidityMap',()=>{
 const mins=sweepDay();const zones=parseOwnerZones('7040.00-7060.00');
 const rep=replayLiquidityMap(mins,{everyMin:30,ownerZones:zones});
 const core=createLiveCore({...parity,ownerZones:zones});for(const m of mins)core.onMinute(m);
 const cps=core.checkpoints();assert.ok(cps.length>=4);
 for(const cp of cps){const r=rep.find(x=>x.time===cp.time);assert.ok(r,'replay has checkpoint '+cp.time);
  assert.deepEqual(cp.lines,r.lines,'lines differ at '+cp.time);assert.equal(cp.noLineReason,r.noLineReason)}
});

test('snapshot: 7000 card carries sweep history, owner full-body rule and invalidation; far levels show distance',()=>{
 const core=createLiveCore({profileSession:'RTH'});let s,at60;sweepDay().forEach((m,i)=>{s=core.onMinute(m);if(i===60)at60=s});
 assert.equal(s.schema,'engine18.live.v2');assert.equal(s.orderBook,'NOT_CONNECTED_V1');
 const c=s.lines.find(x=>x.price===7000);assert.ok(c,'7000 drawn');
 assert.equal(c.side,'BUY');assert.equal(c.state,'SWEPT_AND_HELD');
 assert.ok(c.defenseHistory.some(h=>h.type==='SWEEP_RECLAIMED_SUPPORT'));
 assert.match(c.invalidation,/Break = completed 5-min full-body close below 7000; 1-min full-body close below = defense failing/);
 assert.ok(['DEFENDED','UNDEFENDED','BROKEN'].includes(c.vote));assert.equal(typeof c.strengthExOwnerZone,'number');
 assert.ok(Array.isArray(s.votes)&&s.votes.some(v=>v.kind==='MAP_LINE'&&v.price===c.price));
 assert.ok(c.ownerBreakRule.fullBodyCloseBeyondAt,'minute 16 opened and closed below 7000');
 assert.equal(c.currentFlowRead,null);assert.match(c.currentFlowNote,/pts away/);
 assert.equal(at60.trend.lows,'RISING');assert.equal(s.trend.lows,'MIXED','flat at the end');assert.equal(s.last15.minutes.length,15);
 for(const l of s.lines)assert.ok(l.distancePts>=8);
 assert.ok(s.lines.filter(l=>l.side==='BUY').length<=2&&s.lines.filter(l=>l.side==='SELL').length<=2);
});

test('current read: no-defense warning fires and stays on the panel for the memory window',()=>{
 const core=createLiveCore();let p=7050,s;
 for(let i=0;i<60;i++){const c=p-(i>=50?3:0.25*(i%2?1:-1));s=core.onMinute({t:T0+i*60,o:p,h:Math.max(p,c)+0.5,l:Math.min(p,c)-0.5,c,v:1000,
  buyAtAsk:i>=50?700:500,sellAtBid:i>=50?300:500});p=c}
 assert.equal(s.currentRead.tone,'WARNING');assert.match(s.currentRead.type,/NO_DEFENSE/);
 assert.ok(s.currentRead.activeReads.length>=1);
});

test('all session hours: overnight minutes work; a halt gap starts a new session and arms prior-session high/low',()=>{
 const core=createLiveCore({profileSession:'SESSION'});const night=1795617000-12*3600; // 02:30 UTC
 let s;for(let i=0;i<40;i++)s=core.onMinute({t:night+i*60,o:7100,h:7101+(i===5?9:0),l:7099-(i===7?9:0),c:7100,v:100,buyAtAsk:50,sellAtBid:50});
 assert.equal(s.session.mode,'SESSION');assert.equal(s.session.minutes,40);assert.notEqual(s.noLineReason,undefined);
 const after=night+40*60+3600; // 1-hour halt
 s=core.onMinute({t:after,o:7100,h:7101,l:7099,c:7100,v:100,buyAtAsk:50,sellAtBid:50});
 assert.deepEqual([s.session.priorDay.high,s.session.priorDay.low],[7110,7090]);assert.equal(s.session.minutes,1);
});

test('worker end-to-end: parsed Rithmic messages -> minutes -> snapshot; strictly increasing guard',()=>{
 const w=createLiveWorker({profileSession:'SESSION'});let snap=null;
 for(let i=0;i<45;i++){const ts=(T0+i*60+5)*1e6;
  w.ingest({kind:'BBO',presence:3,bid:7000+i*0.25,ask:7000.25+i*0.25,ts});
  snap=w.ingest({kind:'TRADE',presence:1,price:7000+i*0.25,size:10,aggressor:i%2?1:2,ts})??snap}
 assert.ok(snap);assert.equal(snap.schema,'engine18.live.v2');assert.equal(w.stats().trades,45);
 assert.throws(()=>w.core.onMinute({t:T0,o:1,h:1,l:1,c:1,v:1,buyAtAsk:0,sellAtBid:0}),/increasing/);
});

test('runner + endpoint: OFF by default (404), GET only, warming-up then live snapshot; no sockets opened',async()=>{
 const {createLiveRunner,createLiveHttpHandler,LIVE_ENDPOINT_PATH,loadOwnerZones}=await import('../logic/engine18/engine18LiveRunner.js');
 assert.ok(Array.isArray(loadOwnerZones()));
 let tickFn=null;const r=createLiveRunner({workerParams:{ownerZones:[]},setIntervalImpl:f=>{tickFn=f;return 1},clearIntervalImpl:()=>{tickFn=null}});
 const res=()=>({code:null,body:null,writeHead(c){this.code=c},end(b){this.body=b??null}});
 const off=createLiveHttpHandler({getSnapshot:()=>r.snapshot(),env:{}});
 let x=res();assert.equal(off({url:LIVE_ENDPOINT_PATH,method:'GET'},x),true);assert.equal(x.code,404);
 assert.equal(off({url:'/other',method:'GET'},res()),false);
 const on=createLiveHttpHandler({getSnapshot:()=>r.snapshot(),getHealth:()=>r.health(),env:{ENGINE18_LIVE_ENDPOINT_ENABLED:'YES'}});
 x=res();on({url:LIVE_ENDPOINT_PATH,method:'POST'},x);assert.equal(x.code,405);
 x=res();on({url:LIVE_ENDPOINT_PATH,method:'GET'},x);assert.equal(JSON.parse(x.body).status,'WARMING_UP');
 r.start();assert.ok(tickFn);
 for(let i=0;i<3;i++)r.onMessage({kind:'TRADE',presence:1,price:7000,size:1,aggressor:1,ts:(T0+i*60)*1e6});
 x=res();on({url:LIVE_ENDPOINT_PATH+'?x=1',method:'GET'},x);const body=JSON.parse(x.body);
 assert.equal(body.status,'LIVE');assert.equal(body.snapshot.schema,'engine18.live.v2');assert.equal(body.health.messages,3);
 r.stop();assert.equal(tickFn,null);
});

// ---- Dec 3: session rollover, prior-session labels, WATCH lines ----
test('session rollover is time-based: rolls at the 16:00 MST open with NO gap, and across two halts with gaps',()=>{
 const open1=Date.UTC(2026,10,30,23,0)/1000; // Mon Nov 30 16:00 MST = 23:00Z (17:00 Chicago)
 const core=createLiveCore({profileMinMinutes:5});
 const bar=(t,p)=>({t,o:p,h:p+1,l:p-1,c:p,v:100,sellAtBid:50,buyAtAsk:50});
 // continuous minutes 22:50Z..23:10Z (no halt gap): must still roll at 23:00Z
 for(let t=open1-600;t<open1+600;t+=60)core.onMinute(bar(t,7400));
 let s=core.snapshot();assert.equal(s.session.start,open1);assert.equal(s.session.sessionsSeen,2);
 // daily halt 22:00-23:00Z next day (gap), then open
 const open2=open1+86400;for(let t=open2-7200;t<open2-3600;t+=60)core.onMinute(bar(t,7410));
 for(let t=open2;t<open2+600;t+=60)core.onMinute(bar(t,7420));
 s=core.snapshot();assert.equal(s.session.start,open2);assert.equal(s.session.sessionsSeen,3);
 assert.equal(s.session.minutes,10,'session minutes reset at the open');
});

test('WATCH lines: nearest owner zone edge below/above price when no drawn line on that side; never proof',()=>{
 const zones=parseOwnerZones('| NEG 7325.25-7378.50\n| NEG 7159.25-7205.75\n| NEG 7420.25-7445.25');
 const core=createLiveCore({profileMinMinutes:5,ownerZones:zones});
 const t0=Date.UTC(2026,11,3,12,0)/1000;
 for(let i=0;i<40;i++){const p=7324+(i%2)*0.25;core.onMinute({t:t0+i*60,o:p,h:p+0.5,l:p-0.5,c:p,v:100,sellAtBid:60,buyAtAsk:40})}
 const s=core.snapshot();const below=s.watchLines.find(w=>w.side==='BUY');
 assert.ok(below,'a WATCH line below price');assert.equal(below.price,7205.75);assert.equal(below.edge,'top');
 assert.equal(below.countsAsProof,false);assert.match(below.label,/^WATCH 7205.75 · zone top · untested$/);
 const above=s.watchLines.find(w=>w.side==='SELL');
 if(!s.lines.some(l=>l.price>s.price)){assert.ok(above);assert.equal(above.price,7325.25)}
});

test('minute flow (Dec 13 + 18D Dec 15): provenance, estimate split, invalid totals rejected, completed minutes only',async()=>{
 const {minuteFlowBars}=await import('../logic/engine18/engine18LiveWorker.js');
 // LIVE minute: 9 flagged + 2 inferred + 1 unclassified = 12
 const live={t:T0,o:1,h:2,l:0.5,c:1.5,v:12,buyAtAsk:8,sellAtBid:3,src:'LIVE',aggressorQty:9,inferredQty:2,unclassifiedQty:1,partialStart:false};
 assert.deepEqual(minuteFlowBars([live]),[{t:T0+60,o:1,h:2,l:0.5,c:1.5,v:12,src:'LIVE',coverage:'FULL',flowValid:true,flowInvalidReason:null,
  buyAtAsk:8,sellAtBid:3,delta:5,unclassified:1,aggressorQty:9,inferredQty:2}]);
 // HISTORY minute keeps its source; no live split
 const h=minuteFlowBars([{t:T0,o:1,h:1,l:1,c:1,v:10,buyAtAsk:6,sellAtBid:3,src:'HISTORY'}])[0];
 assert.deepEqual([h.src,h.flowValid,h.delta,h.unclassified,h.aggressorQty,h.inferredQty],['HISTORY',true,3,1,null,null]);
 // 18D example: v=10, buy=12, sell=3 -> rejected, not hidden
 const bad=minuteFlowBars([{t:T0,o:1,h:1,l:1,c:1,v:10,buyAtAsk:12,sellAtBid:3,src:'HISTORY'}])[0];
 assert.deepEqual([bad.flowValid,bad.flowInvalidReason,bad.buyAtAsk,bad.sellAtBid,bad.delta,bad.unclassified],[false,'CLASSIFIED_EXCEEDS_TOTAL',null,null,null,null]);
 assert.equal(minuteFlowBars([{...live,sellAtBid:-1}])[0].flowInvalidReason,'NEGATIVE_QTY');
 assert.equal(minuteFlowBars([{...live,unclassifiedQty:5}])[0].flowInvalidReason,'SPLIT_MISMATCH');
 assert.equal(minuteFlowBars([{...live,v:null}])[0].flowInvalidReason,'MISSING_TOTALS');
 assert.equal(minuteFlowBars([{...live,partialStart:true}])[0].coverage,'PARTIAL_START');
 assert.deepEqual(minuteFlowBars([{t:'x'},null,{...live,t:T0+7},{...live,t:-60}]),[],'non-minute timestamps dropped');
 // Worker: flagged + BBO-inferred + unclassified trades; first minute is PARTIAL_START
 const w=createLiveWorker({profileSession:'SESSION'});
 for(let i=0;i<45;i++){const ts=(T0+i*60+5)*1e6;
  w.ingest({kind:'BBO',presence:3,bid:7000,ask:7000.25,ts});
  w.ingest({kind:'TRADE',presence:1,price:7000.25,size:7,aggressor:1,ts});
  w.ingest({kind:'TRADE',presence:1,price:7000,size:3,aggressor:2,ts:ts+1000});
  w.ingest({kind:'TRADE',presence:1,price:7000.25,size:2,ts:ts+2000});       // no flag, at ask -> inferred buy
  w.ingest({kind:'BBO',presence:3,bid:6999,ask:7001,ts:ts+2500});
  w.ingest({kind:'TRADE',presence:1,price:7000,size:1,ts:ts+3000})}         // no flag, inside spread -> unclassified
 const snap=w.snapshot();assert.ok(snap);
 assert.equal(snap.recentBars.length,5);
 assert.deepEqual(snap.recentBars.map(b=>b.t),[...snap.recentBars.map(b=>b.t)].sort((a,b)=>a-b),'ascending');
 assert.ok(snap.recentBars.every(b=>b.t<=snap.t),'only completed minutes (no lookahead)');
 assert.ok(snap.bar);assert.equal(snap.bar.t,snap.t);
 assert.deepEqual([snap.bar.src,snap.bar.coverage,snap.bar.flowValid,snap.bar.v,snap.bar.buyAtAsk,snap.bar.sellAtBid,snap.bar.delta,snap.bar.aggressorQty,snap.bar.inferredQty,snap.bar.unclassified],
  ['LIVE','FULL',true,13,9,3,6,10,2,1]);
 const first=minuteFlowBars(w.core?.recentMinutes?.(600)??[])[0];if(first)assert.equal(first.coverage,'PARTIAL_START');
});
