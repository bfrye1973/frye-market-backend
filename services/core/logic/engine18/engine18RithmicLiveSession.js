// Engine 18 LIVE session (owner-authorized live v1 test, Nov 30 2026): a long-running, READ-ONLY Rithmic
// Paper TICKER_PLANT session that feeds LastTrade + BBO into the live worker.
//
// - Templates sent: 16/20 (discovery, unauthenticated), 10 login (infra 1), 18 heartbeat, 100 subscribe /
//   unsubscribe, 12 logout. Same send allowlist as Step A. NO order plant, NO DBO, NO recording.
// - Warm start: before the ticker session opens, today's session minutes are fetched once from the HISTORY
//   plant (template 202, MINUTE bars) in a separate, sequential login. Never two market-data sessions at once.
// - Runs all CME Globex hours. Idles in the daily halt (15:00-16:00 MST, Mon-Thu) and over the weekend
//   (Fri 15:00 -> Sun 16:00 MST); reconnects after. Arizona = UTC-7 all year.
// - Reconnect with capped exponential backoff. A forced logout (77) is NOT fought: the session waits
//   forcedLogoutBackoffMs (default 5 min) before trying again (R Trader Pro may hold the session).
// - SIGTERM / stop(): unsubscribe + logout, then close.
// Credentials come only from protected environment variables and are never logged or returned.
import WebSocket from 'ws';
import {templateOf} from './engine18RithmicDboBook.js';
import {verifyPaperEnvironment,discoverPaperGateway,encodePaperLogin,parsePaperLogin,encodeMarketDataRequest,
 encodeLogout,parseInbound,guardedSend,closeQuietly,socketOpts} from './engine18RithmicPaperProbe.js';
import {encodeConformanceHeartbeat} from './engine18RithmicConformanceTest.js';
import {runPaperHistoryReplay} from './engine18RithmicPaperHistoryReplay.js';

const MST_OFFSET_S=7*3600;
// CME Globex equity hours in Arizona time. Returns true when the market is expected open.
export function isGlobexOpen(nowMs){
 const s=Math.floor(nowMs/1000)-MST_OFFSET_S;const d=new Date(s*1000);
 const dow=d.getUTCDay(),min=d.getUTCHours()*60+d.getUTCMinutes();
 if(dow===6)return false;                       // Saturday
 if(dow===0)return min>=16*60;                   // Sunday opens 16:00
 if(dow===5)return min<15*60;                    // Friday closes 15:00
 return !(min>=15*60&&min<16*60);                // Mon-Thu daily halt 15:00-16:00
}
// Unix seconds of the current session's open (most recent 16:00 MST session start), or null when closed.
export function sessionStartSec(nowMs){
 if(!isGlobexOpen(nowMs))return null;
 const s=Math.floor(nowMs/1000)-MST_OFFSET_S;const d=new Date(s*1000);
 const min=d.getUTCHours()*60+d.getUTCMinutes();
 const dayStart=s-(s%86400);
 const open=min>=16*60?dayStart+16*3600:dayStart-86400+16*3600;
 return open+MST_OFFSET_S;
}
// Milliseconds until the market is next open (0 if open now). Scans in 1-minute steps (bounded).
export function msUntilOpen(nowMs){
 if(isGlobexOpen(nowMs))return 0;
 let t=Math.ceil(nowMs/60000)*60000;for(let i=0;i<4*24*60;i++,t+=60000)if(isGlobexOpen(t))return t-nowMs;
 return 3600000;
}

const boundedLog=(max=200)=>{const a=[];return {push(x){a.push(x);if(a.length>max)a.shift()},list:()=>a.slice()}};

// One ticker session. Resolves with a stop reason when the socket ends.
// Order book (Plan B, owner GO Dec 4; OFF unless ENGINE18_ORDER_BOOK_ENABLED=YES and 18D + owner approved): only
// templates 115 (DBO snapshot request) and 117 (DBO updates subscribe/unsubscribe) are added to the ticker session.
export const BOOK_SEND_ALLOWLIST=Object.freeze([115,117]);
function runTickerSession({cfg,gateway,WebSocketImpl,onMessage,onState,shouldStop,loginTimeoutMs,staleMs,now,book=null}){
 return new Promise(resolve=>{
  let ws,hb,loginT,staleT,done=false,closing=false,lastData=now(),authed=false;
  const sent=boundedLog();
  const finish=why=>{if(done)return;done=true;clearInterval(hb);clearInterval(staleT);clearTimeout(loginT);closeQuietly(ws);try{book?.onDisconnect(why)}catch{}resolve(why)};
  const send=buf=>{try{guardedSend(ws,buf,sent);return true}catch{finish('SEND_FAILED');return false}};
  const sendBook=buf=>{if(!book||!buf)return false;let id;try{id=templateOf(buf)}catch{return false}
   if(!BOOK_SEND_ALLOWLIST.includes(id)){onState({bookError:'TEMPLATE_NOT_ALLOWED'});return false}
   try{ws.send(buf);sent.push(id);return true}catch{finish('SEND_FAILED');return false}};
  const close=why=>{if(closing)return;closing=true;clearInterval(hb);
   if(book){const f=book.stopFrame();if(f)sendBook(f)}
   send(encodeMarketDataRequest({symbol:cfg.symbol,exchange:cfg.exchange,subscribe:false}));send(encodeLogout());
   setTimeout(()=>finish(why),2000)};
  loginT=setTimeout(()=>finish('LOGIN_TIMEOUT'),loginTimeoutMs);
  try{ws=new WebSocketImpl(gateway.uri,socketOpts)}catch{return finish('SOCKET_FAILED')}
  ws.on('error',()=>finish(closing?'CLOSED':'SOCKET_ERROR'));
  ws.on('close',()=>finish(closing?'CLOSED':'SOCKET_CLOSED'));
  ws.on('open',()=>send(encodePaperLogin(cfg,1)));
  // Periodic checks: stop requested, market closed, or no data for too long while open.
  staleT=setInterval(()=>{
   if(shouldStop())return close('STOP_REQUESTED');
   if(!isGlobexOpen(now()))return close('MARKET_CLOSED');
   if(now()-lastData>staleMs)return close('STALE_NO_DATA');
   if(book&&!closing){const f=book.tickFrame();if(f)sendBook(f)}
  },5000);
  ws.on('message',data=>{
   if(done)return; // 18D: no callbacks from a finished socket
   if(book){let id=null;try{id=templateOf(data)}catch{}
    if(id!=null&&[116,118,160,161].includes(id)){if(closing&&id!==118)return; // while closing only the unsubscribe ACK
     let handled=false;try{handled=book.onFrame(data)}catch{handled=false}if(handled){lastData=now();return}}}
   let m;try{m=parseInbound(data)}catch{return}
   if(m.kind==='LOGIN'){let L;try{L=parsePaperLogin(data)}catch{return finish('LOGIN_INVALID')}
    clearTimeout(loginT);if(!L.accepted){onState({loginRpCode:L.rpCode});return finish('LOGIN_REJECTED')}
    authed=true;onState({connected:true,authenticated:true,heartbeatSec:L.heartbeatSec});
    send(encodeConformanceHeartbeat());
    hb=setInterval(()=>send(encodeConformanceHeartbeat()),Math.max(1000,Math.min(30000,Math.floor((L.heartbeatSec||10)*650))));
    send(encodeMarketDataRequest({symbol:cfg.symbol,exchange:cfg.exchange,subscribe:true}));lastData=now();return}
   if(m.kind==='SUBSCRIPTION'){if(!authed){onState({ackBeforeLogin:true});return} // never accept a subscription ACK before authentication
    onState({subscribed:m.accepted});if(!m.accepted&&!closing)close('SUBSCRIPTION_REJECTED');
    else if(m.accepted&&book&&authed&&!closing){for(const f of book.startFrames())sendBook(f)}return} // DBO only after authenticated login + accepted market-data subscription
   if(m.kind==='HEARTBEAT'){if(!m.accepted&&!closing)close('HEARTBEAT_REJECTED');return}
   if(m.kind==='FORCED_LOGOUT')return finish('FORCED_LOGOUT');
   if(m.kind==='LOGOUT'){if(closing)finish('CLOSED');return}
   if(m.kind==='TRADE'||m.kind==='BBO'){lastData=now();onMessage(m)}
  });
 });
}

// Long-running controller. onMessage(m) gets parseInbound() TRADE/BBO objects; onWarm(minutes) gets the
// warm-start minute table (complete minutes only) once per session start.
export function createLiveSession({env=process.env,WebSocketImpl=WebSocket,onMessage,onWarm=()=>{},onLog=()=>{},
 now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),historyReplay=runPaperHistoryReplay,
 backoffMs=[5000,10000,20000,40000,60000,120000],forcedLogoutBackoffMs=300000,loginTimeoutMs=15000,
 staleMs=180000,warmStart=true,book=null}={}){
 // Live mode enables the Paper connection internally; the probe flag itself stays NO.
 const cfg=verifyPaperEnvironment({...env,RITHMIC_PAPER_CONNECT_ENABLED:'YES'});
 const health={mode:'LIVE_WORKER',contract:cfg.symbol,exchange:cfg.exchange,phase:'STARTING',connected:false,
  subscribed:false,lastTradeAt:null,lastBboAt:null,trades:0,reconnects:0,forcedLogouts:0,lastStopReason:null,
  warmStart:{done:false,minutes:0,stopReason:null,sessionStart:null},gatewayName:null,startedAt:null};
 let stopping=false,gateway=null,warmedSession=null;
 const setPhase=p=>{health.phase=p;onLog('ENGINE18_LIVE_PHASE '+p)};
 const feed=m=>{if(m.kind==='TRADE'&&m.presence!=null&&(m.presence&1)&&!m.snapshot){health.trades++;health.lastTradeAt=now()}
  if(m.kind==='BBO')health.lastBboAt=now();onMessage(m)};
 async function warm(){
  const ss=sessionStartSec(now());if(ss===null||warmedSession===ss||!warmStart)return;
  const end=Math.floor(now()/60000)*60; // complete minutes only
  if(end-ss<60){warmedSession=ss;return}
  setPhase('WARM_START_HISTORY');
  // Dec 3: warm-start the last N sessions (default 3) so the 3-day profile and prior-session levels exist at boot.
  const nWarm=Math.max(1,Math.min(5,Number(env.RITHMIC_LIVE_WARM_SESSIONS)||3));
  const from=ss-(nWarm-1)*86400;
  try{
   const r=await historyReplay({env:{...env,RITHMIC_PAPER_CONNECT_ENABLED:'YES',RITHMIC_PAPER_HISTORY_ENABLED:'YES',
    RITHMIC_PAPER_HISTORY_START:String(from),RITHMIC_PAPER_HISTORY_END:String(end),RITHMIC_PAPER_HISTORY_BAR:'MINUTE',
    RITHMIC_PAPER_HISTORY_LEVEL:undefined},WebSocketImpl});
   const mins=(r.minutes||[]).filter(m=>m.t>=from&&m.t+60<=end);
   health.warmStart={done:true,minutes:mins.length,stopReason:r.stopReason,sessionStart:ss,from,sessions:nWarm};
   if(mins.length)onWarm(mins);
  }catch{health.warmStart={done:false,minutes:0,stopReason:'WARM_START_FAILED',sessionStart:ss}}
  warmedSession=ss;
 }
 async function loop(){
  health.startedAt=now();let fails=0;
  while(!stopping){
   if(!isGlobexOpen(now())){health.connected=false;health.subscribed=false;setPhase('MARKET_CLOSED_IDLE');
    await sleep(Math.min(msUntilOpen(now())+5000,15*60000));continue}
   await warm();if(stopping)break;
   if(!gateway){setPhase('DISCOVERY');const r={discovery:{}};
    const d=await discoverPaperGateway({cfg,WebSocketImpl,sent:boundedLog(),r}).catch(()=>({ok:false,reason:'DISCOVERY_ERROR'}));
    if(!d.ok){health.lastStopReason=d.reason;await sleep(backoffMs[Math.min(fails++,backoffMs.length-1)]);continue}
    gateway=d.gateway;health.gatewayName=r.gatewayName||null}
   setPhase('STREAMING');
   const why=await runTickerSession({cfg,gateway,WebSocketImpl,onMessage:feed,
    onState:s=>Object.assign(health,s),shouldStop:()=>stopping,loginTimeoutMs,staleMs,now,book});
   health.connected=false;health.subscribed=false;health.lastStopReason=why;onLog('ENGINE18_LIVE_SESSION_END '+why);
   if(stopping)break;
   health.reconnects++;
   if(why==='FORCED_LOGOUT'){health.forcedLogouts++;setPhase('FORCED_LOGOUT_BACKOFF');await sleep(forcedLogoutBackoffMs);fails=0;continue}
   if(why==='MARKET_CLOSED'){fails=0;continue}
   if(why==='LOGIN_REJECTED'||why==='SOCKET_ERROR'||why==='SOCKET_FAILED')gateway=null;
   setPhase('RECONNECT_BACKOFF');await sleep(backoffMs[Math.min(fails++,backoffMs.length-1)]);
  }
  setPhase('STOPPED');
 }
 let running=null;
 return {start(){if(!running)running=loop();return running},
  async stop(){stopping=true;return running},health:()=>({...health,warmStart:{...health.warmStart},...(book?{orderBook:book.status()}:{orderBook:{enabled:false}})})};
}
