import test from "node:test";
import assert from "node:assert/strict";
import {firstValidEsPrice,normalizeEsEngine1Context} from
 "../logic/engine11/normalizeEsEngine1Context.js";
const levels=[{id:"UPPER",lo:7400,hi:7420,price:7410,strength:80,confidence:0.8}];
test("failed override cannot turn null price into zero or activate an old shelf",()=>{
 const out=normalizeEsEngine1Context({
   ok:false,current_price:null,meta:{current_price_anchor:null,
     health:{status:"CONTRACT_OVERRIDE_EXPIRED"}},levels,
 });
 assert.equal(out.ok,false);
 assert.equal(out.meta.current_price,null);
 assert.equal(out.meta.currentPrice,null);
 assert.equal(out.active.shelf,null);
 assert.equal(out.nearest.shelf,null);
 assert.equal(out.render.shelves.length,1,"shelf geometry remains visible");
 assert.equal(out.render.shelves[0].distancePts,null);
 assert.equal(out.render.shelves[0].strength,80);
 assert.equal(out.meta.health.status,"CONTRACT_OVERRIDE_EXPIRED");
});
test("do not allow stale numeric metadata to override unhealthy source",()=>{
 const out=normalizeEsEngine1Context({ok:false,current_price:null,
   meta:{current_price_anchor:7470},levels});
 assert.equal(out.meta.current_price,null);
 assert.equal(out.active.shelf,null);
});
test("healthy ESZ6 current_price remains numeric, unchanged",()=>{
 const out=normalizeEsEngine1Context({ok:true,current_price:7350.25,
   meta:{contract:{resolvedSymbol:"ESZ6"}},levels});
 assert.equal(out.meta.current_price,7350.25);
 assert.equal(out.meta.currentPrice,7350.25);
 assert.equal(out.meta.contract.resolvedSymbol,"ESZ6");
 assert.equal(out.render.shelves.length,1);
});
test("healthy malformed, empty, zero and boolean prices cannot be used",()=>{
 for(const bad of [null,undefined,"",0,"0",false,true,"NaN",-70]){
   const out=normalizeEsEngine1Context({ok:true,current_price:bad,levels});
   assert.equal(out.meta.current_price,null,String(bad));
   assert.equal(out.active.shelf,null);
 }
});
test("price helper preserves nonprice firstNumber behaviour",()=>{
 assert.equal(firstValidEsPrice(null,undefined,"",7349.75),7349.75);
 assert.equal(firstValidEsPrice(null,0,false),null);
});
test("healthy missing price never activates shelf through Number(null)",()=>{
 const out=normalizeEsEngine1Context({ok:true,levels:[{id:"ZERO",lo:-1,hi:1}]});
 assert.equal(out.active.shelf,null);
 assert.equal(out.nearest.shelf,null);
});
