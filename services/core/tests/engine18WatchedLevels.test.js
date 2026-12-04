import test from 'node:test';
import assert from 'node:assert/strict';
import {createWatchedLevels,validateWatchedLevel,parseWatchedLevelsConfig,restingOrdersAt} from '../logic/engine18/engine18WatchedLevels.js';
import {createLiveCore} from '../logic/engine18/engine18LiveWorker.js';
import {createLiveHttpHandler,loadWatchedLevels} from '../logic/engine18/engine18LiveRunner.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// SYNTHETIC fixture shaped like the Nov 30 B sweeps (no licensed data): B = 7374.50 resistance,
// a 0.75-pt poke at "10:55" reclaimed at once, then a run to 7379.50 at "11:19" with three full-body
// 1-min closes above B, back below by "11:22" and holding.
const MST0=Date.UTC(2026,10,30,17,0)/1000;            // 10:00 MST = 17:00Z
const at=(hh,mm)=>MST0+((hh-10)*60+mm)*60;
const B=7374.5;
function sweepDay(){
 const rows=[ // [hh,mm,o,h,l,c,buy,sell]
  [10,50,7366,7368,7365,7367,500,500],[10,51,7367,7369,7366,7368,500,500],[10,52,7368,7370,7367,7369,500,500],
  [10,53,7369,7370,7367,7368,500,500],[10,54,7368,7372,7368,7372,1900,2600],
  [10,55,7372,7375.25,7370.5,7370.75,2100,2400],     // poke above B, closes back below
  [10,56,7371,7371.25,7368,7369.75,1900,1500],[10,57,7369.75,7371,7367.75,7369.25,1300,1100],
  [10,58,7369.25,7373,7368.5,7372,1100,1400],[10,59,7372,7373.5,7370.75,7370.75,1500,1500],
 ];
 for(let mm=0;mm<17;mm++){const c=7368+((mm%4)-1.5);rows.push([11,mm,c,c+1.5,c-1.5,c,900,900])}
 rows.push([11,17,7365.5,7372.25,7365.5,7372.25,1000,1200]);
 rows.push([11,18,7372.25,7377,7371.75,7375.75,1240,1890]);   // close above, open below (not full body)
 rows.push([11,19,7375.75,7379.5,7375.5,7377.5,1320,1510]);   // full body above, high 7379.50
 rows.push([11,20,7377.5,7378.75,7375.75,7376.5,1000,830]);   // full body above
 rows.push([11,21,7376.25,7376.75,7373.25,7375,1150,890]);   // full body above
 rows.push([11,22,7374.75,7375.25,7373.25,7374.25,730,550]); // back below
 rows.push([11,23,7374.25,7374.25,7369.5,7371,870,720]);
 for(let mm=24;mm<=59;mm++){const c=7371-(mm-24)*0.4;rows.push([11,mm,c,c+1,c-1,c,800,700])}
 return rows.map(([hh,mm,o,h,l,c,b,s])=>({t:at(hh,mm),o,h,l,c,v:b+s,buyAtAsk:b,sellAtBid:s}));
}
const LEVEL_B={id:'E22_MICRO_W2_B',price:B,side:'RESISTANCE',source:'E22_WAVE_B',degree:'Micro',label:'B',armedAt:'2026-11-30T09:00:00Z'};

test('B sweep fixture: two sweep-and-reclaims, extreme 7379.50, owner full-body reading, state SWEPT_AND_HELD',()=>{
 const w=createWatchedLevels();w.add(LEVEL_B);
 for(const m of sweepDay())w.onMinute(m);
 const [b]=w.snapshot();
 assert.equal(b.state,'SWEPT_AND_HELD');
 assert.equal(b.sweepCount,1);assert.equal(b.pokeCount,1); // Nov 30 counting rule: the 10:55 sweep went only 0.75 pt through -> poke
 assert.equal(b.sweepExtreme,7379.5);
 const [s1,s2]=b.sweeps.filter(s=>s.classification==='SWEEP_RECLAIMED');
 assert.equal(s1.penetratedAt,'10:55');assert.equal(s1.penetrationPts,0.75);
 assert.deepEqual(s1.ownerRule.fullBodyClosesBeyond,[]);
 assert.equal(s2.extreme,7379.5);assert.equal(s2.penetrationPts,5);
 assert.deepEqual(s2.ownerRule.fullBodyClosesBeyond,['11:19','11:20','11:21']);
 assert.match(s2.ownerRule.reading,/failed: reclaimed/);
 assert.ok(s2.flowWhileBeyond&&Number.isFinite(s2.flowWhileBeyond.delta));
 assert.equal(b.restingOrders,null);assert.equal(b.restingOrdersReason,'ORDER_BOOK_NOT_LIVE');
 assert.deepEqual(b.restingOrdersBand,{lo:7374.5,hi:7379.5});
 assert.match(b.invalidation,/Break = completed 5-min full-body close above 7374.5; 1-min full-body close above = defense failing/);
 // Owner rule Nov 30: the 1-min full-body closes above B were an early warning, not a break; no completed
 // 5-min full-body close above occurred, so B's vote stays DEFENDED.
 assert.equal(b.vote,'DEFENDED');assert.equal(b.voteEvidence.break5At,null);assert.ok(!b.voteWarnings.includes('DEFENSE_FAILING'));
 assert.ok(!/\b(buy|sell|short|long)\b/i.test(b.title));       // confirmation only wording on the title
});

test('no lookahead: a level armed after the sweeps sees nothing; a level added late replays only after armedAt',()=>{
 const w=createWatchedLevels();
 for(const m of sweepDay())w.onMinute(m);
 w.add({...LEVEL_B,id:'LATE',armedAt:at(11,40)});
 w.add({...LEVEL_B,id:'EARLY',armedAt:at(10,0)});
 const s=Object.fromEntries(w.snapshot().map(x=>[x.id,x]));
 assert.equal(s.LATE.sweepCount,0);assert.equal(s.LATE.state,'ARMED');
 assert.equal(s.EARLY.sweepCount,1);assert.equal(s.EARLY.pokeCount,1);
 assert.throws(()=>validateWatchedLevel({...LEVEL_B,price:7374.3}),/tick-aligned/);
 assert.throws(()=>validateWatchedLevel({...LEVEL_B,side:'UP'}),/side/);
 assert.throws(()=>validateWatchedLevel({...LEVEL_B,armedAt:null}),/armedAt/);
});

test('accepted beyond -> BROKEN_FLIP; expiry; support mirror',()=>{
 const w=createWatchedLevels();
 w.add({id:'R',price:7300,side:'RESISTANCE',source:'X',armedAt:at(9,0)});
 w.add({id:'S',price:7290,side:'SUPPORT',source:'X',armedAt:at(9,0),expiresAt:at(10,5)});
 const bars=[];for(let i=0;i<20;i++){const c=i<3?7296+i:7304+(i%2);bars.push({t:at(10,i),o:c-1,h:c+1,l:c-1.5,c,v:100,buyAtAsk:60,sellAtBid:40})}
 for(const m of bars)w.onMinute(m);
 const s=Object.fromEntries(w.snapshot().map(x=>[x.id,x]));
 assert.equal(s.R.state,'BROKEN_FLIP');
 assert.equal(s.S.state,'EXPIRED');
});

test('flip rule: 2 completed 5m full-body closes through -> side flips and the level re-arms (Dec 3, 7374.50)',()=>{
 const w=createWatchedLevels({flipOnBreak:true});w.add({id:'B',price:7374.5,side:'RESISTANCE',source:'E22_WAVE_B',armedAt:at(9,0)});
 const bars=[];for(let i=0;i<40;i++){const c=i<10?7370:7380+i*0.25;bars.push({t:at(10,i),o:c-0.5,h:c+1,l:c-1,c,v:100,buyAtAsk:60,sellAtBid:40})}
 for(const m of bars)w.onMinute(m);
 const b=w.snapshot()[0];
 assert.equal(b.side,'SUPPORT');assert.equal(b.originalSide,'RESISTANCE');assert.equal(b.flips.length,1);
 assert.equal(b.flips[0].to,'SUPPORT');assert.match(b.title,/flipped to support/);assert.match(b.invalidation,/close below 7374.5/);
 // later dip back through as support: new events are tracked on the new side
 for(let i=40;i<50;i++){const c=7378-(i-40)*0.5;w.onMinute({t:at(10,i),o:c+0.5,h:c+1,l:c-1,c,v:100,buyAtAsk:40,sellAtBid:60})}
 assert.equal(w.snapshot()[0].side,'SUPPORT');
});

test('live core carries watchedLevels in the snapshot (separate from the map 2+2 / 8-pt rule)',()=>{
 const core=createLiveCore({watchedLevels:[LEVEL_B,{id:'BAD',price:1,side:'X'}],profileMinMinutes:5});
 let snap=null;for(const m of sweepDay())snap=core.onMinute(m);
 const b=snap.watchedLevels.find(x=>x.id==='E22_MICRO_W2_B');
 assert.equal(b.state,'SWEPT_AND_HELD');
 assert.ok(snap.watchedLevelErrors.length===1);
 // add at runtime: replays the session minutes held in memory
 core.addWatchedLevel({id:'E22_FIB',price:7350,side:'SUPPORT',source:'E22_FIB_618',armedAt:at(10,0)});
 assert.ok(core.snapshot().watchedLevels.some(x=>x.id==='E22_FIB'));
});

test('config loader: contract guard and file format',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wl-'));const f=path.join(dir,'w.json');
 fs.writeFileSync(f,JSON.stringify({contract:'ESZ6',levels:[LEVEL_B]}));
 assert.equal(loadWatchedLevels({path:f,contract:'ESZ6'}).levels.length,1);
 assert.equal(loadWatchedLevels({path:f,contract:'ESH7'}).levels.length,0);
 const repo=loadWatchedLevels({contract:'ESZ6'});assert.equal(repo.error,null);
 assert.ok(repo.levels.some(l=>l.id==='E22_MICRO_W2_B'&&l.price===7374.5&&l.side==='RESISTANCE'));
 assert.throws(()=>parseWatchedLevelsConfig({}),/levels array/);
});

test('HTTP: GET watched levels; POST push disabled by default and token-gated when enabled',async()=>{
 const added=[];const mk=env=>createLiveHttpHandler({getSnapshot:()=>null,getWatched:()=>({levels:[{id:'B'}]}),
  addWatched:x=>{added.push(x.id);return x.id},env:{ENGINE18_LIVE_ENDPOINT_ENABLED:'YES',...env},corsOrigins:['https://frye-dashboard.onrender.com']});
 const call=(h,{method='GET',url='/engine18/watched-levels',headers={},body=null})=>new Promise(resolve=>{
  const listeners={};const req={method,url,headers,on:(e,f)=>{listeners[e]=f},destroy(){}};
  const res={code:null,headers:null,writeHead(c,hd){this.code=c;this.headers=hd},end(b){resolve({code:this.code,body:b?JSON.parse(b):null})}};
  h(req,res);if(body!==null){listeners.data?.(body);listeners.end?.()}});
 const off=mk({});
 assert.deepEqual((await call(off,{})).body,{levels:[{id:'B'}]});
 assert.equal((await call(off,{method:'POST',body:'{}'})).code,403);
 const on=mk({ENGINE18_WATCHED_LEVELS_PUSH_ENABLED:'YES',ENGINE18_WATCHED_LEVELS_TOKEN:'t0k'});
 assert.equal((await call(on,{method:'POST',headers:{authorization:'Bearer nope'},body:'{}'})).code,403);
 const ok=await call(on,{method:'POST',headers:{authorization:'Bearer t0k'},body:JSON.stringify({levels:[{...LEVEL_B,id:'PUSHED'}]})});
 assert.equal(ok.code,200);assert.deepEqual(added,['PUSHED']);
 const bad=await call(on,{method:'POST',headers:{authorization:'Bearer t0k'},body:JSON.stringify({levels:[{...LEVEL_B,price:1.1}]})});
 assert.equal(bad.code,400);
});

test('restingOrders design: huge order level needs relative size >= 3x and persistence; quality always labeled',()=>{
 const base={level:7374.5,band:{lo:7374.5,hi:7379.5},touch:7361,depthByDistance:()=>20,tick:0.25};
 const book=[{price:7375,qty:400,orders:30},{price:7377,qty:100,orders:8},{price:7390,qty:900,orders:5}];
 const q={state:'RECONCILED',label:'EMPIRICALLY_RECONCILED_UNVERIFIED'};
 const r=restingOrdersAt({...base,bookLevels:book,quality:q,history:[1,1,1]});
 assert.equal(r.value.qty,500);assert.equal(r.value.hugeOrderLevel,true);assert.equal(r.value.quality.label,'EMPIRICALLY_RECONCILED_UNVERIFIED');
 assert.equal(restingOrdersAt({...base,bookLevels:book,quality:q,history:[]}).value.hugeOrderLevel,false);   // not persisted yet
 assert.equal(restingOrdersAt({...base,bookLevels:book,quality:{state:'STALE'}}).value,null);
 assert.equal(restingOrdersAt({...base,bookLevels:[{price:7375,qty:10,orders:2}],quality:q,history:[1,1,1]}).value.hugeOrderLevel,false);
});

test('relative ratings: x normal vs prior session minutes, imbalance, absorption; baseline stated; none without enough minutes',()=>{
 const w=createWatchedLevels();
 w.add({id:'B',price:B,side:'RESISTANCE',source:'E22_WAVE_B',armedAt:at(10,0)});
 for(const m of sweepDay())w.onMinute(m);
 const d=w.snapshot().find(x=>x.id==='B');
 const [s1,s2]=d.sweeps.filter(s=>s.classification==='SWEEP_RECLAIMED');
 // first sweep at 10:55 has only 5 prior session minutes -> no baseline, no invented ratio
 assert.equal(s1.relative.xNormal,null);assert.equal(s1.relative.baseline.basis,'NOT_ENOUGH_SESSION_MINUTES');
 // second sweep: baseline = median of prior session minutes (mostly 1,800/min), rated against it
 const r=s2.relative;
 assert.ok(r.baseline.minutes>=15&&/median 1-min volume of the prior \d+ session minutes/.test(r.baseline.basis));
 assert.equal(r.volPerMin,Math.round(s2.flowWhileBeyond.volume/s2.flowWhileBeyond.minutes));
 assert.ok(r.xNormal>1&&['NORMAL','HEAVY','EXTREME'].includes(r.tier));
 assert.equal(r.imbalancePct,Math.round(Math.abs(s2.flowWhileBeyond.delta)/s2.flowWhileBeyond.volume*100));
 assert.ok(typeof r.absorbed==='boolean');
 // combined summary present, rated on the latest baseline
 assert.ok(d.actionSummary&&d.actionSummary.volume===s1.flowWhileBeyond.volume+s2.flowWhileBeyond.volume);
 assert.equal(d.actionSummary.baseline.volMedPerMin,r.baseline.volMedPerMin);
});
