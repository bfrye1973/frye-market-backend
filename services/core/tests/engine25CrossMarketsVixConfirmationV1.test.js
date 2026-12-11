import test from "node:test";
import assert from "node:assert/strict";
import {describeInverseVixConfirmation} from "../logic/engine25/crossMarketsVixConfirmationV1.js";
const T=1800000000000;
const current=(direction,asOf=T,status="CURRENT")=>({
  status,asOf,smi:{direction,main:direction==="RISING"?40:-40}});
test("ES falling while VIX rising confirms bearish pressure even if VIX SMI is below zero",()=>{
 const r=describeInverseVixConfirmation({
  es:current("FALLING"),vix:current("RISING")});
 assert.equal(r.state,"BEARISH_ES_PRESSURE_CONFIRMED_BY_VIX");
 assert.equal(r.status,"CURRENT");
 assert.equal(r.noExecution,true);
});
test("ES rising and VIX falling is bullish momentum agreement, not trade authorization",()=>{
 const r=describeInverseVixConfirmation({es:current("RISING"),vix:current("FALLING")});
 assert.equal(r.state,"BULLISH_ES_MOMENTUM_SUPPORTED_BY_VIX");
 assert.equal(r.noPermissionCreated,true);
});
test("same-direction ES and VIX is divergence for further review",()=>{
 const r=describeInverseVixConfirmation({es:current("RISING"),vix:current("RISING")});
 assert.equal(r.state,"ES_VIX_DIRECTIONAL_DIVERGENCE");
});
test("missing VIX, stale VIX, missing known times never produce confirmation",()=>{
 assert.equal(describeInverseVixConfirmation({
  es:current("FALLING")}).status,"UNAVAILABLE");
 assert.equal(describeInverseVixConfirmation({
  es:current("FALLING"),vix:current("RISING",T,"STALE")}).status,"UNAVAILABLE");
 assert.equal(describeInverseVixConfirmation({
  es:current("FALLING"),vix:current("RISING",null)}).status,"UNAVAILABLE");
});
test("VIX yesterday cannot confirm today's ES momentum",()=>{
 const r=describeInverseVixConfirmation({
  es:current("FALLING"),vix:current("RISING",T-24*3600000)});
 assert.equal(r.status,"UNAVAILABLE");
 assert.equal(r.reason,"AS_OF_SKEW_EXCEEDS_LIMIT");
});
test("provisional source observation remains provisional, never CURRENT",()=>{
 const r=describeInverseVixConfirmation({
  es:current("FALLING",T,"PROVISIONAL"),
  vix:current("RISING",T,"PROVISIONAL"),requireCurrent:false});
 assert.equal(r.status,"PROVISIONAL");
 assert.equal(r.state,"BEARISH_ES_PRESSURE_CONFIRMED_BY_VIX");
});
