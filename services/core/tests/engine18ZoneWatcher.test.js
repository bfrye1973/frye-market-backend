import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {parseOwnerZonePairs,profileInZone,refillPullRead,zoneRestingOrders,sizeClassFor,createZoneWatcher,zoneRecordRows,
 BOOK_QUALITY_LABEL,ZONE_DEFAULTS,spacingPairs,absorptionEvidence} from '../logic/engine18/engine18ZoneWatcher.js';
import {createLiveWorker} from '../logic/engine18/engine18LiveWorker.js';
import {loadOwnerZoneText} from '../logic/engine18/engine18LiveRunner.js';

// Synthetic only (no licensed data). Same layout as the owner file: parent | NEG # comment, blank parents, a duplicate.
const ZONES=`
6980.00-7040.00 | NEG 7000.00-7010.00 # synthetic main zone
                | NEG 7100.00-7120.00
                | NEG 7015.00-7025.00
                | NEG 7100.00-7120.00
`;
const T0=1796032800; // synthetic, multiple of 300 s
const bar=(i,o,c,{h,l,v=1000,buy=null,sell=null}={})=>({t:T0+i*60,o,c,h:h??Math.max(o,c)+0.5,l:l??Math.min(o,c)-0.5,v,
 buyAtAsk:buy??v/2,sellAtBid:sell??v/2});
// Drift above the zone, drop in on heavy volume with sellers aggressive yet price holding, sweep the low edge to 6997 and
// reclaim, then rally away. Optional tail: a 1-min full-body close below 7000 (warning) and a 5-min full-body break.
function day({tail=null}={}){
 const out=[];let p=7030;
 for(let i=0;i<60;i++){const c=7030+(i%2?0.5:-0.5);out.push(bar(i,p,c));p=c}
 for(let i=60;i<70;i++){const c=7030-(i-59)*1.8;out.push(bar(i,p,c));p=c}          // to 7012
 for(let i=70;i<75;i++){const c=7010-(i-70)*1.5;out.push(bar(i,p,c,{v:4000,buy:1200,sell:2800}));p=c} // in zone, heavy
 out.push(bar(75,p,7001,{l:6997,h:p+0.5,v:5000,buy:1500,sell:3500}));p=7001;                         // sweep + close back
 for(let i=76;i<80;i++){const c=7002+(i-76)*0.5;out.push(bar(i,p,c,{v:3000}));p=c}
 for(let i=80;i<120;i++){const c=Math.min(7030,7004+(i-79)*1);out.push(bar(i,p,c));p=c}
 if(tail==='warn'){ // back down, then ONE completed 1-min full-body close below 7000 at a 5-min bucket start
  for(let i=120;i<145;i++){const c=Math.max(7001,7030-(i-119)*1.2);out.push(bar(i,p,c));p=c}
  out.push(bar(145,6999.75,6998.5,{h:7000.25,l:6998.25}));
 }
 if(tail==='break'){
  for(let i=120;i<145;i++){const c=Math.max(7001,7030-(i-119)*1.2);out.push(bar(i,p,c));p=c}
  for(let i=145;i<156;i++){out.push(bar(i,6999,6996,{h:6999.5,l:6995.5}));p=6996}                 // 2 full 5-min bodies below
 }
 return out;
}
const worker=()=>createLiveWorker({ownerZoneText:ZONES});
const negCard=(s,id='NEG_7000.00_7010.00')=>s.zones.neg.find(z=>z.id===id);

test('owner zone pairing: same-line parent, containing parent, duplicates are one zone; file is read-only',()=>{
 const p=parseOwnerZonePairs(ZONES);
 assert.equal(p.neg.length,3,'duplicate NEG merged');
 assert.deepEqual(p.duplicates,[{zone:'NEG 7100-7120',lines:[3,5]}]);
 const main=p.neg.find(z=>z.lo===7000);assert.equal(main.mid,7005);assert.equal(main.parent.source,'SAME_LINE');
 assert.equal(p.neg.find(z=>z.lo===7015).parent.source,'CONTAINS');assert.equal(p.neg.find(z=>z.lo===7100).parent,null);
 assert.equal(p.parents.length,1);
 // the live worker only reads the repo zone file: bytes unchanged after loading it
 const f=fileURLToPath(new URL('../data/es-smz-manual-zones.txt',import.meta.url));
 const h=()=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');const before=h();
 const w=createLiveWorker({ownerZoneText:loadOwnerZoneText()});w.warm(day().slice(0,40));assert.ok(w.snapshot().zones);
 assert.equal(h(),before);
 const src=fs.readFileSync(fileURLToPath(new URL('../logic/engine18/engine18ZoneWatcher.js',import.meta.url)),'utf8');
 assert.ok(!/writeFile|appendFile|unlink|fs\./.test(src),'zone watcher does no file I/O');
});

test('profile inside a zone: volume, buy/sell, POC/HVN inside, x normal; untraded zone is not rated',()=>{
 const bins=[];for(let p=6990;p<7040;p++)bins.push({price:p,volume:p>=7000&&p<7010?500:100,buyAtAsk:p>=7000&&p<7010?150:50,sellAtBid:p>=7000&&p<7010?350:50});
 const prof={binPts:1,bins,poc:7004,hvn:[7004],airPockets:[],totalVolume:bins.reduce((a,b)=>a+b.volume,0),vah:7012,val:6998};
 const z=profileInZone(prof,{lo:7000,hi:7010});
 assert.equal(z.status,'OK');assert.equal(z.volume,5000+100);assert.equal(z.pocInside,true);assert.deepEqual(z.hvnInside,[7004]);
 assert.ok(z.xNormalPerBin>4);assert.equal(z.sellPct>z.buyPct,true);
 assert.equal(profileInZone(prof,{lo:7100,hi:7120}).status,'NOT_TRADED_THIS_SESSION');
 assert.equal(profileInZone(null,{lo:1,hi:2}).status,'NO_PROFILE');
});

test('live worker: NEG card shows heavy volume, absorption, low-edge sweep DEFENDED, size class + drivers, plain English',()=>{
 const w=worker();w.warm(day());const s=w.snapshot();
 assert.equal(s.zones.schema,'engine18.zoneWatcher.v1');assert.equal(s.zones.ownerZones,'READ_ONLY');
 assert.equal(s.zones.bookQualityLabel,BOOK_QUALITY_LABEL);
 const c=negCard(s);assert.equal(c.asOf,s.t,'card carries the time it was known');
 assert.equal(c.edges.low.actsAs,'SUPPORT');assert.equal(c.edges.high.actsAs,'SUPPORT','price started above the zone');
 assert.equal(c.edges.low.vote,'DEFENDED');assert.equal(c.edges.low.sweepsCounted,1);assert.equal(c.edges.low.sweepExtreme,6997);
 assert.ok(c.tests.minutes>=6);assert.ok(c.tests.xNormal>=2,'in-zone volume well above normal');
 assert.ok(c.tests.sellPct>c.tests.buyPct);
 assert.ok(c.visits.length>=1&&c.visits[0].xNormal>=2);
 assert.equal(c.profile.status,'OK');assert.ok(c.profile.volume>0);
 assert.ok(['NORMAL','BIG'].includes(c.sizeClass));assert.ok(c.drivers.includes('TEST_VOLUME_X_NORMAL'));
 assert.ok(c.evidence.every(e=>typeof e.text==='string'));
 assert.equal(c.restingOrders.status,'NOT_CONNECTED_V1');assert.equal(c.restingOrders.qualityLabel,'not verified');
 assert.ok(c.parentCard&&c.parentCard.lo===6980);
 assert.match(c.summary,/NEG 7000-7010/);assert.match(c.summary,/Invalidation: low edge 7000 \(support\): a completed 5-min full-body close below/);
 assert.match(c.summary,/book not verified/);
 assert.ok(!/\b(buy|sell|long|short)\b/i.test(c.summary.replace(/buyers|sellers/g,'')),'no buy/sell wording');
 const untouched=negCard(s,'NEG_7100.00_7120.00');assert.equal(untouched.sizeClass,null);
 assert.equal(untouched.sizeClassReason,'ZONE_NOT_TRADED_THIS_SESSION');assert.equal(untouched.edges.low.actsAs,'RESISTANCE');
});

test('owner break rule on zone edges: 1-min full-body close = DEFENSE_FAILING only; completed 5-min full body = BROKEN',()=>{
 const a=worker();a.warm(day({tail:'warn'}));const ca=negCard(a.snapshot());
 assert.notEqual(ca.edges.low.vote,'BROKEN');assert.ok(ca.edges.low.voteWarnings.includes('DEFENSE_FAILING'));
 const b=worker();b.warm(day({tail:'break'}));const cb=negCard(b.snapshot());
 assert.equal(cb.edges.low.vote,'BROKEN');assert.ok(cb.edges.low.break5At>T0);
 assert.equal(cb.position,'BELOW');
});

test('no lookahead: the card at minute k is identical whether or not later minutes exist',()=>{
 const all=day({tail:'break'});const k=100;
 const full=worker();let atK=null;
 // feed one minute at a time through warm (same path), capture the card at k
 for(let i=0;i<all.length;i++){full.warm([all[i]]);if(i===k)atK=JSON.stringify(negCard(full.snapshot()))}
 const part=worker();part.warm(all.slice(0,k+1));
 // profile is session-cumulative and the same minutes were fed, so the whole card must match
 assert.equal(JSON.stringify(negCard(part.snapshot())),atK);
});

test('zone record rows: compact levels/states/votes/times only (no text, no bins)',()=>{
 const w=worker();w.warm(day());const s=w.snapshot();
 assert.deepEqual(s.zoneRecord,zoneRecordRows(s.zones));
 const r=s.zoneRecord.find(x=>x.id==='NEG_7000.00_7010.00');
 assert.equal(r.edges.low.vote,'DEFENDED');assert.equal(r.asOf,s.t);assert.equal(r.book.quality,'not verified');
 const txt=JSON.stringify(s.zoneRecord);assert.ok(!txt.includes('summary')&&!txt.includes('bins')&&!txt.includes('read"'));
 assert.ok(txt.length<6000);
});

test('kill switch: no zone text or zoneWatcher:false -> no zones in the snapshot',()=>{
 for(const w of [createLiveWorker({}),createLiveWorker({ownerZoneText:ZONES,zoneWatcher:false})]){
  w.warm(day().slice(0,40));assert.equal('zones' in w.snapshot(),false)}
});

test('size class: trade flow + profile caps at BIG; HUGE only from a live book (>= 3x median depth, >= 3 min)',()=>{
 const profile={status:'OK',xNormalPerBin:4,pocInside:true,poc:7005,hvnInside:[7005],lvnShare:0};
 const big=sizeClassFor({profile,tests:{xNormal:4,minutes:10},reads:{defense:2},edges:{},book:{hugeOrderLevel:false}});
 assert.equal(big.sizeClass,'BIG');assert.ok(big.drivers.includes('PROFILE_X_NORMAL'));
 const small=sizeClassFor({profile:{status:'OK',xNormalPerBin:0.5,pocInside:false,hvnInside:[],lvnShare:0.8},tests:{xNormal:0.6,minutes:4},reads:{defense:0},edges:{}});
 assert.equal(small.sizeClass,'SMALL');assert.ok(small.drivers.includes('THIN_INSIDE'));
 const huge=sizeClassFor({profile,tests:null,reads:{defense:0},edges:{},book:{hugeOrderLevel:true,qualityLabel:'not verified',status:'LIVE'}});
 assert.equal(huge.sizeClass,'HUGE');assert.ok(huge.drivers.includes('BOOK_HUGE'));
});

test('Plan B design: resting orders per band vs median depth, HUGE needs persistence, quality label always shown',()=>{
 const zone={lo:7000,hi:7010,mid:7005};const sides={low:'SUPPORT',mid:'SUPPORT',high:'RESISTANCE',body:'SUPPORT'};
 const off=zoneRestingOrders(zone,sides,null);assert.equal(off.status,'NOT_CONNECTED_V1');assert.equal(off.qualityLabel,'not verified');
 const bad=zoneRestingOrders(zone,sides,{quality:{state:'INVALID'}});assert.equal(bad.status,'BOOK_INVALID');assert.equal(bad.qualityLabel,'not verified');
 const bids=[{price:6999.75,qty:600,orders:30},{price:7000,qty:900,orders:40},{price:7000.25,qty:100,orders:5}];
 const book=h=>({t:T0,quality:{state:'DIAGNOSTIC'},bids,asks:[{price:7010,qty:50,orders:3}],touch:7012,depthByDistance:()=>100,
  history:{low:h},samples:{low:[{t:T0,qty:1500,traded:0},{t:T0+10,qty:1400,traded:900}]}});
 const early=zoneRestingOrders(zone,sides,book([1]));
 assert.equal(early.status,'LIVE');assert.equal(early.bands.low.bookSide,'BID');assert.ok(early.bands.low.relativeSize>=3);
 assert.equal(early.hugeOrderLevel,false,'only 2 min so far');assert.equal(early.qualityLabel,'not verified');
 const late=zoneRestingOrders(zone,sides,book([1,1,1]));assert.equal(late.hugeOrderLevel,true);
 assert.equal(late.bands.low.behavior.read,'REFILLING');
});

test('refill vs pull read',()=>{
 assert.equal(refillPullRead([{t:1,qty:1000,traded:0},{t:2,qty:300,traded:50}]).read,'PULLING');
 assert.equal(refillPullRead([{t:1,qty:1000,traded:0},{t:2,qty:900,traded:800}]).read,'REFILLING');
 assert.equal(refillPullRead([]).read,'NONE');
 assert.equal(ZONE_DEFAULTS.hugeMultiple,3);assert.equal(ZONE_DEFAULTS.hugePersistMin,3);
});

test('watcher survives bad input and reports before any minute',()=>{
 const zw=createZoneWatcher({text:ZONES});const c=zw.cards();assert.equal(c.asOf,null);assert.equal(c.neg.length,3);
 assert.match(c.neg[0].invalidation,/not armed yet/);
 zw.onMinute(bar(0,7030,7030));zw.onMinute(bar(0,7030,7030));  // duplicate minute ignored
 assert.equal(zw.cards().asOf,T0+60);
});

test('flow reads are attached to a zone only when in or near it, with their time',()=>{
 const zw=createZoneWatcher({text:ZONES});
 zw.onMinute(bar(0,7030,7030));
 zw.onMinute(bar(1,7008,7011),[{type:'ABSORPTION_BUYERS',read:'x'},{type:'VOLUME_SPIKE',read:'ignored type'}]);
 zw.onMinute(bar(2,7050,7050),[{type:'NO_DEFENSE',read:'far away'}]);
 zw.onMinute(bar(3,7050,7050),[{type:'FLOOR_DEFENDED',level:7001,read:'level inside'}]);
 const c=zw.cards().neg.find(z=>z.lo===7000);
 assert.equal(c.flowReads.defense,2);assert.equal(c.flowReads.noDefense,0);
 assert.deepEqual(c.flowReads.last.map(r=>r.t),[T0+120,T0+240]);
});

// ---- owner 40-pt midline spacing rule (Dec 1) ----
test('spacing: NEG midlines closer than 40 pts get a spacingWarning on both cards, with absorption evidence and a merge suggestion',()=>{
 // synthetic file: 7005 and 7020 mids are 15 apart (too close); 7110 is 90 from 7020 (fine)
 const zw=createZoneWatcher({text:ZONES});
 for(const m of day())zw.onMinute(m,[]);
 const z=zw.cards({});
 assert.equal(z.spacingRule.minMidlineGapPts,40);
 assert.equal(z.spacingRule.pairsTooClose.length,1);
 const p=z.spacingRule.pairsTooClose[0];assert.equal(p.gapPts,15);
 const a=z.neg.find(c=>c.mid===7005),b=z.neg.find(c=>c.mid===7020),far=z.neg.find(c=>c.mid===7110);
 assert.ok(a.spacingWarning&&b.spacingWarning);assert.equal(far.spacingWarning,null);
 assert.equal(a.spacingWarning[0].gapPts,15);assert.match(a.spacingWarning[0].suggestion,/merge/);
 assert.ok(a.spacingWarning[0].absorption[a.id]&&a.spacingWarning[0].absorption[b.id]);
 assert.match(a.summary,/only 15 pts/);
 assert.ok(zoneRecordRows(z).find(r=>r.id===a.id).spacing[0].gapPts===15);
});
test('spacing: owner-file shaped pairs 8 / 16 / 38 pts flagged; 40.2 and wider not; param adjustable',()=>{
 const mk=(lo,hi)=>({id:`NEG:${lo}-${hi}`,lo,hi,mid:(lo+hi)/2,edges:{},flowReads:{defense:0,noDefense:0}});
 const neg=[mk(7490,7520),mk(7501.25,7525),mk(7578,7626.25),mk(7599,7638),mk(7655.25,7677),mk(7694,7713.75),mk(7730.25,7758)];
 const pairs=spacingPairs(neg,40).map(x=>x.gapPts).sort((a,b)=>a-b);
 assert.deepEqual(pairs,[8.13,16.38,37.75]);
 assert.equal(spacingPairs(neg,10).length,1);
 assert.equal(absorptionEvidence(neg[0]).defenseReads,0);
});
