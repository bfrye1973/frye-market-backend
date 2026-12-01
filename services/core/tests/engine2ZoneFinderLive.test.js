// Engine 2 Zone Finder live (shadow chart proposals) + owner zone source. Synthetic fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {proposeLiveZones,enforceMidlineGap,refineMidline,createZoneFinderLive,iou} from '../logic/engine18/engine2ZoneFinderLive.js';
import {createOwnerZoneSource,dedupeZoneText} from '../logic/engine18/engine18OwnerZoneSource.js';
import {parseOwnerZones} from '../logic/engine18/engine18LiquidityMap.js';
import {createLiveWorker} from '../logic/engine18/engine18LiveWorker.js';

const H=3600,T0=1796000000-(1796000000%H);
// 30 days of synthetic 1h bars: two heavy consolidation areas (7300 and 7420) separated by fast travel.
function bars(){const out=[];let t=T0-30*24*H;
 for(let i=0;i<30*24;i++,t+=H){const area=(Math.floor(i/48)%2)?7420:7300;const o=area+((i%7)-3)*1.5;
  out.push({time:t,open:o,high:o+4,low:o-4,close:o+((i%3)-1),volume:area===7300?9000:7000})}
 return out}

test('proposals: heavy areas found, midlines ≥40 pts apart, labelled DEMAND/SUPPLY vs price, no lookahead',()=>{
 const b=bars();const asOfMs=(T0+H)*1000;
 const p=proposeLiveZones(b,{asOfMs,price:7360});
 assert.ok(p.length>=2);
 for(let i=1;i<p.length;i++)assert.ok(p[i].mid-p[i-1].mid>=40);
 assert.ok(p.some(z=>z.kind==='DEMAND'&&Math.abs(z.mid-7300)<15));
 assert.ok(p.some(z=>z.kind==='SUPPLY'&&Math.abs(z.mid-7420)<15));
 for(const z of p)assert.ok(z.evidence.some(e=>e.startsWith('MID:')));
 // a future bar must not change anything (closed bars only)
 const fut=[...b,{time:T0+5*H,open:7600,high:7700,low:7600,close:7650,volume:1e7}];
 assert.deepEqual(proposeLiveZones(fut,{asOfMs,price:7360}).map(z=>z.mid),p.map(z=>z.mid));
});

test('midline = absorption price from session buy/sell bins (owner priority), else POC-in-zone',()=>{
 const z={lo:7290,hi:7310,mid:7300};
 const sp={bins:[{price:7295,volume:500,buyAtAsk:300,sellAtBid:200},{price:7302,volume:900,buyAtAsk:200,sellAtBid:700},{price:7306,volume:400,buyAtAsk:250,sellAtBid:150}]};
 const d=refineMidline(z,{kind:'DEMAND',sessionProfile:sp});assert.equal(d.mid,7302);assert.equal(d.basis,'ABSORPTION_SELLERS_SESSION');
 const s=refineMidline(z,{kind:'SUPPLY',sessionProfile:sp});assert.equal(s.mid,7295);
 const r=refineMidline(z,{kind:'DEMAND',rowsProfile:{rows:[{lo:7290,hi:7295,volume:10},{lo:7305,hi:7310,volume:50}]}});
 assert.equal(r.basis,'POC_IN_ZONE_MULTIDAY');assert.equal(r.mid,7307.5);
});

test('owner match: overlap or midline within 10 pts; owner zones never modified',()=>{
 const owner=[{kind:'NEG',lo:7290,hi:7315},{kind:'NEG',lo:7700,hi:7720}];const copy=JSON.stringify(owner);
 const p=proposeLiveZones(bars(),{asOfMs:(T0+H)*1000,price:7360,ownerZones:owner});
 const d=p.find(z=>Math.abs(z.mid-7300)<15);assert.ok(d.matchesOwner);assert.equal(d.matchesOwner.owner,'7290-7315');
 assert.equal(JSON.stringify(owner),copy);
 assert.ok(iou({lo:0,hi:10},{lo:5,hi:15})>0.3);
});

test('40-pt rule keeps the stronger proposal',()=>{
 const k=enforceMidlineGap([{lo:0,hi:10,mid:7300,score:2},{lo:0,hi:10,mid:7320,score:5},{lo:0,hi:10,mid:7400,score:1}]);
 assert.deepEqual(k.map(z=>z.mid),[7320,7400]);
});

test('runtime: firstProposedAt kept across refreshes; fetch failure keeps last proposals',async()=>{
 let n=0,fail=false;const clock=[(T0+H)*1000];
 const zf=createZoneFinderLive({fetchBars:async()=>{if(fail)throw Error('down');n++;return bars()},getPrice:()=>7360,now:()=>clock[0],setIntervalImpl:()=>null});
 await zf.refresh();const a=zf.snapshot();assert.ok(a.proposals.length);const f=a.proposals[0].firstProposedAt;
 clock[0]+=30*60000;await zf.refresh();assert.equal(zf.snapshot().proposals[0].firstProposedAt,f);
 fail=true;await zf.refresh();const c=zf.snapshot();assert.ok(c.error);assert.equal(c.proposals.length,a.proposals.length);
 assert.match(c.label,/not owner zones, not trade signals/);
});

test('owner zone source: main file replaces bundled copy, dedupes, keeps good zones on bad fetch',async()=>{
 const main='7487.25-7541.0 | NEG 7501.25-7525.00\n | NEG 7325.25-7378.50\n | NEG 7325.25-7378.50\n | NEG 7420.25-7445.25\n';
 assert.equal(dedupeZoneText(main).split('\n').filter(l=>l.includes('7325.25')).length,1);
 let body=main,ok=true,changes=0;
 const src=createOwnerZoneSource({parse:parseOwnerZones,fallbackText:' | NEG 7290-7348\n',
  fetchImpl:async()=>({ok,status:ok?200:500,text:async()=>body}),onChange:()=>changes++,setIntervalImpl:()=>null});
 assert.equal(src.current().source,'BUNDLED_FALLBACK');
 await src.refresh();assert.equal(src.current().source,'MAIN_BRANCH');assert.equal(changes,1);
 assert.ok(src.current().zones.some(z=>z.lo===7420.25&&z.hi===7445.25));
 assert.ok(!src.current().zones.some(z=>z.lo===7290));
 await src.refresh();assert.equal(changes,1); // unchanged content -> no rebuild
 body='garbage';await src.refresh();assert.ok(src.current().zones.length>=3);assert.ok(src.health().lastError);
 ok=false;await src.refresh();assert.equal(src.current().source,'MAIN_BRANCH');
});

test('worker.setOwnerZones rebuilds with the new zones and replays the session',()=>{
 const w=createLiveWorker({ownerZones:parseOwnerZones(' | NEG 7290-7348\n'),ownerZoneText:' | NEG 7290-7348\n',contract:'ESZ6'});
 const t0=1796079600;const mins=[];for(let i=0;i<40;i++){const p=7400+(i%5);mins.push({t:t0+i*60,o:p,h:p+1,l:p-1,c:p,v:100,sellAtBid:50,buyAtAsk:50,trades:10})}
 w.warm(mins);const before=w.core.sessionMinutes().length;
 const txt=' | NEG 7420.25-7445.25\n';const r=w.setOwnerZones({zones:parseOwnerZones(txt),text:txt,info:{source:'MAIN_BRANCH',hash:'abc'}});
 assert.equal(r.replayedMinutes,before);assert.equal(r.replayErrors,0);
 const s=w.snapshot();assert.equal(s.ownerZones.source,'MAIN_BRANCH');
 if(s.zones)assert.ok(JSON.stringify(s.zones).includes('7420.25'));
 assert.ok(!JSON.stringify(s.zones||[]).includes('7290-7348'));
});
