// Engine 18 live worker v1: thin runner + read-only HTTP endpoint shape. NOT deployed.
// - The runner feeds parsed Rithmic messages (from any source that emits parseInbound() objects) into the
//   pure live worker and closes minutes on a wall-clock tick. It opens no sockets itself: the long-running
//   Rithmic session adapter (login, subscribe, heartbeat, reconnect, logout) is a separate, later step.
// - GET /engine18/live returns the latest snapshot. Gated by ENGINE18_LIVE_ENDPOINT_ENABLED=YES (default OFF).
// Read-only. No trading, no order plant, no recording, no credentials or raw data in responses.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createLiveWorker} from './engine18LiveWorker.js';
import {parseOwnerZones} from './engine18LiquidityMap.js';
import {parseWatchedLevelsConfig,validateWatchedLevel} from './engine18WatchedLevels.js';

export const LIVE_ENDPOINT_PATH='/engine18/live';

// Owner hand-drawn zones: read-only.
export function loadOwnerZones(path=fileURLToPath(new URL('../../data/es-smz-manual-zones.txt',import.meta.url))){
 try{return parseOwnerZones(fs.readFileSync(path,'utf8'))}catch{return []}
}

// Raw text of the owner zone file (read-only) for the Zone Watcher's NEG + parent pairing.
export function loadOwnerZoneText(path=fileURLToPath(new URL('../../data/es-smz-manual-zones.txt',import.meta.url))){
 try{return fs.readFileSync(path,'utf8')}catch{return ''}
}

// Owner / Engine 22 watched levels (issue #460): read-only config file. Levels for another contract are skipped.
export const WATCHED_LEVELS_PATH='/engine18/watched-levels';
export function loadWatchedLevels({path=fileURLToPath(new URL('../../data/engine18-watched-levels.json',import.meta.url)),
 contract=process.env.RITHMIC_PAPER_SYMBOL||'ESZ6'}={}){
 try{const raw=JSON.parse(fs.readFileSync(path,'utf8'));
  if(raw.contract&&raw.contract!==contract)return {levels:[],error:`config contract ${raw.contract} != ${contract}`};
  return {levels:parseWatchedLevelsConfig(raw),error:null}}
 catch(e){return {levels:[],error:String(e?.message||'unreadable').slice(0,120)}}
}

export function createLiveRunner({worker=null,workerParams={},now=Date.now,setIntervalImpl=setInterval,clearIntervalImpl=clearInterval,tickMs=1000,onMinute=null}={}){
 const wl=workerParams.watchedLevels?{levels:workerParams.watchedLevels,error:null}:loadWatchedLevels();
 const w=worker||createLiveWorker({ownerZones:loadOwnerZones(),
  ownerZoneText:process.env.ENGINE18_ZONE_WATCHER_ENABLED==='NO'?'':loadOwnerZoneText(),contract:process.env.RITHMIC_PAPER_SYMBOL||'ESZ6',levelsInside:process.env.ENGINE18_ZONE_LEVELS_INSIDE==='YES',...workerParams,watchedLevels:wl.levels});
 let timer=null,started=null,messages=0,lastMinuteAt=null;
 // onMinute (Dec 5, order book): called once per COMPLETED minute with the full worker snapshot (never from HTTP).
 const onSnap=s=>{if(s){lastMinuteAt=now();if(onMinute)try{onMinute(w.snapshot())}catch{}}};
 return {
  start(){if(timer)return;started=now();timer=setIntervalImpl(()=>onSnap(w.tick(Math.floor(now()/1000))),tickMs)},
  stop(){if(timer){clearIntervalImpl(timer);timer=null}},
  onMessage(msg){messages++;onSnap(w.ingest(msg))},
  warm(minutes){onSnap(w.warm(minutes))},
  snapshot(){return w.snapshot()},
  watchedLevels(){return {configError:wl.error,levels:w.core.watched.snapshot()}},
  addWatchedLevel(x){return w.core.addWatchedLevel(x)},
  setOwnerZones(x){return w.setOwnerZones({...x,text:process.env.ENGINE18_ZONE_WATCHER_ENABLED==='NO'?'':x.text})},
  health(){return {running:!!timer,startedAt:started,messages,lastMinuteAt,builder:w.stats()}},
  sessionProfile(){return w.sessionProfile??null},
 };
}

export const DEFAULT_LIVE_CORS_ORIGINS=Object.freeze(['https://frye-dashboard.onrender.com',
 'https://frye-dashboard-trader-view-preview.onrender.com','http://localhost:3000']);
export function corsOriginsFromEnv(env=process.env){
 const raw=env.LIVE_CORS_ORIGINS;if(!raw)return [...DEFAULT_LIVE_CORS_ORIGINS];
 return raw.split(',').map(x=>x.trim()).filter(x=>/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(x));
}
// Returns a request handler (req,res)=>boolean (true when it handled the request).
// Read-only GET. CORS: only listed dashboard origins get Access-Control-Allow-Origin.
export function createLiveHttpHandler({getSnapshot,getHealth=()=>null,getWatched=null,addWatched=null,env=process.env,corsOrigins=null}){
 const allowed=corsOrigins||corsOriginsFromEnv(env);
 return (req,res)=>{
  const path=(req.url||'').split('?')[0];
  if(path!==LIVE_ENDPOINT_PATH&&path!==WATCHED_LEVELS_PATH)return false;
  const origin=req.headers?.origin;const cors=origin&&allowed.includes(origin)
   ?{'access-control-allow-origin':origin,vary:'Origin','access-control-allow-methods':'GET, POST','access-control-allow-headers':'authorization, content-type, x-engine18-owner-key','access-control-max-age':'600'}:{};
  if(env.ENGINE18_LIVE_ENDPOINT_ENABLED!=='YES'){res.writeHead(404);res.end();return true}
  if(req.method==='OPTIONS'){res.writeHead(cors['access-control-allow-origin']?204:403,cors);res.end();return true}
  if(path===WATCHED_LEVELS_PATH){
   if(req.method==='GET'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store',...cors});
    res.end(JSON.stringify(getWatched?getWatched():{levels:[]}));return true}
   if(req.method==='POST'){
    // Engine 22 push hook: DISABLED by default. Enabled only with ENGINE18_WATCHED_LEVELS_PUSH_ENABLED=YES and a
    // bearer token equal to ENGINE18_WATCHED_LEVELS_TOKEN (protected env var). Body: {levels:[...]} (format above).
    const token=env.ENGINE18_WATCHED_LEVELS_TOKEN;const auth=req.headers?.authorization||'';
    if(env.ENGINE18_WATCHED_LEVELS_PUSH_ENABLED!=='YES'||!token||auth!=='Bearer '+token||!addWatched){
     res.writeHead(403,{'content-type':'application/json',...cors});res.end(JSON.stringify({error:'PUSH_DISABLED',
      format:'{levels:[{id,price,side:SUPPORT|RESISTANCE,source,armedAt,expiresAt?,degree?,label?}]}'}));return true}
    let body='';req.on('data',c=>{body+=c;if(body.length>20000)req.destroy()});
    req.on('end',()=>{try{const list=JSON.parse(body).levels;if(!Array.isArray(list)||list.length>20)throw Error('levels array (max 20) required');
      const ids=list.map(x=>addWatched(validateWatchedLevel(x)));
      res.writeHead(200,{'content-type':'application/json',...cors});res.end(JSON.stringify({accepted:ids}))}
     catch(e){res.writeHead(400,{'content-type':'application/json',...cors});res.end(JSON.stringify({error:String(e.message).slice(0,160)}))}});
    return true}
   res.writeHead(405,{allow:'GET, POST',...cors});res.end();return true}
  if(req.method!=='GET'){res.writeHead(405,{allow:'GET',...cors});res.end();return true}
  const snap=getSnapshot(req);
  res.writeHead(200,{'content-type':'application/json','cache-control':'no-store',...cors});
  res.end(JSON.stringify(snap?{status:'LIVE',snapshot:snap,health:getHealth()}:{status:'WARMING_UP',snapshot:null,health:getHealth()}));
  return true;
 };
}
