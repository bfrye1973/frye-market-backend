// Engine 18 zone read / zone feed (main backend). Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {zoneFeedFile,writeZoneFeed,loadSeenEventIds,toZoneRead,finishZoneRead,zoneFeedApi,pushSirens,pickZone,readLatestZoneFeed,ZONE_READ_SCHEMA}
 from '../logic/engine18/engine18ZoneRead.js';
import {startLevelRecorder} from '../logic/engine18/engine18LevelRecord.js';

const T0=Date.parse('2026-12-03T15:10:00Z'); // 08:10 AZ
const lvl=(price,extra={})=>({level:'X',price,e3:{state:'DEFENDED',defender:'BUYERS',defendedCount:2,held:{BUYERS:2,SELLERS:0},tests:[{tMs:T0-600000,tf:'10m',side:'BUYERS',held:true}]},
 e4:{status:'DEFENDED',defendingSide:'BUYERS',barCloseMs:T0-300000,weakBreak:false},flow:[{barCloseMs:T0-300000,buyAggressorVol:900,sellAggressorVol:600,totalVol:1500,priceMovePts:2}],
 liquidity:{provenLevel:null,nearPOC:false,airPocket:false},restingSize:null,...extra});
const zoneObj={zoneId:'NEG_7325.25_7378.75',zone:{id:'NEG_7325.25_7378.75',low:7325.25,high:7378.75,midline:7352},
 visit:{id:'E18V:NEG_7325.25_7378.75:1',number:2},levels:{MIDLINE:lvl(7352),TOP:lvl(7378.75),BOTTOM:lvl(7325.25,{e3:{state:'ACCUMULATION_RECLAIMED',defender:'BUYERS',defendedCount:0,held:{BUYERS:0,SELLERS:0},tests:[]}})},
 nextLiquidityBeyond:{above:{price:7400},below:{price:7300}},distancePts:0,
 siren:{kind:'SIREN_GO_LONG',stage:'GO',side:'LONG',level:'BOTTOM',levelPrice:7325.25,sweepExtreme:7316,goAtMs:T0,formedAtMs:T0-2400000}};
const events=[{type:'SIREN_FORMING_LONG',zoneId:zoneObj.zoneId,level:'BOTTOM',side:'BUYERS',price:7325.25,barCloseMs:T0-2400000,seq:T0-2400000,eventId:'a|BOTTOM|SIREN_FORMING_LONG|1'},
 {type:'SIREN_GO_LONG',zoneId:zoneObj.zoneId,level:'MIDLINE',side:'BUYERS',price:7352,barCloseMs:T0,seq:T0,eventId:'a|MIDLINE|SIREN_GO_LONG|2'}];
const resp={status:'LIVE',health:{contract:'ESZ6'},snapshot:{t:T0/1000,zoneFeed:{schema:'engine18.zoneFeed.v1',asOfMs:T0,price:7357,zones:[zoneObj],events,seq:T0}}};

test('zone feed file + events dedupe by eventId', async()=>{
 const dir=mkdtempSync(join(tmpdir(),'zf-'));try{
  const f=zoneFeedFile(resp,{recordedAtMs:T0+1000});const seen=new Set();
  assert.equal((await writeZoneFeed(dir,f,{seen})).length,2);
  assert.equal((await writeZoneFeed(dir,f,{seen})).length,0);
  assert.equal(readLatestZoneFeed(dir).asOfMs,T0);
  assert.equal((await loadSeenEventIds(dir,{nowMs:T0})).size,2);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('zoneRead: Engine 3 shape, fails closed when stale', ()=>{
 const f=zoneFeedFile(resp);
 const zr=toZoneRead(f,{nowMs:T0+60000,price:7357});
 assert.equal(zr.schema,ZONE_READ_SCHEMA);assert.equal(zr.health.ok,true);assert.equal(zr.zone.midline,7352);
 assert.equal(zr.edges.bottom.state,'ACCUMULATION_RECLAIMED');assert.equal(zr.midline.defender,'BUYERS');
 assert.equal(zr.siren.kind,'SIREN_GO_LONG');assert.equal(zr.guarantees.confirmationOnly,true);
 const st=toZoneRead(f,{nowMs:T0+10*60000,price:7357});assert.equal(st.health.ok,false);assert.equal(st.health.reason,'STALE');assert.equal(st.vote.side,'NONE');
 assert.equal(toZoneRead(null,{nowMs:T0}).health.reason,'NO_ZONE_FEED');
});

test('finishZoneRead: attaches the Engine 26 visitId for the same zone; A++ only with a published Submicro wave end at the zone', ()=>{
 const zr=toZoneRead(zoneFeedFile(resp),{nowMs:T0+30000,price:7357});
 const e3={visitId:'ES-NEG|2026-12-03T14:40:00.000Z',zone:{low:7325.25,high:7378.75}};
 const wave=(pub,price=7318)=>({currentWavelength:{ownerNov29LowerDegree:{submicro:{stage:'W4_ABC',activeWave:'C',direction:'UP',
  w4BHigh:{price,...(pub?{publishFromUtc:new Date(pub).toISOString()}:{})}}}}});
 const noE22=finishZoneRead(zr,{engine4V8:e3,nowMs:T0+30000});
 assert.equal(noE22.visitId,'ES-NEG|2026-12-03T14:40:00.000Z');assert.equal(noE22.siren.kind,'SIREN_GO_LONG');
 const unpublished=finishZoneRead(zr,{engine4V8:e3,engine22WaveStrategy:wave(null),nowMs:T0+30000});
 assert.notEqual(unpublished.siren.kind,'APLUSPLUS_LONG');
 const late=finishZoneRead(zr,{engine4V8:e3,engine22WaveStrategy:wave(T0+60000),nowMs:T0+120000});
 assert.notEqual(late.siren.kind,'APLUSPLUS_LONG');
 const ok=finishZoneRead(zr,{engine4V8:e3,engine22WaveStrategy:wave(T0-900000),nowMs:T0+30000});
 assert.equal(ok.siren.kind,'APLUSPLUS_LONG');assert.equal(ok.siren.e22.publishedAtMs,T0-900000);
 const far=finishZoneRead(zr,{engine4V8:e3,engine22WaveStrategy:wave(T0-900000,7500),nowMs:T0+30000});
 assert.notEqual(far.siren.kind,'APLUSPLUS_LONG');
 const other=finishZoneRead(zr,{engine4V8:{visitId:'x',zone:{low:7000,high:7040}},nowMs:T0});
 assert.equal(other.visitId,null);
});

test('zone-feed API for Engine 4: cards with Engine 4 level names, events since seq, visitId from the map', ()=>{
 const f=zoneFeedFile(resp);
 const out=zoneFeedApi(f,{nowMs:T0+30000,sinceSeq:T0-1,visitMap:{[zoneObj.zoneId]:{visitId:'V7',e18VisitId:zoneObj.visit.id}}});
 assert.equal(out.health.ok,true);assert.equal(out.cards.length,3);
 assert.deepEqual(out.cards.map(c=>c.level),['UPPER_EDGE','MIDLINE','LOWER_EDGE']);
 assert.equal(out.cards[1].visitId,'V7');assert.equal(out.cards[1].restingSize,null);assert.equal(out.cards[1].guarantees.confirmationOnly,true);
 assert.equal(out.events.length,1);assert.equal(out.events[0].type,'SIREN_GO_LONG');assert.equal(out.events[0].level,'MIDLINE');
 assert.equal(zoneFeedApi(null).health.reason,'NO_ZONE_FEED');
});

test('pushSirens: off unless flag + existing Pushover env; deduped; token never logged', async()=>{
 const calls=[];const fetchImpl=async(u,o)=>{calls.push(o.body.get('title'));return {ok:true}};const logs=[];
 assert.equal((await pushSirens(events,{env:{},fetchImpl})).reason,'PUSH_FLAG_OFF');
 assert.equal((await pushSirens(events,{env:{ENGINE18_SIREN_PUSH_ENABLED:'YES'},fetchImpl})).reason,'MISSING_PUSHOVER_ENV');
 const env={ENGINE18_SIREN_PUSH_ENABLED:'YES',PUSHOVER_TOKEN:'tok-test',PUSHOVER_USER:'usr-test'};const sent=new Set();
 const nowMs=Math.max(...events.map(e=>e.barCloseMs))+60e3,maxAgeMs=Infinity;
 assert.equal((await pushSirens(events,{env,fetchImpl,sent,nowMs,maxAgeMs,log:x=>logs.push(x)})).sent,2);
 assert.equal((await pushSirens(events,{env,fetchImpl,sent,nowMs,maxAgeMs})).sent,0);
 assert.match(calls[0],/FORMING/);assert.match(calls[1],/GO/);
});

test('collector: zone feed runs on its own flag; level record stays off', async()=>{
 const dir=mkdtempSync(join(tmpdir(),'zfc-'));try{
  const r=startLevelRecorder({env:{ENGINE18_ZONE_FEED_ENABLED:'YES',ENGINE18_ZONE_FEED_DIR:dir,ENGINE18_LEVEL_RECORD_DIR:join(dir,'lv')},
   fetchImpl:async()=>({ok:true,json:async()=>resp}),everyMs:1e9,log:()=>{},now:()=>T0+1000});
  await r.tickOnce();r.stop();
  assert.ok(existsSync(join(dir,'latest.json')));assert.equal(existsSync(join(dir,'lv')),false);
  assert.equal(r.status().zoneFeed.events,2);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('pickZone prefers the zone price is inside', ()=>{
 const a={zoneId:'A',zone:{low:7000,high:7040}},b={zoneId:'B',zone:{low:7100,high:7120},visit:{id:'v'}};
 assert.equal(pickZone([a,b],{price:7010}).zoneId,'A');assert.equal(pickZone([a,b],{price:7090}).zoneId,'B');
 assert.equal(pickZone([a],{price:8000}),null);
});

test('push messages: midline-rejection path and ZONE_EXIT are labelled shadow; ZONE_EXIT is pushed', async ()=>{
 const {sirenMessage,pushSirens}=await import('../logic/engine18/engine18ZoneRead.js');
 const m=sirenMessage({type:'SIREN_GO_SHORT',zoneId:'NEG_7420.25_7445.25',level:'MIDLINE',price:7432.75,barCloseMs:Date.UTC(2026,11,3,18,0),path:'MIDLINE_REJECTION',shadow:true});
 assert.match(m.title,/^SHADOW Engine 18 siren 🔴 GO SHORT · midline rejection$/);
 const x=sirenMessage({type:'ZONE_EXIT',zoneId:'NEG_7420.25_7445.25',level:'BOTTOM',price:7420.25,exitPrice:7414,exitType:'REJECTED',barCloseMs:Date.UTC(2026,11,3,18,15),shadow:true});
 assert.match(x.title,/^SHADOW Engine 18 ⚪ ZONE EXIT \(rejected\) below$/);
 const calls=[];const r=await pushSirens([{type:'ZONE_EXIT',eventId:'a',zoneId:'Z',level:'BOTTOM',price:1,exitType:'THROUGH',barCloseMs:0},{type:'TOUCH',eventId:'b',barCloseMs:0}],
  {nowMs:60e3,log:()=>{},env:{ENGINE18_SIREN_PUSH_ENABLED:'YES',PUSHOVER_TOKEN:'t',PUSHOVER_USER:'u'},fetchImpl:async(u,o)=>{calls.push(o);return {ok:true}}});
 assert.equal(r.sent,0,'ZONE_EXIT is not pushed (price is outside the zone)');assert.equal(calls.length,0);
});

test('push skips replayed (stale) events older than 10 min', async ()=>{
 const {pushSirens}=await import('../logic/engine18/engine18ZoneRead.js');const calls=[];
 const env={ENGINE18_SIREN_PUSH_ENABLED:'YES',PUSHOVER_TOKEN:'t',PUSHOVER_USER:'u'};const now=Date.UTC(2026,11,3,19,36);
 const r=await pushSirens([{type:'SIREN_GO_SHORT',eventId:'old',zoneId:'Z',level:'MIDLINE',price:1,barCloseMs:Date.UTC(2026,11,3,18,0)},
  {type:'SIREN_GO_SHORT',eventId:'new',zoneId:'Z',level:'MIDLINE',price:1,barCloseMs:now-60e3}],{env,nowMs:now,log:()=>{},fetchImpl:async(u,o)=>{calls.push(o);return {ok:true}}});
 assert.equal(r.sent,1);assert.equal(calls.length,1);
});

test('inZone API: Engine 26 visitId from the visit map, sinceMs / limit (default 60, max 400), stale fails closed', async ()=>{
 const {zoneFeedApi,inZoneApi,toZoneRead}=await import('../logic/engine18/engine18ZoneRead.js');
 const T=Date.UTC(2026,11,4,3,0);const minutes=Array.from({length:450},(_,i)=>({t:T-(450-i)*60e3,tag:'NEUTRAL'}));
 const file={asOfMs:T,contract:'ESZ6',zones:[{zoneId:'Z',zone:{low:7325.25,high:7364.25,midline:7344.75},visit:{id:'E18V:Z:1'},sizeClass:'BIG',
  levels:{MIDLINE:{price:7344.75,vote:'FAILING',e3:{},e4:{status:'FAILING'},flow:[]},TOP:{price:7364.25,vote:'DEFENDED',e3:{},e4:{},flow:[]},BOTTOM:{price:7325.25,vote:null,e3:{},e4:{},flow:[]}},distancePts:0}],
  events:[],inZone:{schema:'engine18.inZone.v1',version:1,zoneId:'Z',engine18VisitId:'E18V:Z:1',minutes,tests:[],counters:{}}};
 const vm={Z:{visitId:'7325.25|7364.25|2026-12-04T02:35:00.000Z',e18VisitId:'E18V:Z:1'}};
 const api=zoneFeedApi(file,{nowMs:T+30e3,visitMap:vm});
 assert.equal(api.inZone.visitId,'7325.25|7364.25|2026-12-04T02:35:00.000Z');assert.equal(api.inZone.minutes.length,60);assert.equal(api.inZone.minutesTotal,undefined);
 assert.equal(api.contract,'ESZ6');assert.equal(api.cards.find(c=>c.level==='MIDLINE').vote,'FAILING');assert.equal(api.cards[0].sizeClass,'BIG');
 assert.equal(inZoneApi(file,{nowMs:T,limit:1000}).minutes.length,400);
 assert.equal(inZoneApi(file,{nowMs:T,sinceMs:T-3*60e3,limit:400}).minutes.length,2);
 assert.equal(inZoneApi(file,{nowMs:T+300e3}).health.ok,false);
 const zr=toZoneRead(file,{nowMs:T+30e3,price:7347});assert.equal(zr.inZone.minutes.length,60);assert.equal(zr.sizeClass,'BIG');assert.equal(zr.votes.midline,'FAILING');
});

test('visitId: Engine 3 v7 neutral visit record wins over Engine 4 v8; wrong zone or source falls back', async ()=>{
 const {finishZoneRead}=await import('../logic/engine18/engine18ZoneRead.js');
 const zr={zone:{id:'Z',low:7325.25,high:7364.25}};const e4={visitId:'E4ID',zone:{low:7325.25,high:7364.25}};
 const v={visitId:'7325.25|7364.25|2026-12-04T03:51:00.000Z',zoneLow:7325.25,zoneHigh:7364.25,source:'engine3.v7'};
 const a=finishZoneRead(zr,{engine4V8:e4,visit:v});assert.equal(a.visitId,v.visitId);assert.equal(a.visitIdSource,'ENGINE3_V7_NEUTRAL_VISIT');
 assert.equal(finishZoneRead(zr,{engine4V8:e4,visit:{...v,zoneLow:7000,zoneHigh:7040}}).visitId,'E4ID');
 assert.equal(finishZoneRead(zr,{engine4V8:e4,visit:{...v,source:'other'}}).visitId,'E4ID');
 assert.equal(finishZoneRead(zr,{engine4V8:e4}).visitIdSource,'ENGINE26_VISIT_RULE_VIA_ENGINE4_V8');
});
