import test from "node:test";
import assert from "node:assert/strict";
import {describeCrossMarkets} from "../logic/engine25/crossMarketsAssessmentV1.js";
const instrument=(state,momentum="RISING")=>({
 status:"CURRENT",structure:{state},smi:{direction:momentum}
});
const make=(instruments)=>({asOf:1800000000000,instruments});
test("QQQ and NVIDIA weakness is one technology group, not two votes",()=>{
 const r=describeCrossMarkets({snapshot:make({
  ES:instrument("DOWNTREND","FALLING"),QQQ:instrument("DOWNTREND","FALLING"),
  NVDA:instrument("DOWNTREND","FALLING"),BTC:instrument("DOWNTREND","FALLING")
 })});
 assert.equal(r.overview,"RISK_LEADERSHIP_STILL_WEAK");
 assert.equal(r.groups.technology.independentVotes,1);
 assert.equal(r.noExecution,true);
});
test("tech SMI rising inside a downtrend is not structural confirmation",()=>{
 const r=describeCrossMarkets({snapshot:make({
  ES:instrument("DOWNTREND"),QQQ:instrument("DOWNTREND"),
  NVDA:instrument("DOWNTREND"),BTC:instrument("DOWNTREND")
 })});
 assert.equal(r.overview,"TECH_MOMENTUM_EARLY_UNCONFIRMED");
 assert.equal(r.groups.technology.assessment,"BOTH_MOMENTUM_RECOVERING_WITHIN_DOWNTREND");
});
test("broad recovery requires risk leadership, VIX contraction and ES structure",()=>{
 const baseline={QQQ:instrument("UPTREND"),NVDA:instrument("UPTREND"),
  BTC:instrument("UPTREND"),VIX:instrument("DOWNTREND","FALLING")};
 assert.notEqual(describeCrossMarkets({snapshot:make({
  ...baseline,ES:instrument("DOWNTREND")})}).overview,"BROAD_RECOVERY_EVIDENCE_PRESENT");
 assert.equal(describeCrossMarkets({snapshot:make({
  ...baseline,ES:instrument("UPTREND")})}).overview,"BROAD_RECOVERY_EVIDENCE_PRESENT");
});
test("oil and bonds remain contextual with asymmetric yield/TLT interpretation",()=>{
 const r=describeCrossMarkets({snapshot:make({
  WTI:instrument("DOWNTREND"),BRENT:instrument("DOWNTREND"),
  US10Y:instrument("DOWNTREND"),US30Y:instrument("DOWNTREND"),
  TLT:instrument("UPTREND")})});
 assert.equal(r.groups.energy.assessment,"BOTH_CRUDE_DOWNTREND");
 assert.equal(r.groups.rates.assessment,"YIELDS_DOWN_DURATION_UP");
 assert.equal(r.overview,"MIXED_OR_INSUFFICIENT_EVIDENCE");
});
test("stale or missing NVDA prevents false two-stock technology agreement",()=>{
 const r=describeCrossMarkets({snapshot:make({
  QQQ:instrument("UPTREND"),NVDA:{status:"STALE"},
  BTC:instrument("UPTREND"),VIX:instrument("DOWNTREND","FALLING"),
  ES:instrument("UPTREND")})});
 assert.equal(r.groups.technology.status,"PARTIAL");
 assert.equal(r.groups.technology.assessment,"PARTIAL_OR_UNAVAILABLE");
 assert.notEqual(r.overview,"BROAD_RECOVERY_EVIDENCE_PRESENT");
});

test("assessment reports inverse VIX support without double-counting technology",()=>{
 const asOf=1800000000000;
 const es={...instrument("DOWNTREND","FALLING"),asOf};
 const vix={...instrument("DOWNTREND","RISING"),asOf,
   smi:{direction:"RISING",main:-40}};
 const r=describeCrossMarkets({snapshot:make({ES:es,VIX:vix})});
 assert.equal(r.esVixConfirmation.state,"BEARISH_ES_PRESSURE_CONFIRMED_BY_VIX");
 assert.equal(r.esVixConfirmation.status,"CURRENT");
 assert.equal(r.noExecution,true);
});
test("assessment cannot report inverse VIX confirmation with stale quotes",()=>{
 const es={...instrument("DOWNTREND","FALLING"),asOf:1800000000000};
 const vix={...instrument("DOWNTREND","RISING"),asOf:1800000000000-24*3600000};
 const r=describeCrossMarkets({snapshot:make({ES:es,VIX:vix})});
 assert.equal(r.esVixConfirmation.status,"UNAVAILABLE");
});
