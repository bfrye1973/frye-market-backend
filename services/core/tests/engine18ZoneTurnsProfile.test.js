// Engine 1 zone history inputs (worker): candle turns + in-zone profile. SYNTHETIC only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createZoneFeed} from '../logic/engine18/engine18ZoneFeed.js';
import {zoneProfiles} from '../logic/engine18/engine18LiveWorker.js';
import {createSessionProfile} from '../logic/engine18/engine18SessionProfile.js';

const Z={id:'NEG_7325.25_7364.25',kind:'NEG',lo:7325.25,hi:7364.25,mid:7344.75};
const T0=Date.parse('2026-12-04T02:00:00Z')/1000;
const bar=(i,o,h,l,c,v=500,ss=0.5)=>({t:T0+i*60,o,h,l,c,v,sellAtBid:Math.round(v*ss),buyAtAsk:Math.round(v*(1-ss))});

test('turns: wick rejection below the midline, midline test held, body close beyond top (closed 5m/10m only)', ()=>{
 const f=createZoneFeed({zones:[Z]});let i=0;
 for(let k=0;k<20;k++)f.onMinute(bar(i++,7350,7350.5,7349.5,7350));         // sit inside, above mid
 // 5m bar with a long lower wick through the midline, closing back above
 f.onMinute(bar(i++,7350,7350.5,7346,7347));f.onMinute(bar(i++,7347,7347.5,7340,7346));f.onMinute(bar(i++,7346,7348,7345.5,7347.5));
 f.onMinute(bar(i++,7347.5,7349,7347,7348.5));f.onMinute(bar(i++,7348.5,7349.5,7348,7349));
 for(let k=0;k<5;k++)f.onMinute(bar(i++,7349,7350,7348.5,7349.5));
 // move up and close a full 5m body above the top
 for(let k=0;k<10;k++){const c=7352+k*1.6;f.onMinute(bar(i++,c-1.6,c+0.25,c-1.8,c))}
 for(let k=0;k<5;k++){const c=7368+k;f.onMinute(bar(i++,c-1,c+0.25,c-1.25,c))}
 const z=f.snapshot({price:7372}).zones[0];assert.ok(z.turns.length>0);
 const kinds=z.turns.flatMap(t=>t.kinds.map(k=>`${t.tf}:${k.kind}:${k.level}`));
 assert.ok(kinds.some(x=>/WICK_REJECTION:MIDLINE/.test(x)),kinds.join(','));
 assert.ok(kinds.some(x=>/MIDLINE_TEST:MIDLINE/.test(x)));
 assert.ok(kinds.some(x=>/BODY_CLOSE_BEYOND_TOP/.test(x)));
 assert.ok(z.turns.every(t=>t.tf==='5m'||t.tf==='10m'));assert.equal(z.bufferPts,5.85);
});

test('zone profile: in-zone POC, edge drop-off, zones beyond +/-150 pts skipped', ()=>{
 const sp=createSessionProfile();const t=T0;
 // trades: heavy at 7346, tapering toward the edges
 const prints=[[7346,900],[7347,700],[7345,650],[7350,300],[7340,250],[7356,120],[7333,100],[7362,40],[7328,30]];
 for(const [p,v] of prints)sp.addTrade({tsSec:t,price:p,size:v,side:'BUY'});
 const zones={neg:[{id:Z.id,lo:Z.lo,hi:Z.hi},{id:'FAR',lo:7600,hi:7640}]};
 const out=zoneProfiles({zones,sp,price:7348,contract:'ESZ6'});
 assert.equal(out.length,1);assert.equal(out[0].zoneId,Z.id);
 assert.ok(out[0].totalVol>0);assert.equal(out[0].poc,7346);assert.equal(out[0].pocVsMidPts,1.25);
 assert.ok(out[0].dropOff.top>7346&&out[0].dropOff.bottom<7346);assert.equal(out[0].bufferPts,5.85);
});
