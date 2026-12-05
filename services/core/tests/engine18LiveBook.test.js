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

const obs=(levels,extra={})=>({suppressed:false,generation:1,label:'EMPIRICALLY_RECONCILED_UNVERIFIED',quality:'RECONCILED',lastRefreshAgeMs:5000,ambiguousOverlapOrders:0,levels,...extra});
const L=(id,qty,{price=7432.75,side='ASK',huge=false}={})=>({id,price,side,qty,huge,observation:qty==null?'NOT_OBSERVED':'OBSERVED_ORDERS'});

test('wall: unknown quantity never becomes PULL/SWEEP; HELD / PULL / SWEEP candidates with exact tape; one evaluation per price', ()=>{
 const w=createWallTracker();
 w.update(obs([L('A',1000)]),{minuteStartT:60,tradedAt:()=>0});assert.equal(w.forId('A').status,WALL.RESTING);
 w.update(obs([L('A',null)]),{minuteStartT:120,tradedAt:()=>0});assert.equal(w.forId('A').status,WALL.UNKNOWN,'NOT_OBSERVED -> UNKNOWN, not PULL');
 w.update(obs([L('A',950)]),{minuteStartT:180,tradedAt:()=>300,lastPrice:7432.75});assert.equal(w.forId('A').status,WALL.HELD);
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

test('wall resets: generation change, session rollover, price/side change; stale/suppressed -> UNKNOWN; expiry', ()=>{
 const w=createWallTracker();w.update(obs([L('A',1000)]),{minuteStartT:60,tradedAt:()=>0,sessionKey:'s1'});assert.equal(w.size(),1);
 w.update(obs([L('A',1000)],{generation:2}),{minuteStartT:120,tradedAt:()=>0,sessionKey:'s1'});assert.equal(w.size(),1);assert.equal(w.forId('A').peakQty,1000);
 w.update(obs([L('A',800)],{generation:2}),{minuteStartT:180,tradedAt:()=>0,sessionKey:'s2'});assert.equal(w.forId('A').peakQty,800,'session rollover reset');
 w.update(obs([L('A',800,{price:7431.75})],{generation:2}),{minuteStartT:240,tradedAt:()=>0,sessionKey:'s2'});assert.equal(w.forId('A').price,7432.75,'old key keeps the old price until it expires');
 w.update({suppressed:true,reason:'STALE',generation:2,levels:[]},{minuteStartT:300,sessionKey:'s2'});assert.ok(w.all().every(x=>x.status===WALL.UNKNOWN));
 w.update(obs([],{generation:2}),{minuteStartT:300+31*60,sessionKey:'s2'});assert.equal(w.size(),0,'expired');
});

test('tape: exact prints per completed minute and tick; minute step once per minute; GETs never change walls; public stub has no quantities', ()=>{
 const tape=createMinuteTape();tape.add({minute:600,price:7432.75,size:5});tape.add({minute:600,price:7432.75,size:3});tape.add({minute:660,price:7432.75,size:9});
 assert.equal(tape.at(600,7432.75),8);assert.equal(tape.at(600,7433),0);assert.equal(tape.at(720,7432.75),null);
 let n=0;const liveBook={status:()=>({enabled:true,generation:1}),restingAt:keys=>{n++;return obs(keys.map(k=>L(k.id,700,{price:k.price})))}};
 const step=createBookMinuteStep({liveBook,tape});
 const snap=()=>({t:660,price:7430,lines:[{id:'1',price:7432.75}],zoneFeed:{zones:[{zoneId:'Z',levels:{MIDLINE:{price:7432.75},TOP:{price:7445.25},BOTTOM:{price:7420.25}}}],inZone:{levels:[{id:'1',price:7432.75}]}}});
 assert.equal(step.step(snap()),true);assert.equal(step.step(snap()),false,'same minute twice');assert.equal(n,1);
 const before=JSON.stringify(step.wall.all());for(let i=0;i<5;i++)enrichSnapshotForOwner(snap(),{liveBook,minuteStep:step});
 assert.equal(JSON.stringify(step.wall.all()),before,'reads do not change state');
 const s=enrichSnapshotForOwner(snap(),{liveBook,minuteStep:step});
 assert.equal(s.lines[0].restingSize.qty,700);assert.equal(s.zoneFeed.zones[0].levels.MIDLINE.restingSize.qty,700);assert.equal(s.lines[0].restingSize.verified,false);
 assert.equal(s.zoneFeed.inZone.levels[0].restingSize.qty,700);assert.equal(s.orderBook.access,'OWNER');
 const pub=publicOrderBookStub(snap(),liveBook);assert.equal(pub.orderBook.access,'OWNER_KEY_REQUIRED');assert.ok(!JSON.stringify(pub).includes('restingSize'));
 assert.equal(bookKeys(snap()).length,4);
});
