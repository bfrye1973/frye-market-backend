// Live order book wiring after Engine 18D audit of 4946794b. Synthetic frames/objects only (Plan B itself: engine18RithmicRefreshBook.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveBook,createWallTracker,createMinuteTape,createBookMinuteStep,enrichSnapshotForOwner,publicOrderBookStub,
 ownerAuthorized,orderBookEnabled,bookKeys,WALL} from '../logic/engine18/engine18LiveBook.js';
import {templateOf} from '../logic/engine18/engine18RithmicDboBook.js';

const v=n=>{const b=[];do{const k=n%128;n=Math.floor(n/128);b.push(n?k|128:k)}while(n);return Buffer.from(b)};
const num=(n,x)=>Buffer.concat([v(n*8),v(x)]);
const str=(n,x)=>{const b=Buffer.from(x);return Buffer.concat([v(n*8+2),v(b.length),b])};
const ack=(userMsg,rp='0')=>Buffer.concat([num(154467,118),str(132760,userMsg),str(132766,rp)]);

test('flag off by default; owner key required (>= 24 chars, exact match)', ()=>{
 assert.equal(orderBookEnabled({}),false);assert.equal(orderBookEnabled({ENGINE18_ORDER_BOOK_ENABLED:'YES'}),true);
 const K='k'.repeat(32);assert.equal(ownerAuthorized({headers:{'x-engine18-owner-key':K}},{ENGINE18_OWNER_KEY:K}),true);
 assert.equal(ownerAuthorized({headers:{'x-engine18-owner-key':K.slice(1)+'x'}},{ENGINE18_OWNER_KEY:K}),false);
 assert.equal(ownerAuthorized({headers:{}},{ENGINE18_OWNER_KEY:K}),false);
 assert.equal(ownerAuthorized({headers:{'x-engine18-owner-key':'short'}},{ENGINE18_OWNER_KEY:'short'}),false,'short keys rejected');
});

test('lifecycle: no DBO request before arming (delayed login); frames before arming ignored; publish only after the correlated ACK', ()=>{
 const b=createLiveBook({symbol:'ESZ6',now:()=>0});
 assert.equal(b.tickFrame(),null);assert.equal(b.status().blockedRequests,1);
 assert.equal(b.onFrame(ack('e18-g1-dbo-sub')),true);assert.equal(b.status().ignoredBeforeArm,1);
 const fr=b.startFrames();assert.deepEqual(fr.map(templateOf),[117,115]);assert.deepEqual(b.startFrames(),[],'arm once');
 assert.equal(b.restingAt([{id:'x',price:7400}]).reason,'DBO_SUBSCRIPTION_NOT_ACKED');
 b.onFrame(ack('someone-else'));assert.equal(b.status().uncorrelatedAcks,1);assert.equal(b.status().subscribed,null);
 b.onFrame(ack('e18-g1-dbo-sub','5'));assert.equal(b.restingAt([{id:'x',price:7400}]).reason,'DBO_SUBSCRIPTION_REJECTED');
 assert.equal(b.tickFrame(),null,'no snapshot after rejection');
});

test('reconnect: new generation, state cleared, old ACK ids no longer count', ()=>{
 const b=createLiveBook({symbol:'ESZ6',now:()=>0});b.startFrames();b.onFrame(ack('e18-g1-dbo-sub'));assert.equal(b.status().subscribed,true);
 b.onDisconnect('SOCKET_CLOSED');const s=b.status();assert.equal(s.generation,2);assert.equal(s.armed,false);assert.equal(s.subscribed,null);
 assert.equal(b.restingAt([{id:'x',price:7400}]).reason,'NOT_ARMED');
 b.startFrames();b.onFrame(ack('e18-g1-dbo-sub'));assert.equal(b.status().subscribed,null,'old generation ack ignored');
 b.onFrame(ack('e18-g2-dbo-sub'));assert.equal(b.status().subscribed,true);
 assert.equal(templateOf(b.stopFrame()),117);
});

const obs=(levels,extra={})=>({suppressed:false,generation:1,label:'EMPIRICALLY_RECONCILED_UNVERIFIED',quality:'RECONCILED',lastRefreshAgeMs:5000,ambiguousOverlapOrders:0,observedAtMs:1000,levels,...extra});
const L=(id,qty,{price=7432.75,side='ASK',huge=false}={})=>({id,price,side,qty,huge,observation:qty==null?'NOT_OBSERVED':'OBSERVED_ORDERS'});

test('wall: unknown quantity never becomes PULL/SWEEP; HELD / PULL / SWEEP candidates with exact tape; one evaluation per price', ()=>{
 const w=createWallTracker();
 w.update(obs([L('A',1000)]),{minuteStartT:60,tradedAt:()=>0});assert.equal(w.forId('A').status,WALL.RESTING);
 w.update(obs([L('A',null)]),{minuteStartT:120,tradedAt:()=>0});assert.equal(w.forId('A').status,WALL.UNKNOWN,'NOT_OBSERVED -> UNKNOWN, not PULL');
 w.update(obs([L('A',950)]),{minuteStartT:180,tradedAt:()=>300,lastPrice:7432.75});assert.equal(w.forId('A').status,WALL.RESTING,'one observation after a reset is not enough for HELD');
 w.update(obs([L('A',940)]),{minuteStartT:240,tradedAt:()=>200,lastPrice:7432.75});assert.equal(w.forId('A').status,WALL.HELD,'two positive comparable observations');
 const w2=createWallTracker();w2.update(obs([L('B',1000)]),{minuteStartT:60,tradedAt:()=>0});w2.update(obs([L('B',300)]),{minuteStartT:120,tradedAt:()=>50,lastPrice:7430});
 assert.equal(w2.forId('B').status,WALL.PULL);
 const w3=createWallTracker();w3.update(obs([L('C',1000)]),{minuteStartT:60,tradedAt:()=>0});w3.update(obs([L('C',100)]),{minuteStartT:120,tradedAt:()=>800,lastPrice:7433.5});
 assert.equal(w3.forId('C').status,WALL.SWEEP);
 const w4=createWallTracker();w4.update(obs([L('D',1000)]),{minuteStartT:60,tradedAt:()=>null});w4.update(obs([L('D',100)]),{minuteStartT:120,tradedAt:()=>null});
 assert.equal(w4.forId('D').status,WALL.UNKNOWN,'no live tape -> UNKNOWN');
 // duplicate price: a map line and a zone level at the same price share one wall and one tape reading
 let calls=0;const w5=createWallTracker();w5.update(obs([L('LINE:1',500),L('ZONE:Z:MIDLINE',500)]),{minuteStartT:60,tradedAt:()=>{calls++;return 10}});
 assert.equal(calls,1);assert.deepEqual(w5.forId('LINE:1'),w5.forId('ZONE:Z:MIDLINE'));
});

test('wall resets: generation change, session rollover, id rebinding to a new price; suppressed -> UNKNOWN; expiry', ()=>{
 const w=createWallTracker();w.update(obs([L('A',1000)]),{minuteStartT:60,tradedAt:()=>0,sessionKey:'s1'});assert.equal(w.size(),1);
 w.update(obs([L('A',900)],{generation:2}),{minuteStartT:120,tradedAt:()=>0,sessionKey:'s1'});assert.equal(w.forId('A').peakQty,900,'generation reset');
 w.update(obs([L('A',800)],{generation:2}),{minuteStartT:180,tradedAt:()=>0,sessionKey:'s2'});assert.equal(w.forId('A').peakQty,800,'session rollover reset');
 w.update(obs([L('A',500,{price:7431.75})],{generation:2}),{minuteStartT:240,tradedAt:()=>0,sessionKey:'s2'});
 assert.equal(w.forId('A').price,7431.75,'id now bound to the new price');assert.equal(w.forId('A').peakQty,500,'no history from the old price');
 assert.equal(w.forId('A',{price:7432.75}),null,'old price never returned for this id');
 w.update({suppressed:true,reason:'DBO_STALE',generation:2,levels:[]},{minuteStartT:300,sessionKey:'s2'});assert.ok(w.all().every(x=>x.status===WALL.UNKNOWN&&x.evidenceMinutes===0));
 w.update(obs([],{generation:2}),{minuteStartT:300+31*60,sessionKey:'s2'});assert.equal(w.size(),0,'expired');
});

test('wall evidence: missing current tape -> UNKNOWN (never PULL); trades before the peak excluded; gap resets', ()=>{
 const w=createWallTracker();
 w.update(obs([L('A',1000)]),{minuteStartT:60,tradedAt:()=>0});w.update(obs([L('A',200)]),{minuteStartT:120,tradedAt:()=>null});
 assert.equal(w.forId('A').status,WALL.UNKNOWN,'missing tape this minute');assert.equal(w.forId('A').evidenceMinutes,0,'evidence reset');
 const w2=createWallTracker(); // heavy trades BEFORE the peak, none after: a drop is a PULL candidate, not a SWEEP
 w2.update(obs([L('B',400)]),{minuteStartT:60,tradedAt:()=>900});w2.update(obs([L('B',1000)]),{minuteStartT:120,tradedAt:()=>900});
 w2.update(obs([L('B',100)]),{minuteStartT:180,tradedAt:()=>0,lastPrice:7433.5});assert.equal(w2.forId('B').status,WALL.PULL);assert.equal(w2.forId('B').tradedAfterPeak,0);
 const w3=createWallTracker(); // a 2-minute gap resets the evidence, so the later drop is not compared with the old peak
 w3.update(obs([L('C',1000)]),{minuteStartT:60,tradedAt:()=>0});w3.update(obs([L('C',100)]),{minuteStartT:240,tradedAt:()=>0});
 assert.notEqual(w3.forId('C').status,WALL.PULL);assert.equal(w3.forId('C').peakQty,100);
});

test('reads: stale / old-generation / disconnected suppress immediately; authorized read never leaks into a later public read', ()=>{
 let live={ok:true,generation:1};let t=10000;
 const liveBook={status:()=>({enabled:true,generation:live.generation}),liveness:()=>live,
  restingAt:keys=>obs(keys.map(k=>L(k.id,700,{price:k.price})),{observedAtMs:t})};
 const tape=createMinuteTape();const step=createBookMinuteStep({liveBook,tape});
 const shared={t:660,price:7430,lines:[{id:'1',price:7432.75}],zoneFeed:{zones:[{zoneId:'Z',levels:{MIDLINE:{price:7432.75},TOP:{price:7445.25},BOTTOM:{price:7420.25}}}],inZone:{levels:[{id:'1',price:7432.75}]}}};
 assert.equal(step.step(shared),true);assert.equal(step.step(shared),false,'same minute twice');
 const own=enrichSnapshotForOwner(shared,{liveBook,minuteStep:step,now:()=>t+1000});
 assert.equal(own.lines[0].restingSize.qty,700);assert.equal(own.zoneFeed.zones[0].levels.MIDLINE.restingSize.qty,700);assert.equal(own.zoneFeed.inZone.levels[0].restingSize.qty,700);
 assert.equal(own.lines[0].restingSize.bookObservedAtMs,t);assert.equal(own.lines[0].restingSize.stepMinuteClose,660);
 assert.ok(!JSON.stringify(shared).includes('restingSize'),'shared snapshot untouched');
 const pub=publicOrderBookStub(shared,liveBook);assert.ok(!JSON.stringify(pub).includes('restingSize'));assert.equal(pub.orderBook.access,'OWNER_KEY_REQUIRED');
 assert.equal(shared.orderBook,undefined,'public stub does not modify the shared object');
 assert.equal(enrichSnapshotForOwner(shared,{liveBook,minuteStep:step,now:()=>t+200000}).lines[0].restingSize.reason,'OBSERVATION_STALE');
 live={ok:false,reason:'NOT_ARMED',generation:2};const dis=enrichSnapshotForOwner(shared,{liveBook,minuteStep:step,now:()=>t+1000});
 assert.equal(dis.lines[0].restingSize.available,false);assert.equal(dis.lines[0].restingSize.reason,'NOT_ARMED');assert.deepEqual(dis.orderBook.walls,[]);
 live={ok:true,generation:2};assert.equal(enrichSnapshotForOwner(shared,{liveBook,minuteStep:step,now:()=>t+1000}).lines[0].restingSize.reason,'OBSERVATION_FROM_OLD_GENERATION');
 const before=JSON.stringify(step.wall.all());for(let i=0;i<5;i++)enrichSnapshotForOwner(shared,{liveBook,minuteStep:step,now:()=>t+1000});
 assert.equal(JSON.stringify(step.wall.all()),before,'reads do not change state');
 assert.equal(bookKeys(shared).length,4);
});

test('live book: DBO freshness monitoring (independent of minutes)', ()=>{
 let n=0;const b=createLiveBook({symbol:'ESZ6',now:()=>n});
 assert.equal(b.liveness().reason,'NOT_ARMED');b.startFrames();b.onFrame(ack('e18-g1-dbo-sub'));
 n=100000;assert.notEqual(b.liveness().reason,'DBO_STALE','grace since arming');
 n=200000;assert.equal(b.liveness().reason,'DBO_STALE');assert.equal(b.restingAt([{id:'x',price:7400}]).reason,'DBO_STALE');
});

test('18D Dec 5 read guard: exact current price, off-tick, NOT_OBSERVED; walls UNKNOWN unless enabled', ()=>{
 const t=10000;const liveBook={status:()=>({enabled:true,generation:1}),liveness:()=>({ok:true,generation:1}),
  restingAt:keys=>obs(keys.map(k=>k.id==='LINE:n'?L(k.id,null,{price:k.price}):L(k.id,700,{price:k.price})),{observedAtMs:t})};
 const step=createBookMinuteStep({liveBook});
 const base={t:660,price:7430,lines:[{id:'1',price:7432.75},{id:'n',price:7431}],zoneFeed:{zones:[{zoneId:'Z',levels:{MIDLINE:{price:7432.75}}}]}};
 step.step(base);
 const moved=structuredClone(base);moved.zoneFeed.zones[0].levels.MIDLINE.price=7428.5;moved.lines[0].price=7432.8;
 const r=enrichSnapshotForOwner(moved,{liveBook,minuteStep:step,now:()=>t+1000});
 assert.equal(r.zoneFeed.zones[0].levels.MIDLINE.restingSize.reason,'PRICE_CHANGED_SINCE_OBSERVATION');
 assert.equal(r.lines[0].restingSize.reason,'OFF_TICK_PRICE');assert.equal(r.lines[1].restingSize.reason,'NOT_OBSERVED');
 const ok=enrichSnapshotForOwner(base,{liveBook,minuteStep:step,now:()=>t+1000});
 assert.equal(ok.lines[0].restingSize.qty,700);assert.equal(ok.lines[0].restingSize.wall,WALL.UNKNOWN);assert.match(ok.lines[0].restingSize.wallReason,/WALLS_DISABLED/);
 assert.deepEqual(ok.orderBook.walls,[]);assert.equal(ok.orderBook.wallsEnabled,false);
 const on=enrichSnapshotForOwner(base,{liveBook,minuteStep:step,now:()=>t+1000,walls:true});assert.equal(on.orderBook.wallsEnabled,true);assert.equal(on.lines[0].restingSize.wallReason,null);
});

test('18D Dec 5: a malformed DBO frame blocks readings until a clean refresh; malformed frames never refresh freshness', ()=>{
 let n=0;const b=createLiveBook({symbol:'ESZ6',now:()=>n});b.startFrames();b.onFrame(ack('e18-g1-dbo-sub'));
 const bad=Buffer.concat([num(154467,160),v(2*8+2),v(50)]); n=1000;b.onFrame(bad); // truncated length
 assert.equal(b.status().malformed,1);assert.equal(b.status().lastDboFrameAgeMs,null,'malformed frame did not refresh freshness');
 assert.equal(b.liveness().reason,'MALFORMED_DBO_FRAME_AWAITING_CLEAN_REFRESH');
});
