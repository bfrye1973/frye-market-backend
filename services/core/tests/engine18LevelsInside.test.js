// zones[].levelsInside[] (issue #713). Synthetic objects only; no market data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {addLevelsInside,defenderFor,isValidLevel,ENUMS} from '../logic/engine18/engine18LevelsInside.js';
import {createZoneFeed} from '../logic/engine18/engine18ZoneFeed.js';

const T=1796785080; // seconds
const zoneFeed=(approach)=>({schema:'engine18.zoneFeed.v1',asOfMs:T*1000,price:7223.75,zones:[{
 zoneId:'Z1',zone:{id:'Z1',low:7186,high:7226,midline:7206},bufferPts:6,approachSide:approach,visit:{approachSide:approach},
 levels:{TOP:{price:7226,e3:{defendedCount:1},e4:{status:'DEFENDED',barCloseMs:(T-600)*1000},beyond:null},
  MIDLINE:{price:7206,e3:{defendedCount:0},e4:{status:'UNTESTED'},beyond:null},
  BOTTOM:{price:7186,e3:{defendedCount:0},e4:{status:'UNTESTED'},beyond:null}}},
 {zoneId:'Z2',zone:{id:'Z2',low:7268,high:7308,midline:7288},bufferPts:6,approachSide:'UNKNOWN',visit:null,
  levels:{TOP:{price:7308,e4:{status:'UNTESTED'}},MIDLINE:{price:7288,e4:{status:'UNTESTED'}},BOTTOM:{price:7268,e4:{status:'UNTESTED'}}}}]});
// Tonight's E22 A level: one sweep to 7222.75, reclaimed, 1.93x session volume, buyers 53%, delta +43, absorbed.
const e22A={id:'E22_MICRO_W2_A',price:7223.5,side:'SUPPORT',label:'A',state:'SWEPT_AND_HELD',vote:'UNDEFENDED',voteWarnings:[],sweepCount:1,
 sweeps:[{classification:'SWEEP_RECLAIMED',extreme:7222.75,penetrationPts:0.75,penetratedAtMs:(T-900)*1000,resolvedAtMs:(T-720)*1000,
  flowWhileBeyond:{volume:655,buyAtAsk:347,sellAtBid:308,delta:43,minutes:2},relative:{xNormal:1.93,absorbed:true}}],actionSummary:{absorbed:true}};
const lines=[{id:'L29000',side:'SELL',price:7250,state:'DEFENDED',labels:['SELL 7250']},
 {id:'L28922',side:'BUY',price:7230.5,state:'DEFENDED',sweepsCounted:0,lastProofT:T-3600,labels:['BUY 7230.5']}];

test('tonight: approach from ABOVE -> 7226 top and 7223.5 are BUYERS / LONG; E22 evidence carried; nothing outside zone+buffer',()=>{
 const zf=addLevelsInside(zoneFeed('ABOVE'),{lines,watched:[e22A],profile:{poc:7234},todRatio:()=>1.62});
 const L=zf.zones[0].levelsInside;
 assert.deepEqual(L.map(x=>x.price),[7230.5,7226,7223.5,7206,7186],'buffer above the zone (7232) includes 7230.5; 7234 POC and 7250 are outside');
 const top=L.find(x=>x.kind==='TOP');assert.equal(top.defender,'BUYERS');assert.equal(top.protects,'LONG');assert.equal(top.state,'DEFENDED');
 const a=L.find(x=>x.source==='E22');
 assert.equal(a.label,'E22 A');assert.equal(a.state,'SWEPT_AND_HELD');assert.equal(a.defender,'BUYERS');assert.equal(a.protects,'LONG');
 assert.equal(a.absorbed,true);assert.equal(a.buyersPct,53);assert.equal(a.delta,43);assert.equal(a.aggressor,'BUYERS');
 assert.equal(a.relVolSession,1.93);assert.equal(a.relVolTod,1.62);assert.equal(a.heldCount,1);
 assert.deepEqual(a.sweep,{active:false,sweptTo:7222.75,depthPts:0.75,closedBack:true,held:true,sweptAtMs:(T-900)*1000,heldSinceMs:(T-720)*1000});
 assert.equal(a.aggressorSource,'RITHMIC_AGGRESSOR');assert.equal(a.asOfMs,T*1000);
 const mid=L.find(x=>x.kind==='MIDLINE');assert.equal(mid.defender,'BUYERS','midline: price 7223.75 is above 7206');
 assert.ok(L.every(isValidLevel));assert.ok(L.every(x=>!('restingSize' in x)),'never carries order-book size');
});

test('approach from BELOW -> SELLERS / SHORT; UNKNOWN -> NONE (counts for neither side), zone only (no buffer)',()=>{
 const zb=addLevelsInside(zoneFeed('BELOW'),{lines,watched:[e22A]});
 const top=zb.zones[0].levelsInside.find(x=>x.kind==='TOP');assert.equal(top.defender,'SELLERS');assert.equal(top.protects,'SHORT');
 assert.ok(!zb.zones[0].levelsInside.some(x=>x.price===7230.5),'buffer is on the approach side only');
 const u=addLevelsInside(zoneFeed('UNKNOWN'),{lines,watched:[e22A]});
 const e=u.zones[0].levelsInside.find(x=>x.source==='E22');assert.equal(e.defender,'NONE');assert.equal(e.protects,null);
 const z2=u.zones[1].levelsInside;assert.deepEqual(z2.map(x=>x.kind),['TOP','MIDLINE','BOTTOM']);assert.ok(z2.filter(x=>x.kind!=='MIDLINE').every(x=>x.defender==='NONE'));
});

test('states map to the agreed list; failing / broken / absorbed edges',()=>{
 const zf=zoneFeed('ABOVE');
 zf.zones[0].levels.BOTTOM={price:7186,e4:{status:'UNTESTED'},beyond:{dir:'DOWN',sinceMs:(T-300)*1000,extreme:7183.5,absorbed:true,accepted:false,brokenAtMs:null}};
 zf.zones[0].levels.MIDLINE={price:7206,e4:{status:'FAILING'}};
 const w=[{...e22A,id:'W2',price:7210,voteWarnings:['DEFENSE_FAILING']},{...e22A,id:'W3',price:7200,state:'BROKEN_FLIP',sweeps:[]}];
 const L=addLevelsInside(zf,{lines:[],watched:w}).zones[0].levelsInside;
 const by=p=>L.find(x=>x.price===p);
 assert.equal(by(7186).state,'ABSORBED');assert.equal(by(7186).absorbed,true);assert.equal(by(7186).sweep.sweptTo,7183.5);assert.equal(by(7186).sweep.held,true);
 assert.equal(by(7206).state,'FAILING');assert.equal(by(7210).state,'FAILING');assert.equal(by(7200).state,'BROKEN');assert.equal(by(7200).sweep,null);
 for(const x of L){assert.ok(ENUMS.state.includes(x.state));assert.ok(isValidLevel(x))}
});

test('fail closed: values outside the agreed lists are rejected by isValidLevel; missing zones/feeds are safe',()=>{
 const ok=addLevelsInside(zoneFeed('ABOVE'),{lines,watched:[e22A]}).zones[0].levelsInside[0];
 assert.equal(isValidLevel({...ok,defender:'MAYBE'}),false);assert.equal(isValidLevel({...ok,state:'STRONG'}),false);assert.equal(isValidLevel({...ok,asOfMs:null}),false);
 assert.equal(addLevelsInside(null),null);assert.deepEqual(addLevelsInside({zones:[{zoneId:'bad'}]}).zones[0].levelsInside,[]);
 assert.equal(defenderFor({approachSide:'ABOVE',kind:'TOP'}),'BUYERS');assert.equal(defenderFor({approachSide:'SIDEWAYS',kind:'TOP'}),'NONE');
});

test('zone feed snapshot exposes approachSide and a same-time-of-day volume ratio (prior sessions only)',()=>{
 const f=createZoneFeed({zones:[{id:'Z',lo:7186,hi:7226,mid:7206}]});
 const day=86400;let t0=Math.floor(T/day)*day; // three prior sessions with 100 contracts per minute in the same slot
 for(let d=3;d>=1;d--){f.newSession('S'+d);for(let i=0;i<10;i++){const t=t0-d*day+i*60;f.onMinute({t,o:7300,h:7301,l:7299,c:7300,v:100,buyAtAsk:50,sellAtBid:50})}}
 f.newSession('S0');for(let i=0;i<10;i++){const t=t0+i*60;f.onMinute({t,o:7300,h:7301,l:7299,c:7300,v:150,buyAtAsk:80,sellAtBid:70})}
 const r=f.todRatio({startS:t0,endS:t0+120,volume:400});assert.equal(r,2,'200/min vs 100/min in the same slot');
 assert.equal(f.todRatio({startS:t0+3*3600,endS:t0+3*3600+60,volume:50}),null,'no history for that slot');
 const snap=f.snapshot({t:t0+600,price:7300});assert.ok(['ABOVE','BELOW','UNKNOWN'].includes(snap.zones[0].approachSide));
});
