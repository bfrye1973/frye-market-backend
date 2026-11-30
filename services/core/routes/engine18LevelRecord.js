// Read-only Engine 18 level record for Zone Lab / Engine 3 (owner-approved Nov 30, 2026).
// GET /api/v1/engine18/level-record?date=YYYY-MM-DD   (UTC date of the snapshot time)
// GET /api/v1/engine18/level-record?from=<unix s>&to=<unix s>   (max 7 days)
// GET /api/v1/engine18/level-record/status
import express from 'express';
import {readRecords,recordDir,LEVEL_RECORD_SCHEMA} from '../logic/engine18/engine18LevelRecord.js';

export function makeEngine18LevelRecordRouter({getStatus=()=>null,env=process.env}={}){
 const router=express.Router();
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
 return router;
}
