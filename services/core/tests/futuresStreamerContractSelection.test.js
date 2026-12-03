import test from "node:test";
import assert from "node:assert/strict";
import router,{resolveFuturesContract as resolveStreamer} from
 "../..//streamer/routes/futuresStream.js";
import {resolveFuturesContract as resolveCore} from
 "../providers/futuresOhlcProvider.js";

const keys=["ES_CONTRACT_OVERRIDE","FUTURES_ES_CONTRACT_OVERRIDE"];
async function withOverrides(values,action) {
 const old=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 try{
   for(const key of keys)delete process.env[key];
   Object.assign(process.env,values);
   return await action();
 }finally{
   for(const key of keys) {
     if(old[key]===undefined)delete process.env[key];
     else process.env[key]=old[key];
   }
 }
}
test("streamer and core both honor ESZ6 without making snapshot requests",async()=>{
 await withOverrides({ES_CONTRACT_OVERRIDE:"ESZ6"},async()=>{
   const a=await resolveStreamer("ES");
   const b=await resolveCore("ES");
   assert.equal(a.ok,true);
   assert.equal(a.resolvedSymbol,"ESZ6");
   assert.equal(b.resolvedSymbol,"ESZ6");
   assert.equal(a.selectionRule,b.selectionRule);
 });
});
test("streamer expired and invalid overrides never silently select March",async()=>{
 await withOverrides({ES_CONTRACT_OVERRIDE:"ESZ5"},async()=>{
   const a=await resolveStreamer("ES");
   assert.equal(a.ok,false);
   assert.equal(a.error,"CONTRACT_OVERRIDE_EXPIRED");
   assert.equal(a.resolvedSymbol,undefined);
 });
 await withOverrides({ES_CONTRACT_OVERRIDE:"NQZ6"},async()=>{
   const a=await resolveStreamer("ES");
   assert.equal(a.ok,false);
   assert.equal(a.error,"CONTRACT_OVERRIDE_UNRECOGNISED");
 });
});
test("streamer /resolve returns 502 when override invalid",async()=>{
 await withOverrides({ES_CONTRACT_OVERRIDE:"ESZ5"},async()=>{
   const layer=router.stack.find(l=>l.route?.path==="/resolve");
   assert.ok(layer,"streamer resolver endpoint exists");
   let statusCode=200,payload=null;
   const res={
     status(code){statusCode=code;return this;},
     json(value){payload=value;return this;}
   };
   await layer.route.stack[0].handle({query:{symbol:"ES"}},res);
   assert.equal(statusCode,502);
   assert.equal(payload.ok,false);
   assert.equal(payload.error,"CONTRACT_OVERRIDE_EXPIRED");
 });
});
