// Engine 18 zone history for Engine 1 (synthetic only).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {buildZoneHistoryRecords,appendZoneHistory,zoneHistoryApi,rollingProfile,stableIdFor,cmeSessionDate} from '../logic/engine18/engine18ZoneHistory.js';

const T=Date.UTC(2026,11,4,17,0);
const file=(t,price,extra={})=>({asOfMs:t,price,contract:'ESZ6',
 zones:[{zoneId:'NEG_7325.25_7364.25',zone:{low:7325.25,high:7364.25,midline:7344.75},bufferPts:5.85,sizeClass:'BIG',
  levels:{MIDLINE:{price:7344.75,vote:'DEFENDED',e3:{state:'HELD'},e4:{status:'DEFENDED'}},TOP:{price:7364.25},BOTTOM:{price:7325.25}},
  turns:[{tf:'10m',closeMs:t-60e3,kinds:[{kind:'MIDLINE_TEST'}]},{tf:'5m',closeMs:t-900e3,kinds:[]}]},
  {zoneId:'FAR',zone:{low:7600,high:7640,midline:7620}}],
 events:[{zoneId:'NEG_7325.25_7364.25',type:'MIDLINE_TEST',barCloseMs:t-120e3,siren:{x:1}},{zoneId:'FAR',type:'TOUCH',barCloseMs:t}],
 zoneProfiles:[{zoneId:'NEG_7325.25_7364.25',bins:[{p:7344,v:100,b:60,s:40},{p:7346,v:500,b:300,s:200},{p:7360,v:50,b:20,s:30}],poc:7346,pocVsMidPts:1.25,dropOff:{top:7360,bottom:7344},totalVol:650,buyPct:58,contract:'ESZ6'}],
 inZone:null,...extra});

test('records: zones within +/-150 only, turns/events since the last record, profile, stableId from registry', ()=>{
 const reg={zones:[{stableId:'E1-Z-007',low:7325.25,high:7364.25}]};
 const recs=buildZoneHistoryRecords(file(T,7348),{prevMs:T-600e3,registry:reg});
 assert.equal(recs.length,1);const r=recs[0];
 assert.equal(r.stableId,'E1-Z-007');assert.equal(r.sessionDate,cmeSessionDate(T));assert.equal(r.profile.poc,7346);
 assert.equal(r.turns.length,1);assert.equal(r.events.length,1);assert.equal(r.events[0].siren,undefined);
 assert.equal(r.levels.MIDLINE.vote,'DEFENDED');assert.equal(r.contract,'ESZ6');
 assert.equal(stableIdFor(null,{zoneId:'X',lo:1,hi:2}),null);
});

test('API: index, per-zone records, rolling 5-session profile', async ()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zh-'));
 for(let d=0;d<6;d++)await appendZoneHistory(dir,buildZoneHistoryRecords(file(T+d*86400e3,7348),{prevMs:T+d*86400e3-600e3}));
 const idx=zoneHistoryApi(dir);assert.equal(idx.sessions.length,6);assert.equal(idx.zones[0].zoneId,'NEG_7325.25_7364.25');
 const z=zoneHistoryApi(dir,{zoneId:'NEG_7325.25_7364.25'});assert.equal(z.records.length,6);
 assert.equal(z.profile5d.sessions.length,5);assert.equal(z.profile5d.poc,7346);assert.equal(z.profile5d.bins.find(b=>b.p===7346).v,2500);
 const one=rollingProfile(z.records.slice(0,2));assert.match(one.note,/only 2 of 5/);
});
