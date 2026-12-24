import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiquidityMap} from '../logic/engine18/engine18LiquidityMap.js';

// Synthetic bars only. t = minute close (unix s). Session date 2026-01-06 (Tue): Globex opens 23:00 UTC Jan 5.
const OPEN=Date.parse('2026-01-05T23:00:00Z')/1000, RTH=Date.parse('2026-01-06T14:30:00Z')/1000;
const bar=(start,o,h,l,c,v=100,x={})=>({t:start+60,o,h,l,c,v,...x});
function flat(m,start,n,p,v=100){for(let i=0;i<n;i++)m.step(bar(start+i*60,p,p+0.5,p-0.5,p,v))}

test('overnight high/low become ONH/ONL at the RTH open; opening range after 5 minutes; no level used before it exists',()=>{
 const m=createLiquidityMap();
 m.step(bar(OPEN,100,101,99,100));m.step(bar(OPEN+60,100,110,100,100));m.step(bar(OPEN+120,100,100,90,95));
 flat(m,OPEN+180,5,100);
 m.step(bar(RTH,100,104,98,101));                              // first RTH minute: also above nothing yet
 const s=m.snapshot();
 assert.ok(s.untakenAbove.some(l=>l.kind==='ONH'&&l.price===110));
 assert.ok(s.untakenBelow.some(l=>l.kind==='ONL'&&l.price===90));
 for(let i=1;i<5;i++)m.step(bar(RTH+i*60,101,102,100,101));
 const s2=m.snapshot();
 assert.ok(s2.untakenAbove.some(l=>l.kind==='ORH'&&l.price===104));
 assert.ok(s2.untakenBelow.some(l=>l.kind==='ORL'&&l.price===98));
 assert.equal(s2.session.phase,'RTH');
});

test('sweep of the overnight high that closes back under on the next 5m = REJECTED, with volume beyond counted',()=>{
 const m=createLiquidityMap();
 m.step(bar(OPEN,100,110,90,100));flat(m,OPEN+60,10,100);
 // RTH open, align to 5m: RTH is on a 5m boundary
 m.step(bar(RTH,100,101,99,100));for(let i=1;i<5;i++)m.step(bar(RTH+i*60,100,101,99,100));
 // 5m bar 2: run through 110 (ONH) to 113, one minute fully above, then close back at 108 at the 5m close
 m.step(bar(RTH+300,100,111,100,111,500));
 m.step(bar(RTH+360,111,113,110.5,112,800,{flowValid:true,buyAtAsk:600,sellAtBid:150}));
 m.step(bar(RTH+420,112,112,108,109,400));m.step(bar(RTH+480,109,109,107,108));m.step(bar(RTH+540,108,109,107,108));
 const ev=m.events();
 assert.ok(ev.some(e=>e.type==='TAKEN'&&e.kind==='ONH'&&e.dir==='UP'));
 const rej=ev.find(e=>e.type==='REJECTED'&&e.kind==='ONH');
 assert.ok(rej,'5m close back under = rejected');
 assert.equal(rej.maxBeyondPts,3);assert.equal(rej.volFullyBeyond,800);assert.equal(rej.buy,600);assert.equal(rej.sell,150);
 // the rejected level is still on the map and can be taken again (retest)
 m.step(bar(RTH+600,108,111,108,110));
 assert.ok(m.events().some(e=>e.type==='RETAKEN'&&e.kind==='ONH'));
});

test('two 5m closes beyond = ACCEPTED; missing flow stays null (never zero)',()=>{
 const m=createLiquidityMap();
 m.step(bar(OPEN,100,110,90,100));flat(m,OPEN+60,10,100);
 for(let i=0;i<5;i++)m.step(bar(RTH+i*60,100,101,99,100));
 for(let i=0;i<10;i++)m.step(bar(RTH+300+i*60,111,114,110.5,113));     // two 5m closes above 110
 const acc=m.events().find(e=>e.type==='ACCEPTED'&&e.kind==='ONH');
 assert.ok(acc);assert.equal(acc.buy,null);assert.equal(acc.sell,null);
});

test('5m swing high with a long upper wick = REJECTED_POKE_HIGH; a second high within 1 pt = EQUAL_HIGHS; tests counted',()=>{
 const m=createLiquidityMap();const S=OPEN;
 const five=(k,o,h,l,c)=>{for(let i=0;i<5;i++){const st=S+k*300+i*60;m.step(bar(st,i?c:o,i===2?h:Math.max(o,c),i===3?l:Math.min(o,c),c))}};
 five(0,100,101,99,100);five(1,100,102,99,101);five(2,101,108,100,102); // wick 6 pts
 five(3,102,103,100,101);five(4,101,102,99,100);
 assert.ok(m.levels().some(l=>l.kind==='REJECTED_POKE_HIGH'&&l.price===108));
 five(5,100,104,99,103);five(6,103,107.5,102,104);five(7,104,105,101,102);five(8,102,103,100,101);
 const eq=m.levels().find(l=>l.kind==='EQUAL_HIGHS');assert.ok(eq,'second high within 1 pt -> equal highs');assert.equal(eq.price,108);
 assert.ok(m.events().some(e=>e.type==='TESTED'));
});

test('owner zone edges/midline are two-sided levels; bad input ignored; bars must increase',()=>{
 const m=createLiquidityMap();m.setZones([{lo:95,hi:105},{lo:'x'}]);
 assert.equal(m.levels().filter(l=>l.source==='OWNER_ZONE').length,3);
 m.step(bar(OPEN,94,94.5,93.5,94));m.step(bar(OPEN+60,94,96,94,95.5));
 assert.ok(m.events().some(e=>e.type==='TAKEN'&&e.kind==='ZONE_BOTTOM'&&e.dir==='UP'));
 const n=m.events().length;m.step(bar(OPEN+60,1,2,0,1));m.step({t:OPEN+150,o:1,h:1,l:1,c:1});m.step(null);
 assert.equal(m.events().length,n);
 m.setExternal([{price:100,label:'E22 wave end'}],'ENGINE22');assert.ok(m.levels().some(l=>l.source==='ENGINE22'&&l.price===100));
});

test('owner rule Dec 24: ACCEPTED then a 5m close back under within 30 min = FAILED_BREAK, and the level is back in play',()=>{
 const m=createLiquidityMap();
 m.step(bar(OPEN,100,110,90,100));flat(m,OPEN+60,10,100);
 for(let i=0;i<5;i++)m.step(bar(RTH+i*60,100,101,99,100));
 for(let i=0;i<10;i++)m.step(bar(RTH+300+i*60,111,114,110.5,113));     // accepted at the 2nd 5m close
 assert.ok(m.events().some(e=>e.type==='ACCEPTED'&&e.kind==='ONH'));
 for(let i=0;i<5;i++)m.step(bar(RTH+900+i*60,108,109,106,107));         // 5m close back under 110
 const fb=m.events().find(e=>e.type==='FAILED_BREAK'&&e.kind==='ONH');
 assert.ok(fb);assert.equal(fb.dir,'UP');
 assert.ok(m.snapshot().untakenAbove.some(l=>l.kind==='ONH'&&l.state==='FAILED_BREAK'),'back on the map');
 m.step(bar(RTH+1200,107,111,107,108));
 assert.ok(m.events().some(e=>e.type==='RETAKEN'&&e.kind==='ONH'));
});

test('owner rule Dec 24: a break that holds through the 30-min window stays ACCEPTED',()=>{
 const m=createLiquidityMap();
 m.step(bar(OPEN,100,110,90,100));flat(m,OPEN+60,10,100);
 for(let i=0;i<5;i++)m.step(bar(RTH+i*60,100,101,99,100));
 for(let i=0;i<50;i++)m.step(bar(RTH+300+i*60,111,114,110.5,113));
 assert.ok(!m.events().some(e=>e.type==='FAILED_BREAK'));
 assert.equal(m.levels().find(l=>l.kind==='ONH').state,'ACCEPTED');
});

test('owner rule Dec 24 noise filter: FVG under 2 pts and swings under 3 pts are ignored; levels within 1 pt merge into one cluster',()=>{
 const m=createLiquidityMap();const S=OPEN;
 const five=(k,o,h,l,c)=>{for(let i=0;i<5;i++){const st=S+k*300+i*60;m.step(bar(st,i?c:o,i===2?h:Math.max(o,c),i===3?l:Math.min(o,c),c))}};
 // tiny 1-pt swing high: ignored
 five(0,100,100.5,99.5,100);five(1,100,100.5,99.5,100);five(2,100,101,99.5,100);five(3,100,100.5,99.5,100);five(4,100,100.5,99.5,100);
 assert.ok(!m.levels().some(l=>/SWING|POKE/.test(l.kind)),'1-pt swing ignored');
 // 1.5-pt gap up: ignored; 3-pt gap: kept
 five(5,100,101,100,101);five(6,101,103,101,103);five(7,103,104,102.5,104);
 assert.ok(!m.levels().some(l=>l.kind==='FVG_UP'),'1.5-pt FVG ignored');
 five(8,104,105,104,105);five(9,105,108,105,108);five(10,108,110,108,110);
 assert.ok(m.levels().some(l=>l.kind==='FVG_UP'),'3-pt FVG kept');
 // cluster: PDH-strength beats FVG/swing; two price levels within 1 pt become one
 const c=createLiquidityMap();
 c.step(bar(OPEN,100,110,90,100));flat(c,OPEN+60,10,100);
 for(let i=0;i<5;i++)c.step(bar(RTH+i*60,100,101,99,100));
 const before=c.levels().filter(l=>l.side==='HIGH').length;
 assert.equal(before,2,'ONH + ORH');  // ORH 101 is >1 pt from ONH 110: separate
 const z=createLiquidityMap();z.setZones([{lo:95,hi:105}]);z.setExternal([{price:105}],'ENGINE22');
 assert.equal(z.levels().filter(l=>l.price===105).length,2,'owner zone and external levels never merged');
});

test('cluster: a 5m swing high within 1 pt of the overnight high merges into it (one level, strongest name)',()=>{
 const m=createLiquidityMap();
 m.step(bar(OPEN,100,110,90,100));flat(m,OPEN+60,10,100);
 for(let i=0;i<5;i++)m.step(bar(RTH+i*60,100,101,99,100));
 const five=(k,o,h,l,c)=>{for(let i=0;i<5;i++){const st=RTH+300+k*300+i*60;m.step(bar(st,i?c:o,i===2?h:Math.max(o,c),i===3?l:Math.min(o,c),c))}};
 five(0,100,103,99,102);five(1,102,104,101,103);five(2,103,109.5,102,104);five(3,104,105,100,101);five(4,101,102,99,100);
 const highs=m.levels().filter(l=>l.side==='HIGH'&&Math.abs(l.price-110)<=1);
 assert.equal(highs.length,1);assert.equal(highs[0].kind,'ONH');assert.ok(highs[0].cluster);assert.deepEqual(highs[0].members.sort(),['ONH','REJECTED_POKE_HIGH']);
});
