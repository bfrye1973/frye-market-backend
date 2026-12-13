// Read-only Engine 18 level record for Zone Lab / Engine 3 (owner-approved Nov 30, 2026).
// GET /api/v1/engine18/level-record?date=YYYY-MM-DD   (UTC date of the snapshot time)
// GET /api/v1/engine18/level-record?from=<unix s>&to=<unix s>   (max 7 days)
// GET /api/v1/engine18/level-record/status
import express from 'express';
import {readRecords,recordDir,LEVEL_RECORD_SCHEMA} from '../logic/engine18/engine18LevelRecord.js';
import {historyDir,listHistory,readHistoryDay,HISTORY_SCHEMA} from '../logic/engine18/engine18HistoryImport.js';
import {zoneHistoryDir,zoneHistoryApi} from '../logic/engine18/engine18ZoneHistory.js';
import {confluenceDir,readEvents,confluenceApi} from '../logic/engine18/engine18Confluence.js';
import {zoneFeedEnabled,zoneFeedDir,readLatestZoneFeed,readVisitMap,zoneFeedApi,ZONE_FEED_API_SCHEMA} from '../logic/engine18/engine18ZoneRead.js';

export function makeEngine18LevelRecordRouter({getStatus=()=>null,env=process.env}={}){
 const router=express.Router();
 // Rithmic 1-minute history with buyer/seller split (owner GO Dec 13). Server disk; read-only.
 // GET /api/v1/engine18/history            -> {symbols:{ESZ6:[dates]}}
 // GET /api/v1/engine18/history?symbol=ESZ6&date=YYYY-MM-DD -> minutes (t = minute start, tClose, o,h,l,c,v,buyAtAsk,sellAtBid,trades)
 router.get('/engine18/history',async(req,res)=>{res.set('cache-control','no-store');
  try{const q=req.query||{};
   if(!q.date)return res.json({schema:HISTORY_SCHEMA,symbols:await listHistory(historyDir(env))});
   const minutes=await readHistoryDay(historyDir(env),{symbol:String(q.symbol||''),date:String(q.date)});
   res.json({schema:HISTORY_SCHEMA,symbol:String(q.symbol),date:String(q.date),timeBasis:'t = minute start (unix s); tClose = t + 60',count:minutes.length,minutes});
  }catch(e){res.status(400).json({error:String(e?.message||e).slice(0,160)})}});
 router.get('/engine18/level-record/status',(req,res)=>{res.set('cache-control','no-store');
  res.json({schema:LEVEL_RECORD_SCHEMA,enabled:env.ENGINE18_LEVEL_RECORD_ENABLED==='YES',collector:getStatus()})});
 router.get('/engine18/level-record',async(req,res)=>{
  res.set('cache-control','no-store');
  try{
   const q=req.query||{};const date=q.date?String(q.date):null;
   const from=q.from!=null?Number(q.from):null,to=q.to!=null?Number(q.to):null;
   const out=await readRecords(recordDir(env),{date,from,to});
   res.json({schema:LEVEL_RECORD_SCHEMA,dateBasis:'UTC date of snapshot t (bar close, unix s)',count:out.records.length,...out});
  }catch(e){res.status(400).json({error:String(e?.message||e).slice(0,160)})}
 });
 // Engine 4 zone feed (Dec 3): GET /api/v1/engine18/zone-feed?symbol=ES&sinceSeq=<n>. Flag ENGINE18_ZONE_FEED_ENABLED=YES.
 router.get('/engine18/zone-feed',(req,res)=>{res.set('cache-control','no-store');
  try{
   if(!zoneFeedEnabled(env))return res.status(503).json({schema:ZONE_FEED_API_SCHEMA,health:{ok:false,reason:'ZONE_FEED_DISABLED'},cards:[],events:[]});
   const sym=String(req.query?.symbol||'ES').toUpperCase();if(sym!=='ES')return res.status(400).json({error:'symbol must be ES'});
   const q=req.query?.sinceSeq;const sinceSeq=q!=null&&q!==''?Number(q):null;
   if(sinceSeq!=null&&!Number.isFinite(sinceSeq))return res.status(400).json({error:'sinceSeq must be a number'});
   const dir=zoneFeedDir(env);
   const sm=req.query?.sinceMs;const sinceMs=sm!=null&&sm!==''?Number(sm):null;if(sinceMs!=null&&!Number.isFinite(sinceMs))return res.status(400).json({error:'sinceMs must be a number'});
   const lq=req.query?.limit;const limit=lq!=null&&lq!==''?Number(lq):undefined;if(limit!==undefined&&!Number.isFinite(limit))return res.status(400).json({error:'limit must be a number'});
   res.json(zoneFeedApi(readLatestZoneFeed(dir),{sinceSeq,sinceMs,...(limit!==undefined?{limit}:{}),nowMs:Date.now(),visitMap:readVisitMap(dir)}));
  }catch(e){res.status(500).json({error:String(e?.message||e).slice(0,160)})}
 });
 // Zone history for Engine 1 (Dec 4): GET /api/v1/engine18/zone-history[?zoneId=|stableId=&from=YYYY-MM-DD&to=&limit=]
 router.get('/engine18/zone-history',(req,res)=>{res.set('cache-control','no-store');
  try{const q=req.query||{};const d=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)?x:null;
   const limit=Math.min(Math.max(Number(q.limit)||2000,1),20000);
   res.json(zoneHistoryApi(zoneHistoryDir(env),{zoneId:q.zoneId?String(q.zoneId):null,stableId:q.stableId?String(q.stableId):null,from:d(q.from),to:d(q.to),limit}))}
  catch(e){res.status(500).json({error:String(e?.message||e).slice(0,160)})}
 });
 // Confluence scorecard (Dec 3): GET /api/v1/engine18/confluence?days=14
 router.get('/engine18/confluence',(req,res)=>{res.set('cache-control','no-store');
  try{const days=Math.min(Math.max(Number(req.query?.days)||14,1),120);res.json(confluenceApi(readEvents(confluenceDir(env),{days,nowMs:Date.now()})))}
  catch(e){res.status(500).json({error:String(e?.message||e).slice(0,160)})}
 });
 return router;
}
