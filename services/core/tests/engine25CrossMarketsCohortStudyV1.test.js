import test from "node:test";
import assert from "node:assert/strict";
import {evaluateResearchCohort} from "../logic/engine25/crossMarketsCohortStudyV1.js";
const H=14400000,T=1800000000000;
const mk=(id,symbol,direction,at,type="SMI_CROSS_UP")=>({
  id,symbol,type,direction,knownAt:T+at*H
});
const bars=Array.from({length:26},(_,i)=>({
  time:T+i*H,endTime:T+(i+1)*H,high:101+i,low:99+i,close:100+i
}));
const intervals=[
  {id:"week1",start:T,end:T+10*H},
  {id:"week2",start:T+12*H,end:T+23*H}
];
const study=(options={})=>evaluateResearchCohort({
  symbol:"BTC",leaderEvents:[],esEvents:[],esBars:bars,
  nowMs:T+26*H,horizonMs:H,splitAtMs:T+11*H,
  eligibleIntervals:intervals,embargoMs:0,maximumLeadMs:6*H,
  ...options
});
test("same-session chronological matching works in train and holdout",()=>{
 const r=study({leaderEvents:[mk("btc1","BTC","UP",2),mk("btc2","BTC","UP",13)],
   esEvents:[mk("es1","ES","UP",3),mk("es2","ES","UP",14)]});
 assert.equal(r.train.matchedEventCount,1);
 assert.equal(r.holdout.matchedEventCount,1);
 assert.equal(r.train.gradedEpisodes,1);
 assert.equal(r.holdout.gradedEpisodes,1);
 assert.equal(r.train.observedFollowThroughPercent,null);
 assert.equal(r.noExecution,true);
});
test("close-of-week BTC event cannot lead next-session ES event",()=>{
 const r=study({leaderEvents:[mk("btc1","BTC","UP",9)],
  esEvents:[mk("es1","ES","UP",13)]});
 assert.equal(r.train.matchedEventCount,0);
 assert.equal(r.holdout.matchedEventCount,0);
 assert.equal(r.train.ungradableEpisodes,0); // event horizon is within week1 boundary
});
test("horizon crossing a market window is ungradable",()=>{
 const r=study({leaderEvents:[mk("btc1","BTC","UP",9)],horizonMs:2*H});
 assert.equal(r.train.gradedEpisodes,0);
 assert.equal(r.train.ungradableEpisodes,1);
});
test("simultaneous BTC and ES change is not evidence BTC led",()=>{
 const r=study({leaderEvents:[mk("btc1","BTC","UP",2)],
  esEvents:[mk("es1","ES","UP",2)]});
 assert.equal(r.train.matchedEventCount,0);
});
test("holdout embargo prevents train outcomes crossing into evaluation period",()=>{
 const r=study({leaderEvents:[mk("btc1","BTC","UP",9)],
  horizonMs:2*H,eligibleIntervals:[{id:"long",start:T,end:T+25*H}]});
 assert.equal(r.train.gradedEpisodes,0);
 assert.equal(r.train.ungradableEpisodes,1);
});
test("rapid repeated crossovers are counted as one episode",()=>{
 const r=study({leaderEvents:[mk("b1","BTC","UP",2),mk("b2","BTC","UP",3)],
   episodeSeparationMs:2*H});
 assert.equal(r.train.eligibleLeaderEvents,2);
 assert.equal(r.train.independentEpisodeCount,1);
});
test("invalid intervals cannot hide an ambiguous overlap",()=>{
 assert.throws(()=>study({eligibleIntervals:[
   {id:"x",start:T,end:T+5*H},{id:"y",start:T+4*H,end:T+10*H}
 ]}),/OVERLAPPING_ELIGIBLE_INTERVALS/);
});

test("duplicate overlap window IDs cannot join unrelated historical sessions",()=>{
 assert.throws(()=>study({eligibleIntervals:[
   {id:"repeat",start:T,end:T+10*H},
   {id:"repeat",start:T+12*H,end:T+23*H}
 ]}),/DUPLICATE_ELIGIBLE_INTERVAL_ID/);
});
test("missing ES 4-hour bar inside a session is ungradable, not follow-through",()=>{
 const incomplete=bars.filter(b=>b.time!==T+2*H);
 const r=study({leaderEvents:[mk("btc1","BTC","UP",2)],esBars:incomplete});
 assert.equal(r.train.gradedEpisodes,0);
 assert.equal(r.train.ungradableEpisodes,1);
 assert.equal(r.train.observedFollowThroughPercent,null);
 assert.equal(r.train.directionalFollowThrough,0);
 assert.equal(r.train.oppositeDirection,0);
});
test("consecutive 4-hour ES bars in same session remain eligible",()=>{
 const r=study({leaderEvents:[mk("btc1","BTC","UP",2)]});
 assert.equal(r.train.gradedEpisodes,1);
});

test("separate market sessions count as independent episodes even within cooldown",()=>{
 const r=study({
   splitAtMs:T+30*H,nowMs:T+31*H,
   leaderEvents:[mk("end-week1","BTC","UP",9),mk("start-week2","BTC","UP",13)],
   episodeSeparationMs:10*H
 });
 assert.equal(r.train.eligibleLeaderEvents,2);
 assert.equal(r.train.independentEpisodeCount,2);
});
