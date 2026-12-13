#!/usr/bin/env node
// Explicit local, read-only diagnostic. Does not fetch data, modify runtime,
// save licensed bars, schedule jobs or emit trading instructions.
// Usage: node services/core/scripts/crossMarketsOfflineReport.mjs --input /private/capture.json --as-of 1796932800000
import fs from "node:fs";
import {buildOfflineCrossMarketsReport} from "../logic/engine25/crossMarketsOfflineAcceptanceV1.js";

function cli(args){
  const index=args.indexOf("--input"),asOfIndex=args.indexOf("--as-of");
  if(index<0||!args[index+1]||asOfIndex<0||!args[asOfIndex+1])
    throw Error("REQUIRED_ARGS: --input absolute/path.json --as-of epoch_ms");
  const file=args[index+1],asOf=Number(args[asOfIndex+1]);
  if(!Number.isInteger(asOf)||asOf<1e12)throw Error("INVALID_AS_OF_EPOCH_MS");
  const size=fs.statSync(file).size;
  if(size<=0||size>20*1024*1024)throw Error("CAPTURE_SIZE_OUT_OF_BOUNDS");
  const capture=JSON.parse(fs.readFileSync(file,"utf8"));
  const result=buildOfflineCrossMarketsReport({capture,nowMs:asOf});
  // Only derived metadata and states, never raw licensed OHLC bars or credentials.
  const statuses=Object.fromEntries(Object.entries(
    result.preview?.observation?.instruments??{}
  ).map(([id,v])=>[id,{
    status:v.status,asOf:v.asOf??null,reason:v.reason??null,
    structure:v.structure?.state??null,smiDirection:v.smi?.direction??null
  }]));
  return {schema:"engine25.crossMarkets.offlineCli.v1",asOf,
    captureValid:result.ok,sourceErrors:result.inputErrors??{},
    instrumentStatuses:statuses,overview:result.preview?.assessment?.overview??"UNAVAILABLE",
    mode:"OFFLINE_RESEARCH_ONLY",noExecution:true};
}
try{
  process.stdout.write(JSON.stringify(cli(process.argv.slice(2)),null,2)+"\n");
}catch(err){
  process.stderr.write(JSON.stringify({ok:false,error:String(err?.message||err)})+"\n");
  process.exitCode=1;
}
