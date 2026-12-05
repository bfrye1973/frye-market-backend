// Live order book wiring (synthetic only; the Plan B book itself is covered by engine18RithmicRefreshBook.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createWallTracker,createBookEnricher,orderBookEnabled} from '../logic/engine18/engine18LiveBook.js';

test('flag is off by default', ()=>{assert.equal(orderBookEnabled({}),false);assert.equal(orderBookEnabled({ENGINE18_ORDER_BOOK_ENABLED:'YES'}),true)});

test('wall tracker: HELD when traded into and size stays, PULLED without trades, SWEPT with trades and price through', ()=>{
 const w=createWallTracker();const obs=(id,qty,side='ASK',price=7432.75)=>({suppressed:false,label:'EMPIRICALLY_RECONCILED_UNVERIFIED',levels:[{id,price,qty,side,huge:qty>=800}]});
 w.update(obs('A',1000),{minuteT:60,tradedAt:()=>0});assert.equal(w.get('A').status,'RESTING');assert.equal(w.get('A').huge,true);
 w.update(obs('A',950),{minuteT:120,tradedAt:()=>300,lastPrice:7432.75});assert.equal(w.get('A').status,'HELD');
 w.update(obs('B',1000),{minuteT:60});w.update(obs('B',300),{minuteT:120,tradedAt:()=>50,lastPrice:7430});assert.equal(w.get('B').status,'PULLED');
 w.update(obs('C',1000),{minuteT:60});w.update(obs('C',100),{minuteT:120,tradedAt:()=>800,lastPrice:7433.5});assert.equal(w.get('C').status,'SWEPT');
 assert.equal(w.get('C').verified,false);
});

test('enricher: resting size on lines and zone levels; suppressed book says why; never verified', ()=>{
 const snap=()=>({t:600,price:7430,lines:[{id:'L1',price:7432.75,side:'SELL'},{id:'FAR',price:7600}],
  zoneFeed:{zones:[{zoneId:'Z',levels:{TOP:{price:7445.25},MIDLINE:{price:7432.75},BOTTOM:{price:7420.25}}}],inZone:{levels:[{id:'L1',price:7432.75}]}}});
 const liveBook={status:()=>({enabled:true,label:'EMPIRICALLY_RECONCILED_UNVERIFIED'}),
  restingAt:keys=>({suppressed:false,label:'EMPIRICALLY_RECONCILED_UNVERIFIED',hugeRule:{hugeMinQty:500},
   levels:keys.map(k=>({id:k.id,price:k.price,qty:k.price===7432.75?900:20,orders:3,side:'ASK',huge:k.price===7432.75,where:'AT_OR_ABOVE_ASK'}))})};
 const s=createBookEnricher({liveBook})(snap());
 assert.equal(s.lines[0].restingSize.qty,900);assert.equal(s.lines[0].restingSize.huge,true);assert.equal(s.lines[0].restingSize.verified,false);
 assert.equal(s.lines[1].restingSize,undefined,'outside the window');
 assert.equal(s.zoneFeed.zones[0].levels.MIDLINE.restingSize.qty,900);assert.equal(s.zoneFeed.inZone.levels[0].restingSize.qty,900);
 assert.match(s.orderBook.rule,/never VERIFIED/);
 const off={status:()=>({enabled:true}),restingAt:()=>({suppressed:true,reason:'UNSEEDED',label:'DIAGNOSTIC_NOT_VERIFIED',levels:[]})};
 const s2=createBookEnricher({liveBook:off})(snap());assert.equal(s2.lines[0].restingSize.available,false);assert.equal(s2.lines[0].restingSize.reason,'UNSEEDED');
});
