// Engine 18 inZone minute read (engine18.inZone.v1). SYNTHETIC fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createZoneFeed} from '../logic/engine18/engine18ZoneFeed.js';
import {cmeSessionDate,createPace} from '../logic/engine18/engine18InZone.js';

const MST=(day,hhmm)=>{const [h,m]=hhmm.split(':').map(Number);return Date.parse(`2026-${day}T00:00:00Z`)/1000+(h+7)*3600+m*60};
const hm=ms=>new Date(ms-7*3600e3).toISOString().slice(11,16);
const Z={id:'NEG_7325.25_7364.25',kind:'NEG',lo:7325.25,hi:7364.25,mid:7344.75};
// Tonight's shape (Dec 3 evening, synthetic): from above, top edge touched ~19:40, midline swept to ~7342.5 at 19:59,
// 1m closes back above the midline with buyers ~60% on heavy minutes.
function tonight(){
 const t=hh=>MST('12-03',hh);const out=[];let prev=7380;
 const knots=[['18:00',7380],['19:30',7376],['19:40',7364],['19:55',7348],['19:58',7344],['19:59',7343],['20:00',7346.5],['20:01',7347.5],['20:02',7348.5],['20:10',7350]];
 for(let i=0;i<knots.length-1;i++){const [ta,pa]=knots[i],[tb,pb]=knots[i+1];const a=t(ta),b=t(tb);const n=(b-a)/60;
  for(let k=0;k<n;k++){const tt=a+k*60;const c=Math.round((pa+(pb-pa)*(k+1)/n)*4)/4;const o=prev;
   let l=Math.min(o,c)-0.5,h=Math.max(o,c)+0.5;if(tt===t('19:58'))l=7342.5;
   const heavy=tt>=t('19:55')&&tt<t('20:02');const v=heavy?1500:500;
   const ss=tt>=t('19:55')&&tt<t('19:58')?0.62:tt>=t('19:58')&&tt<t('20:02')?0.4:0.5;
   out.push({t:tt,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v,sellAtBid:Math.round(v*ss),buyAtAsk:Math.round(v*(1-ss))});prev=c}}
 return out}
function run(cut=Infinity){const f=createZoneFeed({zones:[Z]});for(const m of tonight())if(m.t+60<=cut)f.onMinute(m);return f}

test('CME session date rolls at 15:00 AZ', ()=>{
 assert.equal(cmeSessionDate(MST('12-03','14:59')),'2026-12-03');assert.equal(cmeSessionDate(MST('12-03','15:00')),'2026-12-04');
});

test('inZone: approach side from completed 10m closes, expected defender, minute log since visit start', ()=>{
 const f=run();const s=f.snapshot({price:7350});const iz=s.inZone;assert.ok(iz);
 assert.equal(iz.schema,'engine18.inZone.v1');assert.equal(iz.approachSide,'ABOVE');assert.equal(iz.expectedDefender,'BUYERS');
 assert.equal(iz.bufferPts,5.85);assert.deepEqual([iz.midlineBand.lo,iz.midlineBand.hi],[7338.9,7350.6]);
 assert.ok(iz.minutes.length>=20);assert.ok(iz.minutes.every(m=>m.aggressorSource==='RITHMIC_AGGRESSOR'&&m.dataMode==='LIVE'));
 assert.ok(iz.minutes[0].t>=iz.visitStartMs);
 const lim=f.snapshot({price:7350,inZone:{sinceMs:iz.minutes.at(-5).t,limit:60}}).inZone;assert.equal(lim.minutes.length,4);
});

test('inZone tags: midline sweep then DEFENSE_IN_PROGRESS on the first 1m close back (20:00); SHADOW_EARLY_FORMING after 2 straight minutes (20:01)', ()=>{
 const f=run();const iz=f.snapshot({price:7348}).inZone;
 const at=hh=>iz.minutes.find(m=>hm(m.t)===hh);
 assert.equal(at('20:00').tag,'DEFENSE_IN_PROGRESS');assert.equal(at('20:00').level,'MIDLINE');
 assert.match(at('20:00').tagReason,/swept .* beyond MIDLINE 7344.75/);
 assert.ok(!/buy|sell|long|short/i.test(at('20:00').tag));
 const E=f.snapshot().events.filter(e=>e.type==='SHADOW_EARLY_FORMING');assert.equal(E.length,1);
 assert.equal(hm(E[0].barCloseMs),'20:01');assert.equal(E[0].level,'MIDLINE');assert.equal(E[0].shadow,true);
 assert.ok(iz.counters.maxSweepDepth.MIDLINE>=2);
 // point in time: cut at 20:00 -> no early event yet
 assert.equal(run(MST('12-03','20:00')).snapshot().events.filter(e=>e.type==='SHADOW_EARLY_FORMING').length,0);
});

test('inZone: 1m full-body close through the midline = DEFENSE_FAILING (warning); absorption flag with raw numbers', ()=>{
 const f=run();const iz=f.snapshot({price:7348}).inZone;
 assert.ok(iz.minutes.some(m=>m.tag==='DEFENSE_FAILING'&&m.level==='MIDLINE'));
 const m=iz.minutes.find(x=>x.absorption);assert.ok(m);
 for(const k of ['aggressor','aggressorPct','pace','movePts','limitPts','atr14'])assert.ok(k in m.absorption,k);
});

test('inZone: 5m/10m tests, currentHolder text, bars5 with aggressor split, barSoFar display only', ()=>{
 const f=run();const iz=f.snapshot({price:7350}).inZone;
 assert.ok(iz.tests.some(t=>t.level==='MIDLINE'&&(t.tf==='5m'||t.tf==='10m')));
 assert.match(iz.currentHolder.MIDLINE.text,/held|no held tests/);
 assert.ok(iz.bars5.length>=4);assert.equal(iz.bars5[0].aggressorSource,'RITHMIC_AGGRESSOR');
 assert.equal(iz.barSoFar.note,'display only, never a final bar');
});

test('time-of-day pace needs 5 sessions; session pace needs 10 prior bars', ()=>{
 const p=createPace(60);const base=MST('11-20','10:00');
 for(let d=0;d<4;d++)p.add({t:base+d*86400,v:100});
 assert.equal(p.rate({t:base+4*86400,v:200}).paceTod,null);
 p.add({t:base+4*86400,v:100});assert.equal(p.rate({t:base+5*86400,v:200}).paceTod,2);
});

test('visit ends after 2 completed 1m closes outside zone + buffer, after that minute\'s bars', ()=>{
 const f=createZoneFeed({zones:[Z]});
 for(const m of tonight())f.onMinute(m);
 let c=7350;const t0=MST('12-03','20:10');for(let i=0;i<6;i++){const o=c;c=i<2?7340-i*20:7300;f.onMinute({t:t0+i*60,o,h:Math.max(o,c)+0.5,l:Math.min(o,c)-0.5,c,v:500,sellAtBid:300,buyAtAsk:200})}
 const X=f.snapshot().events.filter(e=>e.type==='ZONE_EXIT');assert.equal(X.length,1);assert.equal(hm(X[0].barCloseMs),'20:13');
 assert.equal(f.snapshot({price:7300}).inZone,null);
});

test('worker enrich: midline BROKEN only with the 10m rule; size class + votes in the feed; levels inside zone + buffer', async ()=>{
 const {enrichZoneFeed}=await import('../logic/engine18/engine18LiveWorker.js');
 const f=run();const zf=f.snapshot({price:7348});
 const cards={neg:[{id:Z.id,sizeClass:'BIG',sizeClassReason:'heavy volume',edges:{low:{vote:'UNDEFENDED'},mid:{vote:'BROKEN'},high:{vote:'DEFENDED'}}}]};
 const lines=[{id:'L1',price:7338.5,side:'BUY',strength:3,vote:'DEFENDED',sources:['PROFILE','PROVEN'],labels:['BUY 7338.5']},{id:'L2',price:7411,side:'SELL',sources:[]}];
 const majorLevels={below:{id:'L1',shortLabel:'7,338.5 · BUY FLOOR · held 10×'},ranked:[{id:'L1',parts:{held:10}}]};
 enrichZoneFeed({zoneFeed:zf,zones:cards,lines,majorLevels,profile:{poc:7347,vah:7360,val:7300},contract:'ESZ6',price:7348});
 assert.equal(cards.neg[0].edges.mid.vote,'FAILING');assert.equal(cards.neg[0].edges.mid.voteRule,'MIDLINE_BROKEN_NEEDS_HELD_10M_CLOSE');
 const z=zf.zones[0];assert.equal(z.sizeClass,'BIG');assert.equal(z.levels.MIDLINE.vote,'FAILING');assert.equal(z.levels.TOP.vote,'DEFENDED');
 const iz=zf.inZone;assert.equal(iz.contract,'ESZ6');assert.equal(iz.sizeClass,'BIG');assert.equal(iz.votes.MIDLINE,'FAILING');
 const fl=iz.levels.find(l=>l.price===7338.5);assert.equal(fl.kind,'BUY_FLOOR');assert.equal(fl.heldCount,10);assert.equal(fl.label,'7,338.5 · BUY FLOOR · held 10×');
 assert.ok(!iz.levels.some(l=>l.price===7411));assert.ok(iz.levels.some(l=>l.kind==='POC'));
});
