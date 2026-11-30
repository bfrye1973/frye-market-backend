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

export const LIVE_ENDPOINT_PATH='/engine18/live';

// Owner hand-drawn zones: read-only.
export function loadOwnerZones(path=fileURLToPath(new URL('../../data/es-smz-manual-zones.txt',import.meta.url))){
 try{return parseOwnerZones(fs.readFileSync(path,'utf8'))}catch{return []}
}

export function createLiveRunner({worker=null,workerParams={},now=Date.now,setIntervalImpl=setInterval,clearIntervalImpl=clearInterval,tickMs=1000}={}){
 const w=worker||createLiveWorker({ownerZones:loadOwnerZones(),...workerParams});
 let timer=null,started=null,messages=0,lastMinuteAt=null;
 const onSnap=s=>{if(s)lastMinuteAt=now()};
 return {
  start(){if(timer)return;started=now();timer=setIntervalImpl(()=>onSnap(w.tick(Math.floor(now()/1000))),tickMs)},
  stop(){if(timer){clearIntervalImpl(timer);timer=null}},
  onMessage(msg){messages++;onSnap(w.ingest(msg))},
  warm(minutes){onSnap(w.warm(minutes))},
  snapshot(){return w.snapshot()},
  health(){return {running:!!timer,startedAt:started,messages,lastMinuteAt,builder:w.stats()}},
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
export function createLiveHttpHandler({getSnapshot,getHealth=()=>null,env=process.env,corsOrigins=null}){
 const allowed=corsOrigins||corsOriginsFromEnv(env);
 return (req,res)=>{
  const path=(req.url||'').split('?')[0];
  if(path!==LIVE_ENDPOINT_PATH)return false;
  const origin=req.headers?.origin;const cors=origin&&allowed.includes(origin)
   ?{'access-control-allow-origin':origin,vary:'Origin','access-control-allow-methods':'GET','access-control-max-age':'600'}:{};
  if(env.ENGINE18_LIVE_ENDPOINT_ENABLED!=='YES'){res.writeHead(404);res.end();return true}
  if(req.method==='OPTIONS'){res.writeHead(cors['access-control-allow-origin']?204:403,cors);res.end();return true}
  if(req.method!=='GET'){res.writeHead(405,{allow:'GET',...cors});res.end();return true}
  const snap=getSnapshot();
  res.writeHead(200,{'content-type':'application/json','cache-control':'no-store',...cors});
  res.end(JSON.stringify(snap?{status:'LIVE',snapshot:snap,health:getHealth()}:{status:'WARMING_UP',snapshot:null,health:getHealth()}));
  return true;
 };
}
