import test from 'node:test';
import assert from 'node:assert/strict';
import {rankLevels,heldCount,profileVolumeFactor} from '../logic/engine18/engine18MajorLevels.js';

const prof={poc:7359,bins:[7350,7352,7354,7356,7358,7359,7360,7398,7399,7400,7401,7402,7420].map(p=>({price:p,volume:p>=7354&&p<=7360?900:p>=7398&&p<=7402?600:100}))};
const L=(o)=>({id:'L'+o.price,side:o.price>7378?'SELL':'BUY',strengthExOwnerZone:2,sweepsCounted:0,defenseHistory:[],state:'SWEPT_AND_HELD',vote:'DEFENDED',...o});

test('picks strongest above and below; excludes broken; merges POC into the band/label',()=>{
 const lines=[L({price:7400,sweepsCounted:8,defenseHistory:[{type:'CEILING_DEFENDED',touches:3}]}),
  L({price:7420.25,sweepsCounted:7,state:'BROKEN_FLIP',vote:'BROKEN'}),
  L({price:7355.75,sweepsCounted:2,defenseHistory:[{type:'FLOOR_DEFENDED',touches:3}]}),
  L({price:7342.25,strengthExOwnerZone:1,state:'BROKEN_FLIP'})];
 const r=rankLevels({lines,price:7378,profile:prof});
 assert.equal(r.majors.above.price,7400);assert.equal(r.majors.above.role,'SELL WALL');
 assert.match(r.majors.above.shortLabel,/7,400 · SELL WALL · held 8×/);
 assert.equal(r.majors.below.price,7355.75);assert.equal(r.majors.below.withPoc,7359);
 assert.match(r.majors.below.shortLabel,/BUY FLOOR · held 3× · POC/);
 assert.ok(r.majors.below.band.hi>=7359);
 assert.match(r.majors.summary,/MAJOR above: 7,400 \(\w+\) · MAJOR below: 7,355.75 \(\w+\) · price between/);
 assert.equal(r.ranked.find(x=>x.price===7420.25).excluded,true);
 assert.equal(r.ranked.filter(x=>x.major).length,2);
});
test('none on a side when nothing qualifies; helpers',()=>{
 const r=rankLevels({lines:[L({price:7400,vote:'BROKEN'})],price:7378,profile:null});
 assert.equal(r.majors.above,null);assert.match(r.majors.summary,/MAJOR above: none/);
 assert.equal(heldCount({sweepsCounted:2,defenseHistory:[{type:'FLOOR_DEFENDED',touches:4}]}),4);
 assert.equal(profileVolumeFactor(null,7400),null);
 assert.ok(profileVolumeFactor(prof,7356)>1);
});
