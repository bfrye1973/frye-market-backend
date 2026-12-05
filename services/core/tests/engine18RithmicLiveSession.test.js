// Offline tests only. No network: every socket is a scripted fake. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {isGlobexOpen,sessionStartSec,msUntilOpen,createLiveSession} from '../logic/engine18/engine18RithmicLiveSession.js';
import {PAPER_SYSTEM_NAME,DISCOVERY_GATEWAY,SEND_ALLOWLIST} from '../logic/engine18/engine18RithmicPaperProbe.js';
import {decodeFields,PROTOCOL_FIELDS} from '../logic/engine18/engine18RithmicTestProbe.js';
import {createLiveWorker} from '../logic/engine18/engine18LiveWorker.js';
import {createLiveHttpHandler,corsOriginsFromEnv,LIVE_ENDPOINT_PATH} from '../logic/engine18/engine18LiveRunner.js';

const v=n=>{const b=[];do{const k=n%128;n=Math.floor(n/128);b.push(n?k|128:k)}while(n);return Buffer.from(b)};
const num=(n,x)=>Buffer.concat([v(n*8),v(x)]);
const str=(n,x)=>{const b=Buffer.from(x);return Buffer.concat([v(n*8+2),v(b.length),b])};
const dbl=(n,x)=>{const b=Buffer.alloc(8);b.writeDoubleLE(x,0);return Buffer.concat([v(n*8+1),b])};
const frame=(id,rest=[])=>Buffer.concat([num(PROTOCOL_FIELDS.templateId,id),...rest]);
const ok=str(PROTOCOL_FIELDS.rpCode,'0');
const sysInfo=names=>frame(17,[ok,...names.map(n=>str(PROTOCOL_FIELDS.systemName,n))]);
const gwInfo=list=>frame(21,[ok,str(PROTOCOL_FIELDS.systemName,PAPER_SYSTEM_NAME),
 ...list.map(g=>str(153640,g.name)),...list.map(g=>str(153641,g.uri))]);
const loginOk=(hb=15)=>frame(11,[ok,dbl(PROTOCOL_FIELDS.heartbeatInterval,hb)]);
const trade=(p,sz=2,ag=1)=>frame(150,[num(149138,1),dbl(100006,p),num(159008,sz),num(112003,ag)]);
const MULTI='wss://rprotocol-de.rithmic.com:443';
const ENV={RITHMIC_PAPER_USER:'paper-user-x',RITHMIC_PAPER_PASSWORD:'paper-secret-y',RITHMIC_PAPER_SYSTEM_NAME:PAPER_SYSTEM_NAME,
 RITHMIC_PAPER_DISCOVERY_URI:'rprotocol-de.rithmic.com:443',RITHMIC_PAPER_GATEWAY_NAME:'NYC Area',RITHMIC_PAPER_SYMBOL:'ESZ6'};

function fakeFactory({onTicker}={}){
 const log={sockets:[],sends:[]};
 class FakeWS extends EventEmitter{
  constructor(url){super();this.url=url;this.closed=false;log.sockets.push(url);queueMicrotask(()=>this.emit('open'))}
  send(buf){const id=decodeFields(buf)[PROTOCOL_FIELDS.templateId][0];log.sends.push({url:this.url,id,bytes:Buffer.from(buf)});
   const disc=this.url===MULTI;
   if(id===16)this.reply(sysInfo([PAPER_SYSTEM_NAME]));
   if(id===20&&disc)this.reply(gwInfo([{name:'NYC Area',uri:'rprotocol-nyc.rithmic.com:443'}]));
   if(id===10)this.reply(loginOk());
   if(id===18)this.reply(frame(19,[ok]));
   if(id===100&&!this.subscribed){this.subscribed=true;this.reply(frame(101,[ok]));onTicker?.(this)}
   if(id===12)this.reply(frame(13,[ok]))}
  reply(b){queueMicrotask(()=>{if(!this.closed)this.emit('message',b)})}
  close(){this.closed=true;queueMicrotask(()=>this.emit('close'))}terminate(){this.closed=true}
 }
 return {FakeWS,log};
}
// Mon 2026-11-30 12:00 MST = 19:00Z
const MON_NOON=Date.UTC(2026,10,30,19,0);

test('Globex hours in Arizona time: daily halt, weekend close, Sunday open',()=>{
 const at=(y,mo,d,h,mi)=>Date.UTC(y,mo,d,h+7,mi);
 assert.equal(isGlobexOpen(at(2026,10,30,12,0)),true);   // Mon noon
 assert.equal(isGlobexOpen(at(2026,10,30,15,30)),false);  // Mon halt
 assert.equal(isGlobexOpen(at(2026,10,30,16,0)),true);    // Mon reopen
 assert.equal(isGlobexOpen(at(2026,11,4,15,0)),false);    // Fri 15:00 close
 assert.equal(isGlobexOpen(at(2026,11,5,10,0)),false);    // Sat
 assert.equal(isGlobexOpen(at(2026,11,6,15,59)),false);   // Sun before open
 assert.equal(isGlobexOpen(at(2026,11,6,16,0)),true);     // Sun open
 assert.equal(sessionStartSec(at(2026,10,30,12,0)),Date.UTC(2026,10,29,23,0)/1000); // Sun 16:00 MST
 assert.equal(sessionStartSec(at(2026,10,30,17,0)),Date.UTC(2026,10,30,23,0)/1000); // Mon 16:00 MST
 assert.equal(sessionStartSec(at(2026,10,30,15,30)),null);
 assert.equal(msUntilOpen(at(2026,10,30,15,30)),30*60000);
});

test('live session: warm start first (sequential), then ticker; trades reach the worker; read-only templates only',async()=>{
 let now=MON_NOON;const order=[];
 const {FakeWS,log}=fakeFactory({onTicker:ws=>{order.push('TICKER');ws.reply(trade(7360.25,3,1));ws.reply(trade(7360,2,2))}});
 const got=[];let warmMins=null;
 const historyReplay=async({env})=>{order.push('HISTORY');
  assert.equal(env.RITHMIC_PAPER_HISTORY_BAR,'MINUTE');assert.equal(env.RITHMIC_PAPER_HISTORY_ENABLED,'YES');
  const s=Number(env.RITHMIC_PAPER_HISTORY_START),e=Number(env.RITHMIC_PAPER_HISTORY_END);
  // Dec 3: warm start covers the last 3 sessions (current open minus 2 days)
  assert.equal(s,Date.UTC(2026,10,29,23,0)/1000-2*86400);assert.equal(e,Math.floor(now/60000)*60);
  return {stopReason:'REPLAY_COMPLETE',minutes:[{t:e-120,o:1,h:2,l:1,c:2,v:5,sellAtBid:2,buyAtAsk:3},{t:e-60,o:2,h:3,l:2,c:3,v:5,sellAtBid:2,buyAtAsk:3},{t:e,o:3,h:3,l:3,c:3,v:1,sellAtBid:0,buyAtAsk:1}]}};
 let stopSess;
 const sess=createLiveSession({env:ENV,WebSocketImpl:FakeWS,historyReplay,now:()=>now,
  onMessage:m=>{got.push(m);if(got.length===2)stopSess()},onWarm:m=>{warmMins=m}});
 stopSess=()=>sess.stop();
 await Promise.race([sess.start(),new Promise((_,j)=>setTimeout(()=>j(Error('timeout')),15000))]);
 assert.deepEqual(order,['HISTORY','TICKER']);
 assert.equal(warmMins.length,2,'only complete minutes before end');
 assert.equal(got.filter(m=>m.kind==='TRADE').length,2);
 const h=sess.health();assert.equal(h.warmStart.done,true);assert.equal(h.warmStart.minutes,2);assert.equal(h.trades,2);
 assert.equal(h.contract,'ESZ6');
 for(const s of log.sends)assert.ok(SEND_ALLOWLIST.includes(s.id),'template '+s.id+' not allowed');
 assert.ok(log.sends.some(s=>s.id===12),'logout sent on stop');
 assert.ok(!JSON.stringify(h).includes('paper-secret-y')&&!JSON.stringify(h).includes('paper-user-x'),'no credentials in health');
});

test('forced logout is not fought: session backs off for the configured period',async()=>{
 let now=MON_NOON;const sleeps=[];let sessRef;
 const {FakeWS}=fakeFactory({onTicker:ws=>ws.reply(frame(77,[]))});
 const sess=createLiveSession({env:ENV,WebSocketImpl:FakeWS,warmStart:false,now:()=>now,onMessage:()=>{},
  forcedLogoutBackoffMs:300000,sleep:async ms=>{sleeps.push(ms);sessRef.stop()}});
 sessRef=sess;
 await Promise.race([sess.start(),new Promise((_,j)=>setTimeout(()=>j(Error('timeout')),15000))]);
 assert.equal(sleeps[0],300000);assert.equal(sess.health().forcedLogouts,1);
});

test('market closed: no connection attempt, idles until the open',async()=>{
 const sat=Date.UTC(2026,11,5,17,0);const sleeps=[];let sessRef;
 const {FakeWS,log}=fakeFactory();
 const sess=createLiveSession({env:ENV,WebSocketImpl:FakeWS,now:()=>sat,onMessage:()=>{},
  sleep:async ms=>{sleeps.push(ms);sessRef.stop()}});
 sessRef=sess;await sess.start();
 assert.equal(log.sockets.length,0);assert.equal(sess.health().phase,'STOPPED');assert.ok(sleeps[0]>0&&sleeps[0]<=15*60000);
});

test('worker warm start + live overlap: overlapping minute dropped, never re-applied; bad minute never crashes',()=>{
 const w=createLiveWorker({});
 const base=Date.UTC(2026,10,30,14,0)/1000;
 const mins=Array.from({length:40},(_,i)=>({t:base+i*60,o:7360,h:7361,l:7359,c:7360,v:100,sellAtBid:50,buyAtAsk:50}));
 w.warm(mins);
 assert.equal(w.stats().lastMinuteT,base+39*60);
 // a live trade inside the last warm minute closes a duplicate minute -> dropped
 w.ingest({kind:'TRADE',presence:1,snapshot:false,price:7360,size:1,aggressor:1,ts:(base+39*60+5)*1e6});
 w.tick(base+41*60);
 assert.equal(w.stats().droppedOverlapMinutes,1);
 w.warm([{t:base+50*60,o:NaN,h:1,l:1,c:1,v:1,sellAtBid:0,buyAtAsk:0}]);
 assert.equal(w.stats().minuteErrors,1);
});

test('HTTP: CORS only for listed dashboard origins; preflight; env list validated',()=>{
 const res=()=>{const r={code:null,headers:{},body:''};r.writeHead=(c,h)=>{r.code=c;r.headers=h||{}};r.end=b=>{r.body=b||''};return r};
 const h=createLiveHttpHandler({getSnapshot:()=>({price:1}),env:{ENGINE18_LIVE_ENDPOINT_ENABLED:'YES'}});
 let x=res();h({url:LIVE_ENDPOINT_PATH,method:'GET',headers:{origin:'https://frye-dashboard.onrender.com'}},x);
 assert.equal(x.code,200);assert.equal(x.headers['access-control-allow-origin'],'https://frye-dashboard.onrender.com');
 x=res();h({url:LIVE_ENDPOINT_PATH,method:'GET',headers:{origin:'https://evil.example.com'}},x);
 assert.equal(x.code,200);assert.equal(x.headers['access-control-allow-origin'],undefined);
 x=res();h({url:LIVE_ENDPOINT_PATH,method:'OPTIONS',headers:{origin:'https://frye-dashboard.onrender.com'}},x);assert.equal(x.code,204);
 x=res();h({url:LIVE_ENDPOINT_PATH,method:'OPTIONS',headers:{origin:'https://evil.example.com'}},x);assert.equal(x.code,403);
 assert.deepEqual(corsOriginsFromEnv({LIVE_CORS_ORIGINS:'https://a.example.com, javascript:alert(1) ,http://localhost:3000'}),
  ['https://a.example.com','http://localhost:3000']);
});

test('order book (Plan B): 117 subscribe + 115 snapshot only after the market-data subscription; DBO frames go to the book; 117 unsubscribe on close; nothing without a book',async()=>{
 const {createLiveBook}=await import('../logic/engine18/engine18LiveBook.js');
 const {FakeWS,log}=fakeFactory({onTicker:ws=>{ws.reply(trade(7400.25));ws.reply(frame(160,[]))}});
 const book=createLiveBook({symbol:'ESZ6',now:()=>MON_NOON});let frames=0;const orig=book.onFrame;book.onFrame=d=>{const h=orig(d);if(h)frames++;return h};
 let sess;const sess0=createLiveSession({env:ENV,WebSocketImpl:FakeWS,warmStart:false,now:()=>MON_NOON,book,
  onMessage:()=>setTimeout(()=>sess.stop(),50),sleep:async()=>{sess.stop()}});sess=sess0;
 await Promise.race([sess.start(),new Promise((_,j)=>setTimeout(()=>j(Error('timeout')),15000))]);
 const ids=log.sends.filter(s=>!s.url.startsWith(MULTI)).map(s=>s.id);
 assert.ok(ids.indexOf(117)>ids.indexOf(100),'117 after 100');assert.ok(ids.includes(115));
 assert.ok(ids.filter(x=>x===117).length>=2,'subscribe + unsubscribe');assert.ok(frames>=1,'160 handled by the book');
 assert.ok(ids.every(id=>[...SEND_ALLOWLIST,115,117].includes(id)));
 assert.equal(sess.health().orderBook.enabled,true);
 const {FakeWS:F2,log:l2}=fakeFactory({onTicker:ws=>ws.reply(trade(7400.25))});let s2;
 s2=createLiveSession({env:ENV,WebSocketImpl:F2,warmStart:false,now:()=>MON_NOON,onMessage:()=>setTimeout(()=>s2.stop(),50),sleep:async()=>{s2.stop()}});
 await Promise.race([s2.start(),new Promise((_,j)=>setTimeout(()=>j(Error('timeout')),15000))]);
 assert.ok(!l2.sends.some(s=>s.id===115||s.id===117));assert.equal(s2.health().orderBook.enabled,false);
});

test('order book: a market-data subscription ACK before authentication is ignored; DBO starts only after login + subscription',async()=>{
 const {createLiveBook}=await import('../logic/engine18/engine18LiveBook.js');
 const {FakeWS,log}=fakeFactory({onTicker:ws=>ws.reply(trade(7400.25))});
 class Early extends FakeWS{constructor(u){super(u);if(u!==MULTI)queueMicrotask(()=>this.emit('message',frame(101,[ok])))}}
 const book=createLiveBook({symbol:'ESZ6',now:()=>MON_NOON});let sess;
 sess=createLiveSession({env:ENV,WebSocketImpl:Early,warmStart:false,now:()=>MON_NOON,book,onMessage:()=>setTimeout(()=>sess.stop(),50),sleep:async()=>{sess.stop()}});
 await Promise.race([sess.start(),new Promise((_,j)=>setTimeout(()=>j(Error('timeout')),15000))]);
 const t=log.sends.filter(s=>!s.url.startsWith(MULTI)).map(s=>s.id);
 assert.ok(t.indexOf(117)>t.indexOf(10)&&t.indexOf(117)>t.indexOf(100),'117 only after login and 100');
 assert.equal(sess.health().ackBeforeLogin,true);
});
