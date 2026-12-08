// Order-book accuracy measurement (descriptive). Synthetic objects only; no market data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createBookAccuracy,cmeSessionDay} from '../logic/engine18/engine18BookAccuracy.js';
import {createRefreshBook} from '../logic/engine18/engine18RithmicRefreshBook.js';
import {createLiveBook,bookKeys,enrichSnapshotForOwner,createBookMinuteStep} from '../logic/engine18/engine18LiveBook.js';

const S={symbol:'ESZ6',exchange:'CME'};
const T=p=>Math.round(p/0.25);
const book=o=>new Map(Object.entries(o).map(([id,[side,price,q]])=>[id,{side,t:T(price),q}]));
const clock=(t=Date.UTC(2026,11,8,15,0))=>{const c={t,now:()=>c.t,adv:ms=>{c.t+=ms}};return c};
const proc={cpuUsage:()=>({user:1000,system:0}),memoryUsage:()=>({rss:200*1048576})};

test('exact agreement -> 0 error, full coverage, no missed levels; BBO exact',()=>{
 const c=clock();const a=createBookAccuracy({now:c.now,proc});a.setKeys([{price:7000},{price:7001}]);
 a.setBboSource(()=>({bid:7000,ask:7000.25}));
 const m=book({a:[1,7000,10],b:[1,6999.75,5],c:[2,7000.25,8],d:[2,7001,4]});
 a.onCompare({estimate:m,snapshot:new Map(m),touched:new Map(),durationMs:120});
 const r=a.report();const d=r.days[0];
 assert.equal(r.verified,false);assert.equal(r.descriptiveOnly,true);
 assert.equal(d.keys.absErrorPct,0);assert.equal(d.keys.coveragePct,1);assert.equal(d.keys.missedLevels,0);assert.equal(d.keys.refLevels,2);
 assert.equal(d.nearTouch.absErrorPct,0);assert.equal(d.bboCheck.exactPct,1);assert.equal(d.refreshDurationMs.median,120);
 assert.equal(d.rssMb.last,200);assert.equal(r.last.bbo,'EXACT');
});

test('missed level, phantom level, signed bias and ambiguous share are all counted',()=>{
 const c=clock();const a=createBookAccuracy({now:c.now,proc});a.setKeys([{price:6999},{price:7002}]);
 // reference has 20 at 6999 (bid) that we never saw; we show 6 at 7002 (ask) that is not there; 7000 bid 12 vs 10
 const ref=book({a:[1,7000,10],x:[1,6999,20],c:[2,7000.25,8]});
 const est=book({a:[1,7000,12],c:[2,7000.25,8],p:[2,7002,6]});
 a.onCompare({estimate:est,snapshot:ref,touched:new Map([['a','USABLE']]),durationMs:50});
 const d=a.report().days[0];
 assert.equal(d.keys.missedLevels,1);assert.equal(d.keys.missedQty,20);assert.equal(d.keys.phantomLevels,1);assert.equal(d.keys.phantomQty,6);
 assert.equal(d.keys.coveragePct,0);assert.equal(d.keys.absErrorPct,(20+6)/20);
 // near band (+/-8 pts): ref 38, est 26 -> |2|+|20|+|6| = 28 abs, signed -12
 assert.equal(d.nearTouch.refQty,38);assert.equal(d.nearTouch.absErrorPct,Math.round(28/38*1e4)/1e4);
 assert.equal(d.nearTouch.signedBiasPct,Math.round(-12/38*1e4)/1e4);
 assert.equal(d.nearTouch.ambiguousSharePct,Math.round(10/38*1e4)/1e4,'touched order a counted as ambiguous (snapshot version)');
 assert.equal(d.bboCheck.unavailable,1);assert.equal(d.bboCheck.exactPct,null);
});

test('BBO one tick off vs different; rollup by CME session day',()=>{
 const c=clock(Date.UTC(2026,11,8,21,0));const a=createBookAccuracy({now:c.now,proc});
 const m=book({a:[1,7000,10],c:[2,7000.25,8]});
 a.setBboSource(()=>({bid:7000.25,ask:7000.5}));a.onCompare({estimate:m,snapshot:m,touched:new Map()});
 a.setBboSource(()=>({bid:6990,ask:6990.25}));a.onCompare({estimate:m,snapshot:m,touched:new Map()});
 c.adv(3*3600e3); // 21:00Z = 14:00 AZ (Dec 8) -> 00:00Z = 17:00 AZ is the next session (Dec 9)
 a.onCompare({estimate:m,snapshot:m,touched:new Map()});
 const r=a.report();assert.equal(r.days.length,2);
 assert.equal(r.days[0].day,'2026-12-08');assert.equal(r.days[0].bboCheck.withinOneTickPct,0.5);assert.equal(r.days[0].bboCheck.exactPct,0);
 assert.equal(r.days[1].day,'2026-12-09');
 assert.equal(cmeSessionDay(Date.UTC(2026,11,8,22,59)),'2026-12-08');assert.equal(cmeSessionDay(Date.UTC(2026,11,8,23,0)),'2026-12-09');
});

test('Plan B book calls the observer only on non-seed refreshes, with the frozen estimate; a throwing observer never breaks the book',()=>{
 const c={t:1_000_000,now(){return this.t}};const calls=[];
 const part=(id,side,price,oid,q)=>({final:false,rpCode:null,more:true,seq:null,side,price,ids:[oid],sizes:[BigInt(q)],priorities:[],aligned:true,dataBearing:true,userMsg:id,...S});
 const fin=id=>({final:true,rpCode:'0',more:false,seq:null,side:null,price:null,ids:[],sizes:[],priorities:[],aligned:true,dataBearing:false,userMsg:id,symbol:null,exchange:null});
 const snap=(b,id,o)=>{for(const [oid,[s,p,q]] of Object.entries(o))b.onSnapshotPart(part(id,s,p,oid,q));b.onSnapshotPart(fin(id))};
 const b=createRefreshBook({...S,now:()=>c.t,refreshEveryMs:60000,onCompare:x=>{calls.push({est:[...x.estimate.values()].map(o=>o.q),snap:[...x.snapshot.values()].map(o=>o.q),dur:x.durationMs});throw Error('observer failure')}});
 b.beginRefresh('s1');snap(b,'s1',{a:[1,7000,10],c:[2,7000.25,8]});assert.equal(calls.length,0,'seed is not compared');
 c.t+=60000;b.beginRefresh('s2');c.t+=40;snap(b,'s2',{a:[1,7000,11],c:[2,7000.25,8]});
 assert.equal(calls.length,1);assert.deepEqual(calls[0].est,[10,8],'frozen estimate before the merge');assert.deepEqual(calls[0].snap,[11,8]);assert.equal(calls[0].dur,40);
 assert.equal(b.orderCount,2);assert.equal(b.stats().compareObserverErrors,1);assert.equal(b.stats().refreshesCompleted,2);
});

test('watched levels are book keys and get owner resting size at the exact level price',()=>{
 const s={price:7000,lines:[],zoneFeed:{zones:[]},watchedLevels:[{id:'w1',price:7000},{id:'far',price:7100}]};
 assert.deepEqual(bookKeys(s),[{id:'WATCH:w1',price:7000}]);
 // Minimal live book stand-in: one live observation for WATCH:w1.
 const now=()=>1e12;
 const liveBook={liveness:()=>({ok:true,generation:1}),status:()=>({enabled:true,generation:1}),accuracy:null,
  restingAt:keys=>({suppressed:false,generation:1,observedAtMs:now(),lastRefreshAgeMs:1000,label:'DIAGNOSTIC_NOT_VERIFIED',quality:'RECONCILED',
   levels:keys.map(k=>({id:k.id,price:k.price,qty:15,orders:4,side:'BID',observation:'OBSERVED_ORDERS',huge:false,where:'AT_OR_BELOW_BID',label:'DIAGNOSTIC_NOT_VERIFIED',quality:'RECONCILED',lastRefreshAgeMs:1000,generation:1}))})};
 const step=createBookMinuteStep({liveBook});step.step({...s,t:1e9});
 const o=enrichSnapshotForOwner(s,{liveBook,minuteStep:step,now,walls:false});
 assert.equal(o.watchedLevels[0].restingOrders.qty,15);assert.equal(o.watchedLevels[0].restingOrdersReason,null);
 assert.equal(o.watchedLevels[1].restingOrders,null);assert.equal(o.watchedLevels[1].restingOrdersReason,'OUTSIDE_BOOK_WINDOW');
 assert.equal(s.watchedLevels[0].restingOrders,undefined,'shared snapshot untouched');
});

test('live book passes the accuracy observer into every generation',()=>{
 const seen=[];const acc={onCompare:x=>seen.push(x),setKeys(){}};
 const lb=createLiveBook({symbol:'ESZ6',accuracy:acc});assert.equal(lb.accuracy,acc);lb.onDisconnect('TEST');assert.equal(lb.accuracy,acc);
});

test('worker CORS allows the owner header for listed dashboard origins only; the request reaches getSnapshot',async()=>{
 const {createLiveHttpHandler}=await import('../logic/engine18/engine18LiveRunner.js');
 const seen=[];const h=createLiveHttpHandler({getSnapshot:req=>{seen.push(req.headers['x-engine18-owner-key']??null);return {schema:'x'}},
  env:{ENGINE18_LIVE_ENDPOINT_ENABLED:'YES'},corsOrigins:['https://dash.test']});
 const res=()=>{const r={code:null,headers:null,body:'',writeHead(c,hd){r.code=c;r.headers=hd||{}},end(b){r.body=b||''}};return r};
 const pre=res();h({url:'/engine18/live',method:'OPTIONS',headers:{origin:'https://dash.test'}},pre);
 assert.equal(pre.code,204);assert.match(pre.headers['access-control-allow-headers'],/x-engine18-owner-key/);
 const other=res();h({url:'/engine18/live',method:'OPTIONS',headers:{origin:'https://evil.test'}},other);assert.equal(other.code,403);
 const g=res();h({url:'/engine18/live',method:'GET',headers:{origin:'https://dash.test','x-engine18-owner-key':'K'}},g);
 assert.equal(g.code,200);assert.deepEqual(seen,['K']);
});
