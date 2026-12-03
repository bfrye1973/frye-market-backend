import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionProfile,sessionStartFor} from '../logic/engine18/engine18SessionProfile.js';
import {createLevelEventDetector} from '../logic/engine18/engine18LevelEventDetector.js';
import {createLiveWorker} from '../logic/engine18/engine18LiveWorker.js';
import {createWatchedLevels} from '../logic/engine18/engine18WatchedLevels.js';

const utc=s=>Date.parse(s)/1000;

test('session start = 17:00 Chicago (CST and CDT), Monday session opens Sunday 17:00',()=>{
 assert.equal(sessionStartFor(utc('2026-11-30T18:00:00Z')),utc('2026-11-29T23:00:00Z')); // Mon 12:00 CT -> Sun 17:00 CST
 assert.equal(sessionStartFor(utc('2026-11-30T23:30:00Z')),utc('2026-11-30T23:00:00Z')); // after 17:00 CT -> new session
 assert.equal(sessionStartFor(utc('2026-07-15T15:00:00Z')),utc('2026-07-14T22:00:00Z')); // CDT: 17:00 CT = 22:00Z
});

test('profile: exact trades in fixed 1-pt bins, POC / value area / HVN / air pockets, new session resets',()=>{
 const p=createSessionProfile();const t0=utc('2026-11-30T15:00:00Z');
 const add=(price,size,side='B')=>p.addTrade({tsSec:t0,price,size,side});
 for(let i=0;i<20;i++)add(7350+i*0.25,5,'S');          // 7350–7354.75
 add(7352.5,500,'B');                                   // POC bin 7352
 for(let k=0;k<6;k++)add(7362+k*0.25,30,'B');           // node at 7362 after a gap 7355–7361
 const s=p.snapshot({contract:'ESZ6'});
 assert.equal(s.binPts,1);assert.equal(s.poc,7352);assert.equal(s.contract,'ESZ6');
 const b=s.bins.find(x=>x.price===7352);assert.equal(b.buyAtAsk,500);assert.equal(b.sellAtBid,20);
 assert.ok(s.val<=7352&&s.vah>7352);assert.ok(s.hvn.includes(7352));
 assert.ok(s.airPockets.some(a=>a.lo<=7356&&a.hi>=7360),'gap shows as an air pocket');
 assert.equal(s.approxShare,0);
 // a trade in the next session resets the profile
 p.addTrade({tsSec:utc('2026-11-30T23:05:00Z'),price:7400,size:1,side:'B'});
 assert.equal(p.snapshot().bins.length,1);
 // a late trade from the previous session goes to THAT session (kept for the 3-day profile), never the current one
 assert.equal(p.addTrade({tsSec:t0,price:7350,size:1,side:'B'}),true);
 assert.equal(p.snapshot().bins.length,1);
 const s3=p.snapshot({sessions:3});assert.equal(s3.sessionsIncluded,2);assert.equal(s3.label,'3-day');
 assert.ok(s3.totalVolume>p.snapshot().totalVolume);
});

test('profile: keeps the last 3 sessions; older sessions drop; 3-day merges them',()=>{
 const p=createSessionProfile();const base=utc('2026-11-30T23:05:00Z');
 for(let d=0;d<5;d++)p.addTrade({tsSec:base+d*86400,price:7300+d*20,size:10,side:'S'});
 assert.equal(p.sessionStarts().length,3);
 const s1=p.snapshot(),s3=p.snapshot({sessions:3});
 assert.equal(s1.poc,7380);assert.equal(s1.label,'session');
 assert.equal(s3.sessionsIncluded,3);assert.equal(s3.totalVolume,30);
 assert.ok(s3.bins.some(b=>b.price===7340&&b.volume===10)&&!s3.bins.some(b=>b.price===7320&&b.volume>0));
 // a trade older than the oldest kept session is ignored
 assert.equal(p.addTrade({tsSec:base,price:7300,size:1,side:'B'}),false);
});

test('profile: warm-start minutes spread over high-low (approx share reported); payload bounded',()=>{
 const p=createSessionProfile({maxBins:50});const t0=utc('2026-11-30T15:00:00Z');
 p.addMinuteApprox({t:t0,o:7350,h:7353.75,l:7350,c:7353,v:400,buyAtAsk:300,sellAtBid:100});
 let s=p.snapshot();assert.equal(s.bins.length,4);assert.equal(s.bins[0].volume,100);assert.equal(s.bins[0].buyAtAsk,75);assert.equal(s.approxShare,1);
 for(let i=0;i<300;i++)p.addTrade({tsSec:t0+60,price:7000+i,size:1,side:'S'});
 s=p.snapshot();assert.ok(s.bins.length<=75,'bounded');assert.ok(s.binPts>1);
});

test('counting: shallow or back-to-back sweeps are pokes, not counted; evidence unchanged',()=>{
 const d=createLevelEventDetector({reclaimHoldSec:60});const T=utc('2026-11-30T15:00:00Z');
 d.arm({id:'L',price:7348,side:'SUPPORT',source:'X',armedAt:T});
 let t=T;const bar=(l,c,h=c+0.5)=>{t+=60;d.onBar({t,o:c,h,l,c,v:100,bid:50,ask:50})};
 const away=()=>{bar(7356,7357);bar(7356,7357)};
 bar(7349,7350);bar(7347.5,7349);bar(7349,7350);bar(7349.5,7350.5); // 0.5-pt poke -> reclaimed, NOT counted
 away();bar(7350,7351);bar(7345,7349);bar(7349,7350);bar(7349,7351);   // 3-pt sweep, but < 5 min after previous -> not counted
 for(let i=0;i<8;i++)bar(7356,7357);                                  // wait well past 5 min
 bar(7350,7351);bar(7346,7349);bar(7349,7350);bar(7349,7351);           // 2-pt sweep, gap ok -> counted
 const ev=d.events().filter(e=>e.classification==='SWEEP_RECLAIMED');
 assert.equal(ev.length,3);
 assert.deepEqual(ev.map(e=>e.counted),[false,false,true]);
 assert.equal(ev[0].countReason,'PENETRATION_BELOW_MIN');assert.equal(ev[1].countReason,'TOO_SOON_AFTER_PREVIOUS');
 assert.equal(ev[0].penetration,0.5);
});

test('watched levels report counted sweeps and pokes separately',()=>{
 const T=utc('2026-11-30T15:00:00Z');const w=createWatchedLevels();
 w.add({id:'B',price:7374.5,side:'RESISTANCE',source:'E22_WAVE_B',armedAt:T});
 let t=T;const m=(h,c,l=c-0.5)=>{w.onMinute({t,o:c,h,l,c,v:100,sellAtBid:50,buyAtAsk:50});t+=60};
 m(7372,7371.5);m(7375,7373);m(7373.5,7373);m(7373,7372.5);          // 0.5-pt poke
 const s=w.snapshot()[0];assert.equal(s.sweepCount,0);assert.equal(s.pokeCount,1);assert.equal(s.sweeps[0].counted,false);
});

test('live worker snapshot carries the session profile (bins + POC) from warm start and live trades',()=>{
 const w=createLiveWorker({contract:'ESZ6'});const t0=utc('2026-11-30T14:00:00Z');
 const mins=[];for(let i=0;i<40;i++){const c=7360+(i%6);mins.push({t:t0+i*60,o:c,h:c+1,l:c-1,c,v:1000,buyAtAsk:500,sellAtBid:500})}
 w.warm(mins);
 const ts=(t0+40*60+5)*1e6;
 w.ingest({kind:'TRADE',presence:1,price:7363.25,size:50,aggressor:1,ts});
 w.tick(t0+42*60);
 const s=w.snapshot();assert.ok(s.profile&&s.profile.bins.length>0);
 assert.equal(s.profile.contract,'ESZ6');assert.ok(Number.isFinite(s.profile.poc));assert.equal(s.profile.trades,1);assert.ok(s.profile.approxShare>0.9);
 assert.ok('mapProfile' in s);
});

test('fractional trade times (microseconds) stay in one session: no reset per trade',()=>{
 const p=createSessionProfile();const t0=utc('2026-11-30T21:05:00Z');
 for(let i=0;i<40;i++)p.addTrade({tsSec:t0+i*0.37+0.123456,price:7350+(i%16)*0.25,size:1,side:'B'});
 const s=p.snapshot();assert.equal(s.trades,40);assert.equal(s.bins.length,4);
 assert.equal(sessionStartFor(t0+0.999999),sessionStartFor(t0));
});
