// Engine 18 takeover stages. Synthetic bars shaped like Dec 10 07:30-08:20 (no market data).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createTakeover,levelsAt} from '../logic/engine18/engine18Takeover.js';

const T0=1796913000; // 07:30 AZ, a 10-minute boundary
const zones=[{lo:7186,hi:7226,mid:7206},{lo:7268,hi:7308,mid:7288}];
const linesUp=[{id:'S7268',side:'SELL',price:7268,state:'SWEPT_AND_HELD'},{id:'B7236',side:'BUY',price:7236,state:'SWEPT_AND_HELD'}];
function run(seq,{lines=linesUp}={}){const to=createTakeover();const out=[];
 seq.forEach(([min,o,h,l,c,read])=>{const t=T0+min*60;const bar={o,h,l,c};out.push(...to.step({t,bar,levels:levelsAt({price:c,lines,zones}),readType:read||null}))});return {to,out}}

test('Dec 10 shape: rejection at 7268, NO DEFENSE at 7236, 10m close below 7236 = CONFIRMED (in that order)',()=>{
 const seq=[[1,7250,7258,7249,7256],[2,7256,7262,7255,7260],[3,7260,7266,7259,7265], // rally from below
  [4,7265,7268.25,7262,7264],                                                          // touches 7268, closes 4 pts back: REJECTION
  [10,7258,7259,7250,7252],[20,7244,7246,7240,7242],
  [24,7240,7241,7236.5,7238,'NO_DEFENSE'],                                             // tests 7236 with bids pulled: NO_DEFENSE
  [30,7236,7237,7230,7233]];                                                           // 10m close 7233 < 7236: CONFIRMED
 const {out,to}=run(seq);
 const st=out.filter(e=>e.side==='SELLERS_TAKING_OVER').map(e=>e.change);
 assert.deepEqual(st,['STAGE1','STAGE2','STAGE3']);
 const a=to.snapshot().active.find(x=>x.side==='SELLERS_TAKING_OVER');
 assert.equal(a.stage,3);assert.equal(a.level.price,7268);assert.equal(a.stage2.level.price,7236);assert.equal(a.stage2.read,'NO_DEFENSE');assert.equal(a.stage3.close,7233);
 assert.equal(a.stage1.atMs,(T0+240)*1000,'stage 1 at the completed rejection minute');
});

test('cancel: a 10m close back above the rejection level ends the sequence; reads never needed for a cancel',()=>{
 const {out}=run([[3,7260,7266,7259,7265],[4,7265,7268.25,7262,7264],[10,7266,7272,7265,7270]]);
 assert.deepEqual(out.filter(e=>e.side==='SELLERS_TAKING_OVER').map(e=>e.change),['STAGE1','CANCELLED']);
});

test('no stage 2 without the flow read; absorption at the tested support undoes stage 2; expiry after 60 min',()=>{
 let r=run([[3,7260,7266,7259,7265],[4,7265,7268.25,7262,7264],[24,7240,7241,7236.5,7238]]);
 assert.ok(!r.out.some(e=>e.change==='STAGE2'),'tested support but no NO_DEFENSE read');
 r=run([[3,7260,7266,7259,7265],[4,7265,7268.25,7262,7264],[24,7240,7241,7236.5,7238,'NO_DEFENSE'],[25,7238,7239,7236.25,7238.5,'FLOOR_DEFENDED']]);
 assert.deepEqual(r.out.filter(e=>e.side==='SELLERS_TAKING_OVER').map(e=>e.change),['STAGE1','STAGE2','STAGE2_UNDONE']);
 r=run([[3,7260,7266,7259,7265],[4,7265,7268.25,7262,7264],[66,7262,7263,7261,7262]]);
 assert.ok(r.out.some(e=>e.change==='EXPIRED'));
});

test('stage 1 needs a real rejection at a held level: not a zone midline, not a broken line, not a weak close, not repeated within 30 min',()=>{
 assert.ok(!run([[3,7260,7266,7259,7265],[4,7265,7268.25,7266,7267.5]]).out.length,'closed only 0.5 back');
 assert.ok(!run([[3,7260,7266,7259,7265],[4,7265,7268.25,7262,7264]],{lines:[{id:'S7268',side:'SELL',price:7268,state:'BROKEN_FLIP'}]}).out.some(e=>e.level?.price===7268&&e.level?.source==='MAP'));
 const mid=run([[3,7280,7286,7279,7285],[4,7285,7288.25,7282,7284]]);assert.ok(!mid.out.some(e=>e.level?.kind==='MIDLINE'));
 const rep=run([[3,7260,7266,7259,7265],[4,7265,7268.25,7262,7264],[5,7264,7266,7262,7265],[6,7265,7268.25,7262,7264]]);
 assert.equal(rep.out.filter(e=>e.change==='STAGE1').length,1);
});

test('mirror: BUYERS_TAKING_OVER from a held support rejection, absorption read, 10m close above resistance',()=>{
 const lines=[{id:'B7236',side:'BUY',price:7236,state:'DEFENDED'},{id:'S7250',side:'SELL',price:7250,state:'DEFENDED'}];
 const {out}=run([[3,7244,7245,7238,7239],[4,7239,7240,7235.75,7238],[15,7246,7249.5,7245,7248,'ABSORPTION_BUYERS'],[20,7249,7254,7248,7253]],{lines});
 assert.deepEqual(out.filter(e=>e.side==='BUYERS_TAKING_OVER').map(e=>e.change),['STAGE1','STAGE2','STAGE3']);
});

test('worker snapshot exposes the completed lastBar; takeover steps from a worker snapshot (watch-only wiring)',async()=>{
 const {createLiveWorker}=await import('../logic/engine18/engine18LiveWorker.js');
 const w=createLiveWorker({profileSession:'SESSION'});const T=1796913000;
 for(let i=0;i<5;i++){const ts=(T+i*60+5)*1e6;w.ingest({kind:'BBO',presence:3,bid:7000,ask:7000.25,ts});w.ingest({kind:'TRADE',presence:1,price:7000+i,size:10,aggressor:1,ts})}
 const s=w.snapshot();assert.ok(s.lastBar,'lastBar present');assert.equal(s.lastBar.t,T+4*60,'close time of the last COMPLETED minute');
 assert.equal(s.lastBar.c,7003);
 const to=createTakeover();assert.deepEqual(to.step({t:s.lastBar.t,bar:s.lastBar,levels:levelsAt({price:s.lastBar.c,lines:s.lines||[],zones:[],watched:s.watchedLevels||[]}),readType:s.currentRead?.type??null}),[]);
 assert.equal(to.snapshot().schema,'engine18.takeover.v1');
});
