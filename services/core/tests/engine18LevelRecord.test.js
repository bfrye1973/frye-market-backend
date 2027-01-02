import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import {compactRecord,appendRecord,readRecords,pruneRecords,startLevelRecorder,utcDate,LEVEL_RECORD_SCHEMA} from '../logic/engine18/engine18LevelRecord.js';
import {makeEngine18LevelRecordRouter} from '../routes/engine18LevelRecord.js';

const T=1796071200; // synthetic
const resp=t=>({status:'LIVE',health:{phase:'STREAMING',connected:true,reconnects:0,contract:'ESZ6',lastTradeAt:'x'},
 snapshot:{schema:'engine18.live.v2',t,time:'14:00 MST',price:7360,rules:{breakRule:'Break = completed 5-min full-body close beyond'},
  lines:[{id:'L29272',side:'BUY',homeSide:'BUY',price:7318,state:'SWEPT_AND_HELD',vote:'DEFENDED',voteWarnings:[],strength:2,
   strengthExOwnerZone:2,sources:['PROVEN','REFERENCE'],independentSourceTypes:['PROVEN','REFERENCE'],underTest:false,
   firstSeenT:T-9000,lastProofT:T-5000,sweepsCounted:2,pokes:0,distancePts:42,insideOwnerZones:['NEG 7290-7348'],
   voteEvidence:{break5At:null,defenseFailingAt:null},defenseHistory:[{big:'x'.repeat(500)}]}],
  watchedLevels:[{id:'B',price:7374.5,side:'RESISTANCE',source:'E22_WAVE_B',state:'SWEPT_AND_HELD',vote:'DEFENDED',voteWarnings:[],
   sweepCount:2,pokeCount:1,sweepExtreme:7379.5,distancePts:14.5,sweeps:[{classification:'SWEEP_RECLAIMED',penetratedAt:'11:18',resolvedAt:'11:23',extreme:7379.5,penetrationPts:5}],
   voteEvidence:{break5At:null,defenseFailingAt:null}}],
  currentRead:{tone:'NEUTRAL',type:null},profile:{poc:7355,vah:7366,val:7337,bins:[1,2,3]}}});
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'e18rec-'));

test('compactRecord keeps levels/states/votes/times only (no card text, no profile bins, no raw data)',()=>{
 const r=compactRecord(resp(T),{recordedAt:T+5});
 assert.equal(r.schema,LEVEL_RECORD_SCHEMA);assert.equal(r.t,T);assert.equal(r.contract,'ESZ6');
 assert.equal(r.lines[0].vote,'DEFENDED');assert.equal(r.lines[0].strengthExOwnerZone,2);assert.equal(r.lines[0].lastProofT,T-5000);
 assert.equal(r.watched[0].lastSweep.extreme,7379.5);assert.deepEqual(r.profile,{poc:7355,vah:7366,val:7337});
 const txt=JSON.stringify(r);assert.ok(!txt.includes('defenseHistory'));assert.ok(!txt.includes('bins'));assert.ok(txt.length<3000);
 assert.equal(compactRecord({status:'WARMING_UP',snapshot:null}),null);
});

test('append / read by UTC date and by range; prune keeps the retention window',async()=>{
 const dir=tmp();
 await appendRecord(dir,compactRecord(resp(T)));await appendRecord(dir,compactRecord(resp(T+60)));
 const byDate=await readRecords(dir,{date:utcDate(T)});assert.equal(byDate.records.length,2);
 const byRange=await readRecords(dir,{from:T+30,to:T+90});assert.deepEqual(byRange.records.map(r=>r.t),[T+60]);
 await assert.rejects(readRecords(dir,{from:T,to:T+8*86400}),/max 7 days/);
 await assert.rejects(readRecords(dir,{date:'../x'}),/YYYY-MM-DD/);
 fs.writeFileSync(path.join(dir,'2020-01-01.jsonl'),'{}\n');
 assert.equal(await pruneRecords(dir,{keepDays:120,now:T*1000}),1);assert.ok(fs.existsSync(path.join(dir,utcDate(T)+'.jsonl')));
});

test('collector: OFF by default; when enabled writes one record per new snapshot minute and swallows errors',async()=>{
 const off=startLevelRecorder({env:{}});assert.equal(off.status().enabled,false);assert.equal(await off.tickOnce(),null);
 const dir=tmp();let t=T,fail=false;const logs=[];
 const fetchImpl=async()=>{if(fail)throw Error('down');return {ok:true,json:async()=>resp(t)}};
 const rec=startLevelRecorder({env:{ENGINE18_LEVEL_RECORD_ENABLED:'YES',ENGINE18_LEVEL_RECORD_DIR:dir},fetchImpl,everyMs:3600e3,log:x=>logs.push(x),now:()=>T*1000});
 assert.ok(await rec.tickOnce());assert.equal(await rec.tickOnce(),null);   // same minute -> skipped
 t=T+60;assert.ok(await rec.tickOnce());
 fail=true;assert.equal(await rec.tickOnce(),null);assert.equal(rec.status().errors,1);
 rec.stop();
 const lines=fs.readFileSync(path.join(dir,utcDate(T)+'.jsonl'),'utf8').trim().split('\n');assert.equal(lines.length,2);
});

test('router: read-only endpoint and status',async()=>{
 const dir=tmp();await appendRecord(dir,compactRecord(resp(T)));
 const app=express();app.use('/api/v1',makeEngine18LevelRecordRouter({env:{ENGINE18_LEVEL_RECORD_DIR:dir,ENGINE18_LEVEL_RECORD_ENABLED:'YES'},getStatus:()=>({written:1})}));
 const srv=http.createServer(app);await new Promise(r=>srv.listen(0,r));const port=srv.address().port;
 const get=async u=>{const r=await fetch(`http://127.0.0.1:${port}${u}`);return {code:r.status,body:await r.json()}};
 const a=await get('/api/v1/engine18/level-record?date='+utcDate(T));assert.equal(a.code,200);assert.equal(a.body.count,1);
 const b=await get('/api/v1/engine18/level-record?date=bad');assert.equal(b.code,400);
 const c=await get('/api/v1/engine18/level-record/status');assert.equal(c.body.enabled,true);assert.equal(c.body.collector.written,1);
 srv.close();
});

test('minute flow (Dec 13 + 18D Dec 15): exact primary minute, strict recentBars, provenance kept, bad flow rejected',()=>{
 const fb=(t,o={})=>({t,o:7359,h:7361,l:7358,c:7360,v:900,src:'LIVE',coverage:'FULL',flowValid:true,flowInvalidReason:null,
  buyAtAsk:600,sellAtBid:250,delta:350,unclassified:50,aggressorQty:800,inferredQty:50,extra:'x'.repeat(200),...o});
 const x=resp(T);x.snapshot.bar=fb(T);x.snapshot.recentBars=[fb(T-120),fb(T),fb(T-60),fb(T-60),fb(T+60),fb(T-30),fb(T-300),fb(T-240),fb(T-180)];
 const r=compactRecord(x);
 assert.deepEqual(r.bar,{t:T,o:7359,h:7361,l:7358,c:7360,v:900,src:'LIVE',coverage:'FULL',flowValid:true,flowInvalidReason:null,
  buyAtAsk:600,sellAtBid:250,delta:350,unclassified:50,aggressorQty:800,inferredQty:50});
 assert.deepEqual(r.recentBars.map(b=>b.t),[T-240,T-180,T-120,T-60,T],'sorted, deduped, <= t, minute-aligned, max 5');
 assert.ok(!JSON.stringify(r).includes('extra'));
 // future or mismatched primary bar is never stored
 const fut=resp(T);fut.snapshot.bar=fb(T+60);assert.equal(compactRecord(fut).bar,null);
 const old=resp(T);old.snapshot.bar=fb(T-60);assert.equal(compactRecord(old).bar,null);
 // worker-flagged invalid flow stays invalid; recorder re-check catches impossible arithmetic
 const inv=resp(T);inv.snapshot.bar=fb(T,{flowValid:false,flowInvalidReason:'CLASSIFIED_EXCEEDS_TOTAL',buyAtAsk:null,sellAtBid:null,delta:null});
 assert.deepEqual([compactRecord(inv).bar.flowValid,compactRecord(inv).bar.flowInvalidReason,compactRecord(inv).bar.delta],[false,'CLASSIFIED_EXCEEDS_TOTAL',null]);
 const lie=resp(T);lie.snapshot.bar=fb(T,{v:10,buyAtAsk:12,sellAtBid:3,delta:9});
 const lb=compactRecord(lie).bar;assert.deepEqual([lb.flowValid,lb.flowInvalidReason,lb.buyAtAsk,lb.delta,lb.c],[false,'RECORDER_CHECK_FAILED',null,null,7360]);
 const nov=resp(T);nov.snapshot.bar=fb(T,{flowValid:undefined});assert.equal(compactRecord(nov).bar.flowInvalidReason,'NOT_VALIDATED');
 // old worker without the fields
 const o2=compactRecord(resp(T));assert.equal(o2.bar,null);assert.deepEqual(o2.recentBars,[]);
});
