// Engine 18 confluence scorecard: synthetic records only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createConfluenceTracker,findClusters,pointsFor,parseSmzZones,summarize,confluenceApi} from '../logic/engine18/engine18Confluence.js';

const zones=parseSmzZones('7487.25-7541.0 | NEG 7501.25-7525.00\n | NEG 7325.25-7378.50\n | NEG 7325.25-7378.50\n');
const fibs={asOf:'2026-12-03T23:15:00Z',maps:[{id:'W2',degree:'Submicro',label:'W(2)',levels:[{ratio:0.5,price:7375},{ratio:0.382,price:7388.5}]}]};
const base={lines:[{id:'L1',side:'BUY',price:7382,strength:3,vote:'DEFENDED'},{id:'L2',side:'BUY',price:7378.5,strength:3,vote:'DEFENDED'},{id:'L3',side:'SELL',price:7300,strength:1}],
 watched:[{id:'E22_B',price:7374.5}],profile:{poc:7411,vah:7426,val:7380}};
const rec=(t,price)=>({...base,t,time:null,price});

test('owner zones parsed once each; cluster at 7374.5-7382 has 5 source types', ()=>{
 assert.equal(zones.length,2);
 const cl=findClusters(pointsFor(rec(1,7410),{zones,fibs}));
 const c=cl.find(x=>x.lo<=7375&&x.hi>=7380);assert.ok(c);
 assert.deepEqual([...c.types].sort(),['E18_LINE','E22_FIB','E22_LEVEL','OWNER_ZONE','PROFILE']);
 assert.ok(!pointsFor(rec(1,7410),{zones,fibs}).some(p=>p.price===7300),'weak line excluded');
});

test('frozen at formation; REACHED then HELD with point-in-time outcome', ()=>{
 const tr=createConfluenceTracker();const t0=1796340000;
 const f=tr.onRecord(rec(t0,7410),{zones,fibs}).filter(e=>e.kind==='FORMED'&&e.cluster.lo===7374.5);
 assert.equal(f.length,1);assert.equal(f[0].cluster.expected,'SUPPORT');assert.equal(f[0].cluster.typeCount,5);
 let k=1;for(const p of [7395,7385,7380,7376,7379,7386,7393]){for(const e of tr.onRecord(rec(t0+60*k++,p),{zones,fibs}))if(e.kind==='RESOLVED'&&e.cluster.lo===7374.5)assert.equal(e.cluster.outcome,'HELD')}
 const done=tr.finals().find(c=>c.lo===7374.5);assert.ok(done);assert.equal(done.outcome,'HELD');assert.ok(done.mfe>=10);
});

test('BROKE after 5 straight closes 2+ pts through the band', ()=>{
 const tr=createConfluenceTracker();const t0=1796340000;tr.onRecord(rec(t0,7410),{zones,fibs});
 let k=1;for(const p of [7380,7372,7371,7371.5,7370,7371])tr.onRecord(rec(t0+60*k++,p),{zones,fibs});
 const done=tr.finals().find(c=>c.lo===7374.5);assert.equal(done.outcome,'BROKE');
});

test('no cluster formed while price already sits in it; summary counts and API restore', ()=>{
 const tr=createConfluenceTracker();const evs=tr.onRecord(rec(1796340000,7378),{zones,fibs});
 assert.ok(!evs.some(e=>e.kind==='FORMED'&&e.cluster.lo===7374.5));
 const tr2=createConfluenceTracker();const all=[];const t0=1796340000;all.push(...tr2.onRecord(rec(t0,7410),{zones,fibs}));
 let k=1;for(const p of [7380,7376,7395])all.push(...tr2.onRecord(rec(t0+60*k++,p),{zones,fibs}));
 const s=summarize(tr2.finals()).find(b=>b.bucket==='ALL');assert.equal(s.held,1);assert.match(s.note,/descriptive/);
 const api=confluenceApi(all);assert.equal(api.summary.find(b=>b.bucket==='ALL').held,1);
});

test('owner-recorded cases are shown but not counted', ()=>{
 const api=confluenceApi([],{ownerCases:[{id:'X',outcome:'HELD'}]});
 assert.equal(api.ownerCases.length,1);assert.equal(api.summary.length,0);
 const real=confluenceApi([]);assert.ok(real.ownerCases.some(c=>c.id==='OWNER_2026-12-03_7432'));
});

test('APPROACHING within 5 pts, then REACHED; one phone alert per stage, alertable only with >=4 types incl owner zone', async ()=>{
 const {pushConfluence}=await import('../logic/engine18/engine18Confluence.js');
 const tr=createConfluenceTracker();const t0=1796340000;const evs=[...tr.onRecord(rec(t0,7410),{zones,fibs})];
 let k=1;for(const p of [7395,7386,7385,7380])evs.push(...tr.onRecord(rec(t0+60*k++,p),{zones,fibs}));
 const mine=evs.filter(e=>e.cluster?.lo===7374.5);
 assert.deepEqual(mine.map(e=>e.kind),['FORMED','APPROACHING','REACHED']);assert.equal(mine[0].cluster.alertable,true);
 const calls=[];const env={ENGINE18_SIREN_PUSH_ENABLED:'YES',PUSHOVER_TOKEN:'t',PUSHOVER_USER:'u'};const sent=new Set();
 const fetchImpl=async(u,o)=>{calls.push(o.body.get('title'));return {ok:true}};
 const r=await pushConfluence(evs,{env,fetchImpl,sent,nowMs:(t0+300)*1000,log:()=>{}});
 assert.ok(r.sent>=2);assert.ok(calls.some(x=>/CONFLUENCE approaching 7374.5–7382 \(support\)/.test(x)));assert.ok(calls.some(x=>/CONFLUENCE reached/.test(x)));
 assert.equal((await pushConfluence(evs,{env,fetchImpl,sent,nowMs:(t0+300)*1000,log:()=>{}})).sent,0,'deduped');
 assert.equal((await pushConfluence(evs,{env,fetchImpl,sent:new Set(),nowMs:(t0+3600)*1000,log:()=>{}})).sent,0,'stale skipped');
 assert.equal((await pushConfluence(evs,{env:{...env,ENGINE18_CONFLUENCE_PUSH_ENABLED:'NO'},fetchImpl,sent:new Set(),nowMs:(t0+300)*1000})).reason,'CONFLUENCE_PUSH_OFF');
});

test('a C tag on its retracement level is one point; wave context and watched-level name are kept', ()=>{
 const f2={maps:[{id:'W2',degree:'Submicro',wave:'(2)',leg:'C',expectedRole:'SUPPORT',levels:[{ratio:0.5,price:7375,role:'RETRACE'},{label:'C target',price:7375,role:'C_TARGET'}]}]};
 const pts=pointsFor(rec(1,7410),{zones,fibs:f2}).filter(p=>p.type==='E22_FIB');
 assert.equal(pts.length,1);assert.equal(pts[0].context.length,2);assert.match(pts[0].label,/C target/);
 const w=pointsFor(rec(1,7410),{zones,fibs:f2}).find(p=>p.type==='E22_LEVEL');assert.match(w.label,/E22 watched E22_B 7374.5/);
 const tr=createConfluenceTracker();const c=tr.onRecord(rec(1796340000,7410),{zones,fibs:f2}).find(e=>e.kind==='FORMED'&&e.cluster.lo===7374.5).cluster;
 assert.equal(c.waveContext[0].wave,'(2)');assert.equal(c.waveContext[0].leg,'C');
});

test('clusters frozen before the alert field existed still alert when they qualify', async ()=>{
 const {pushConfluence}=await import('../logic/engine18/engine18Confluence.js');const calls=[];
 const c={id:'C1',lo:7374.5,hi:7382,expected:'SUPPORT',typeCount:4,types:['E18_LINE','E22_FIB','E22_LEVEL','OWNER_ZONE'],members:[{type:'E18_LINE',price:7382,label:'BUY 7382'}]};
 const r=await pushConfluence([{kind:'APPROACHING',id:'C1',t:1000,price:7386,cluster:c}],{env:{ENGINE18_SIREN_PUSH_ENABLED:'YES',PUSHOVER_TOKEN:'t',PUSHOVER_USER:'u'},
  fetchImpl:async(u,o)=>{calls.push(1);return {ok:true}},nowMs:1000e3+60e3,log:()=>{}});
 assert.equal(r.sent,1);
});
