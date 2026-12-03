import {execFileSync} from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync,openSync,closeSync,mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildCurrentWavelength} from "../logic/engine22/wave/buildCurrentWavelength.js";
import {buildAuthorizedWorkingStructureV1} from "../logic/engine22/wave/buildAuthorizedWorkingStructureV1.js";
import {buildWaveHistoryObservation,appendWaveHistoryObservation,readWaveHistory} from "../logic/engine22/history/waveHistoryJournalV1.js";
const states=()=>({minor:{activeWave:"W5",direction:"UP"},intermediate:{activeWave:"W3",direction:"UP"},primary:{activeWave:"W5",direction:"UP"}});
function fixture(){
 const currentWavelength=buildCurrentWavelength({symbol:"ES",currentPrice:7558.25});
 const degreeStates=states();
 const authorizedWorkingStructure=buildAuthorizedWorkingStructureV1({currentWavelength,degreeStates,publicationTime:"2026-10-31T20:00:00Z"});
 return {symbol:"ES",currentWavelength,degreeStates,authorizedWorkingStructure,sevenDegreeInvalidations:{degrees:{}}};
}
test("captures all seven current owner-selected degrees without flattening their selected source models",()=>{
 const result=buildWaveHistoryObservation({strategy:fixture(),observedAt:"2026-10-31T20:05:00Z"});
 assert.equal(result.ok,true);
 assert.equal(Object.keys(result.content.degrees).length,7);
 // Stale expectation fixed: owner commit 9df61275d0 (2026-11-16) moved the selection manifest from
 // revision 6 (Micro = ownerMicroCDownOct31) to revision 7 (Micro = ownerMicroAbcDownNov16Research);
 // PR #380 keeps revision 7 for publications before V8. The journal records the SELECTED Micro model,
 // so revision/corruption checks now edit that model (B high 7570.75). Contract checks are unchanged.
 assert.equal(result.content.selectionRevision,7);
 for (const degree of ["submicro","micro","subminute","minute","minor","intermediate","primary"]) {
  const data=result.content.degrees[degree];
  assert.equal(data.available,true,degree+" source model available");
  assert.ok(data.sourceModel && typeof data.sourceModel==="object");
  assert.equal(data.sourceModel.version??data.modelVersion,data.modelVersion);
 }
 assert.equal(result.content.noExecution,true);
});
test("records every changed publication, deduplicates identical state and verifies chain",()=>{
 const directory=mkdtempSync(join(tmpdir(),"engine22-history-"));
 try{
  const strategy=fixture();
  const a=buildWaveHistoryObservation({strategy,observedAt:"2026-10-31T20:05:00Z"});
  assert.equal(appendWaveHistoryObservation({directory,observation:a}).revision,1);
  assert.equal(appendWaveHistoryObservation({directory,observation:a}).status,"UNCHANGED");
  const revised=structuredClone(strategy);
  // Selected Micro model is ownerMicroAbcDownNov16Research since 9df61275d0 (see first test).
  revised.currentWavelength.degrees.micro.ownerMicroAbcDownNov16Research.anchors.bHigh=7575.5;
  const b=buildWaveHistoryObservation({strategy:revised,observedAt:"2026-10-31T20:06:00Z"});
  assert.equal(appendWaveHistoryObservation({directory,observation:b}).revision,2);
  const events=readWaveHistory({directory});
  assert.equal(events.length,2);
  assert.equal(events[0].content.degrees.micro.sourceModel.anchors.bHigh,7570.75);
  assert.equal(events[1].content.degrees.micro.sourceModel.anchors.bHigh,7575.5);
  assert.equal(events[0].content.selectionRevision,7);
 }finally{rmSync(directory,{recursive:true,force:true});}
});
test("rejects missing authority and missing event time",()=>{
 assert.equal(buildWaveHistoryObservation({strategy:{},observedAt:"2026-10-31T20:05:00Z"}).ok,false);
 assert.equal(buildWaveHistoryObservation({strategy:fixture()}).reason,"OBSERVATION_TIME_REQUIRED");
});

test("actual strategy-card publication captures Engine22 automatically",()=>{
 const source=readFileSync(new URL("../jobs/buildStrategySnapshot.js",import.meta.url),"utf8");
 const publish=source.indexOf("result.strategies[s.strategyId] = {\n  ...strategy,\n  executionState,\n};");
 const capture=source.indexOf("const wave=result.strategies[s.strategyId]?.engine22WaveStrategy;",publish);
 assert.ok(publish>=0&&capture>publish);
 assert.match(source.slice(capture,capture+1600),/appendWaveHistoryObservation/);
 assert.match(source.slice(capture,capture+1600),/engine22WaveHistory/);
});
test("snapshot publication time alone does not create a duplicate history revision",()=>{
 const directory=mkdtempSync(join(tmpdir(),"engine22-history-dedupe-"));
 try{
  const a=fixture(),b=structuredClone(a);
  b.authorizedWorkingStructure.publishedAt="2026-10-31T20:10:00Z";
  assert.equal(appendWaveHistoryObservation({directory,observation:buildWaveHistoryObservation({strategy:a,observedAt:"2026-10-31T20:05:00Z"})}).status,"APPENDED");
  assert.equal(appendWaveHistoryObservation({directory,observation:buildWaveHistoryObservation({strategy:b,observedAt:"2026-10-31T20:10:00Z"})}).status,"UNCHANGED");
  assert.equal(readWaveHistory({directory}).length,1);
 }finally{rmSync(directory,{recursive:true,force:true});}
});

test("rejects corrupt earlier chain before appending",()=>{
 const directory=mkdtempSync(join(tmpdir(),"engine22-history-corrupt-"));
 try{
  const observation=buildWaveHistoryObservation({strategy:fixture(),observedAt:"2026-10-31T20:05:00Z"});
  appendWaveHistoryObservation({directory,observation});
  const file=join(directory,"wave-history.v1.jsonl");
  const event=JSON.parse(readFileSync(file,"utf8").trim());
  // Selected Micro model is ownerMicroAbcDownNov16Research since 9df61275d0 (see first test).
  event.content.degrees.micro.sourceModel.anchors.bHigh=9999;
  writeFileSync(file,JSON.stringify(event)+"\n");
  assert.throws(()=>appendWaveHistoryObservation({directory,observation}),/JOURNAL_INTEGRITY_FAILURE/);
  assert.equal(readFileSync(file,"utf8").trim().split("\n").length,1);
 }finally{rmSync(directory,{recursive:true,force:true});}
});
test("interrupted writes and malformed records fail closed",()=>{
 for(const payload of ['{"schema":"unfinished"',"{not-json}\n"]){
  const directory=mkdtempSync(join(tmpdir(),"engine22-history-interrupt-"));
  try{
   writeFileSync(join(directory,"wave-history.v1.jsonl"),payload);
   const observation=buildWaveHistoryObservation({strategy:fixture(),observedAt:"2026-10-31T20:05:00Z"});
   assert.throws(()=>appendWaveHistoryObservation({directory,observation}),/JOURNAL_INTERRUPTED_WRITE|JOURNAL_MALFORMED_RECORD/);
   assert.equal(readFileSync(join(directory,"wave-history.v1.jsonl"),"utf8"),payload);
  }finally{rmSync(directory,{recursive:true,force:true});}
 }
});
test("concurrent writer lock rejects second writer without modifying history",()=>{
 const directory=mkdtempSync(join(tmpdir(),"engine22-history-lock-"));
 try{
  const fd=openSync(join(directory,".writer.lock"),"wx");
  try{
   const observation=buildWaveHistoryObservation({strategy:fixture(),observedAt:"2026-10-31T20:05:00Z"});
   assert.throws(()=>appendWaveHistoryObservation({directory,observation}),/JOURNAL_WRITER_LOCK_UNAVAILABLE/);
   assert.equal(readWaveHistory({directory}).length,0);
  }finally{closeSync(fd);}
 }finally{rmSync(directory,{recursive:true,force:true});}
});
test("history persists across independent reader invocations",()=>{
 const directory=mkdtempSync(join(tmpdir(),"engine22-history-restart-"));
 try{
  const observation=buildWaveHistoryObservation({strategy:fixture(),observedAt:"2026-10-31T20:05:00Z"});
  appendWaveHistoryObservation({directory,observation});
  assert.equal(readWaveHistory({directory})[0].contentHash,observation.contentHash);
  assert.equal(readWaveHistory({directory}).length,1);
 }finally{rmSync(directory,{recursive:true,force:true});}
});

test("journal survives a fresh Node process restart on the same mounted directory",()=>{
 const directory=mkdtempSync(join(tmpdir(),"engine22-history-process-restart-"));
 try{
  const observation=buildWaveHistoryObservation({strategy:fixture(),observedAt:"2026-10-31T20:05:00Z"});
  appendWaveHistoryObservation({directory,observation});
  const moduleUrl=new URL("../logic/engine22/history/waveHistoryJournalV1.js",import.meta.url).href;
  const code=`import {readWaveHistory} from ${JSON.stringify(moduleUrl)};process.stdout.write(String(readWaveHistory({directory:process.argv[1]}).length));`;
  const output=execFileSync(process.execPath,["--input-type=module","-e",code,directory],{encoding:"utf8"});
  assert.equal(output,"1");
 }finally{rmSync(directory,{recursive:true,force:true});}
});
