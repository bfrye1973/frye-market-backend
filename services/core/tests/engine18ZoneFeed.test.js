// Engine 18 zone feed + two-stage siren. SYNTHETIC fixtures only (shapes from the owner's case studies; no licensed data).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createZoneFeed,e4BarSide,ZONE_FEED_SCHEMA} from '../logic/engine18/engine18ZoneFeed.js';
import {createLiveWorker} from '../logic/engine18/engine18LiveWorker.js';

const MST=(day,hhmm)=>{const [h,m]=hhmm.split(':').map(Number);return Date.parse(`2026-${day}T00:00:00Z`)/1000+(h+7)*3600+m*60};
const zone=(lo,hi)=>({id:`NEG_${lo}_${hi}`,kind:'NEG',lo,hi,mid:(lo+hi)/2});
// minute builder: path of [time, close] knots; linear between; o = previous close
function build(day,knots,{vol=()=>400,sellShare=()=>0.5,low=null,high=null}={}){
 const out=[];let prev=knots[0][1];
 for(let i=0;i<knots.length-1;i++){const [ta,pa]=knots[i],[tb,pb]=knots[i+1];const a=MST(day,ta),b=MST(day,tb);const n=(b-a)/60;
  for(let k=0;k<n;k++){const t=a+k*60;const c=Math.round((pa+(pb-pa)*(k+1)/n)*4)/4;const o=prev;
   let l=Math.min(o,c)-0.5,h=Math.max(o,c)+0.5;if(low){const x=low(t);if(x!=null)l=x}if(high){const x=high(t);if(x!=null)h=x}
   const v=vol(t),ss=sellShare(t);out.push({t,o,h:Math.max(h,o,c),l:Math.min(l,o,c),c,v,sellAtBid:Math.round(v*ss),buyAtAsk:Math.round(v*(1-ss))});prev=c}}
 return out}
const evs=(f,type)=>f.snapshot().events.filter(e=>e.type===type);
const hm=ms=>new Date(ms-7*3600e3).toISOString().slice(11,16);

// Case 002 (Dec 3, owner): NEG 7325.25-7378.75 (mid 7352). Swept under 7325.25 (low ~7316), absorbed ~45 min,
// completed 5m reclaim bar 07:25-07:30 on heavy volume, then the 7352 midline defended (10m 07:50-08:00) and the
// 2nd candle (10m 08:00-08:10) closed on the buyers' side.
function case002(){
 const Z=zone(7325.25,7378.75);const d='12-03';
 const knots=[['05:00',7392],['06:20',7388],['06:40',7316.5],['06:41',7319],['07:25',7320],['07:30',7331],['07:50',7353],['08:00',7354],['08:10',7357.5],['08:30',7360]];
 const t=hh=>MST(d,hh);
 const mins=build(d,knots,{
  vol:x=>x>=t('07:25')&&x<t('07:30')?1600:x>=t('06:20')&&x<t('06:41')?700:x>=t('06:41')&&x<t('07:25')?420:400,
  sellShare:x=>x>=t('06:20')&&x<t('07:25')?0.56:x>=t('07:25')&&x<t('07:30')?0.3:0.48,
  low:x=>x===t('06:39')?7316:x>=t('06:41')&&x<t('07:25')?7317.5:x>=t('07:50')&&x<t('08:00')?(x===t('07:53')?7351.5:7352.5):null,
  high:x=>x>=t('06:41')&&x<t('07:25')?7323:null});
 return {Z,mins,t}}

test('Case 002: FORMING fires at the 07:30 reclaim-bar close (not before), GO at the 08:10 close', ()=>{
 const {Z,mins,t}=case002();const f=createZoneFeed({zones:[Z]});f.newSession('s1');
 let formingSeenBefore=false,accumAt=null;
 for(const m of mins){f.onMinute(m);
  if(m.t+60<t('07:30')&&evs(f,'SIREN_FORMING_LONG').length)formingSeenBefore=true;
  if(m.t+60===t('07:20'))accumAt=f.snapshot({price:m.c}).zones[0].levels.BOTTOM.e3.state}
 assert.equal(formingSeenBefore,false);
 assert.equal(accumAt,'ACCUMULATION','absorbed below the bottom edge = ACCUMULATION, not BROKEN');
 const F=evs(f,'SIREN_FORMING_LONG');assert.equal(F.length,1);assert.equal(hm(F[0].barCloseMs),'07:30');
 assert.equal(F[0].level,'BOTTOM');assert.equal(F[0].siren.sweepExtreme,7316);assert.ok(F[0].siren.reclaimBar.volX>=1.5);
 assert.ok(F[0].siren.absorption.minutes>=40);
 const G=evs(f,'SIREN_GO_LONG');assert.equal(G.length,1);assert.equal(hm(G[0].barCloseMs),'08:10');
 assert.equal(hm(G[0].siren.defenseBar.closeMs),'08:00');
 assert.ok(G[0].seq>F[0].seq);assert.match(G[0].eventId,/NEG_7325.25_7378.75\|MIDLINE\|SIREN_GO_LONG\|/);
 const s=f.snapshot({price:7360});const zc=s.zones[0];
 assert.equal(s.schema,ZONE_FEED_SCHEMA);assert.equal(s.guarantees.confirmationOnly,true);
 assert.equal(zc.levels.BOTTOM.e3.state,'ACCUMULATION_RECLAIMED');
 assert.equal(zc.siren.kind,'SIREN_GO_LONG');assert.equal(zc.levels.MIDLINE.restingSize,null);
 for(const e of s.events)assert.ok(e.barCloseMs<=s.asOfMs,'no event after the snapshot time');
});

test('Case 002 replay is point-in-time: cutting the data at 07:29 gives no FORMING', ()=>{
 const {Z,mins,t}=case002();const f=createZoneFeed({zones:[Z]});
 for(const m of mins.filter(x=>x.t+60<=t('07:29')))f.onMinute(m);
 assert.equal(evs(f,'SIREN_FORMING_LONG').length,0);
});

test('a new low beyond the sweep extreme cancels FORMING', ()=>{
 const {Z,mins,t}=case002();const f=createZoneFeed({zones:[Z]});
 const cut=mins.filter(x=>x.t<t('07:35'));for(const m of cut)f.onMinute(m);
 assert.equal(evs(f,'SIREN_FORMING_LONG').length,1);
 f.onMinute({t:t('07:35'),o:7330,h:7331,l:7314,c:7318,v:900,sellAtBid:600,buyAtAsk:300});
 assert.equal(evs(f,'SIREN_CANCELLED_LONG').length,1);assert.equal(f.snapshot().zones[0].siren,null);
});

test('edge BROKEN only on accepted 5m full-body closes that are not absorbed', ()=>{
 const Z=zone(7325.25,7378.75);const d='12-03';
 // fast break: keeps making new lows below the edge (never absorbed) -> BROKEN
 const mins=build(d,[['05:00',7392],['06:20',7388],['06:40',7320],['07:30',7280]],{vol:()=>500,sellShare:()=>0.6});
 const f=createZoneFeed({zones:[Z]});for(const m of mins)f.onMinute(m);
 const b=f.snapshot().zones[0].levels.BOTTOM;assert.equal(b.e3.state,'BROKEN');assert.equal(b.e4.status,'BROKEN');
 assert.equal(evs(f,'SIREN_FORMING_LONG').length,0);
});

test('Case 001 shape (Nov 25 ES 7000): quick sweep reclaimed in ~3 min -> FORMING at the first completed 5m reclaim', ()=>{
 const Z=zone(7000,7040);const d='11-25';const t=hh=>MST(d,hh);
 const mins=build(d,[['05:45',7062],['07:28',7064],['07:30',7048.75],['07:42',7001.5],['07:43',6999],['07:45',6998.5],['07:46',7001],['07:50',7001.5],['07:51',7000],['08:06',7079]],{
  vol:x=>x<t('07:30')?300:x<t('07:43')?900:x<t('07:50')?1500:800,
  sellShare:x=>x>=t('07:30')&&x<t('07:46')?0.6:0.42,
  low:x=>x===t('07:44')?6982.5:x===t('07:50')?6996.5:null});
 const f=createZoneFeed({zones:[Z]});let early=false;
 for(const m of mins){f.onMinute(m);if(m.t+60<t('07:50')&&evs(f,'SIREN_FORMING_LONG').length)early=true}
 assert.equal(early,false);
 const F=evs(f,'SIREN_FORMING_LONG');assert.equal(F.length,1);assert.equal(hm(F[0].barCloseMs),'07:50');
 assert.equal(F[0].siren.sweepExtreme,6982.5);assert.equal(F[0].siren.absorption.quickSweep,true);
});

test('midline e3: three held 10m tests = bias; Dec 2 shape held then failed (10m close beyond band + next close)', ()=>{
 const Z=zone(7420.25,7445.25);const d='12-02';const t=hh=>MST(d,hh); // mid 7432.75, band ±3.75
 const knots=[['06:00',7440],['06:10',7433.5],['06:20',7434],['06:30',7433.25],['06:40',7435],['06:50',7433],['07:00',7436],
  ['07:10',7427],['07:20',7425],['07:30',7424]];
 const mins=build(d,knots,{low:x=>x>=t('06:00')&&x<t('07:00')&&(x-t('06:00'))%600===300?7432.5:null});
 const f=createZoneFeed({zones:[Z]});f.newSession('s');for(const m of mins)f.onMinute(m);
 const ml=f.snapshot().zones[0].levels.MIDLINE;
 assert.ok(ml.e3.held.BUYERS>=3,'3+ held tests');assert.equal(ml.e3.state,'BROKEN');
 assert.equal(hm(ml.e3.brokenAtMs),'07:20');
});

test('e4 bar side: 2 of 3, none against; colour never used', ()=>{
 assert.equal(e4BarSide({o:10,h:12,l:5,c:11.5},10),'BUYERS');
 assert.equal(e4BarSide({o:11,h:12,l:5,c:6},10),'SELLERS');
 assert.equal(e4BarSide({o:8,h:12,l:5,c:8.5},9),'NONE');
});

test('live worker publishes zoneFeed and overrides an absorbed edge vote', ()=>{
 const {mins}=case002();
 const w=createLiveWorker({ownerZoneText:'NEG 7325.25-7378.75\n',tick:0.25});
 w.warm(mins.slice(0,150));const s=w.snapshot();
 assert.ok(s.zoneFeed,'zoneFeed present');assert.equal(s.zoneFeed.schema,ZONE_FEED_SCHEMA);
 assert.equal(s.zoneFeed.zones.length,1);
 const card=s.zones.neg[0];assert.ok(card.edges.low.flowState);
 if(card.edges.low.absorptionOverride)assert.match(card.edges.low.vote,/ACCUMULATION/);
});

// Case 003 (Dec 3, owner, SHADOW midline-rejection path). SYNTHETIC shape: NEG 7420.25-7445.25 (mid 7432.75).
// Prior session: sellers absorbed buying at the midline for ~2 h (flat bars, buyers ~54%). Today price came up from
// below, the 10:50-10:55 bar stalled half a point under the midline and closed ~7425 with buyers ~53% (absorption),
// the next bar closed ~7420.75, and price left the zone out the bottom ~11:15.
function case003(){
 const Z=zone(7420.25,7445.25);
 const prior=build('12-02',[['09:00',7400],['11:15',7431],['11:20',7432.25],['13:30',7432.25],['14:30',7426],['15:00',7410]],
  {vol:()=>300,sellShare:x=>x>=MST('12-02','11:20')&&x<MST('12-02','13:30')?0.46:0.6});
 const t=hh=>MST('12-03',hh);
 const today=build('12-03',[['07:00',7380],['09:00',7392],['09:45',7418],['10:05',7421],['10:45',7429],['10:51',7431],['10:55',7425],['11:00',7420.75],['11:10',7420],['11:20',7405],['11:50',7408]],
  {vol:x=>x>=t('10:50')&&x<t('10:55')?650:x>=t('11:15')&&x<t('11:25')?700:400,
   sellShare:x=>x>=t('10:50')&&x<t('10:55')?0.47:x>=t('10:55')&&x<t('11:25')?0.58:0.5,
   high:x=>x===t('10:51')?7432.25:null});
 return {Z,prior,today,t}}
function runCase003(cut=Infinity){
 const {Z,prior,today,t}=case003();const f=createZoneFeed({zones:[Z]});
 f.newSession('d2');for(const m of prior)f.onMinute(m);
 f.newSession('d3');for(const m of today.filter(x=>x.t+60<=cut))f.onMinute(m);
 return {f,t,Z}}

test('Case 003: midline rejection FORMING_SHORT at the 10:55 close, GO at the 11:00 close (shadow path)', ()=>{
 const {f}=runCase003();
 const F=evs(f,'SIREN_FORMING_SHORT');assert.equal(F.length,1);assert.equal(hm(F[0].barCloseMs),'10:55');
 assert.equal(F[0].path,'MIDLINE_REJECTION');assert.equal(F[0].shadow,true);assert.equal(F[0].level,'MIDLINE');
 assert.equal(F[0].siren.absorption.kind,'ABSORPTION');assert.ok(F[0].siren.absorption.attackerShare>=0.5);
 const G=evs(f,'SIREN_GO_SHORT');assert.equal(G.length,1);assert.equal(hm(G[0].barCloseMs),'11:00');assert.equal(G[0].siren.path,'MIDLINE_REJECTION');
 assert.equal(evs(f,'SIREN_FORMING_LONG').length,0);
});

test('Case 003 is point-in-time: cutting at 10:54 gives no FORMING', ()=>{
 const {f,t}=runCase003(MST('12-03','10:54'));assert.equal(evs(f,'SIREN_FORMING_SHORT').length,0);
});

test('Case 003: zone exit out the bottom is announced (BROKEN + ZONE_EXIT REJECTED); no false break on the way in', ()=>{
 const {f}=runCase003();
 const br=evs(f,'BROKEN').filter(e=>e.level==='BOTTOM'&&e.zoneId==='NEG_7420.25_7445.25'&&e.barCloseMs>=MST('12-03','09:00')*1000);
 assert.equal(br.length,1);assert.ok(hm(br[0].barCloseMs)>='11:05'&&hm(br[0].barCloseMs)<='11:25',hm(br[0].barCloseMs));
 const X=evs(f,'ZONE_EXIT').filter(e=>e.barCloseMs>=MST('12-03','09:00')*1000);assert.equal(X.length,1);
 assert.equal(X[0].exitType,'REJECTED');assert.equal(X[0].level,'BOTTOM');assert.ok(hm(X[0].barCloseMs)<='11:25');
});

test('Case 003: prior-session midline absorption = SELL wall before today\'s test; midlineFirst flags the untested midline', ()=>{
 const {f}=runCase003(MST('12-03','10:30'));const s=f.snapshot({price:7421});
 const w=s.absorptionLines.find(x=>x.zoneId==='NEG_7420.25_7445.25');assert.ok(w,'wall present');
 assert.equal(w.side,'SELL');assert.equal(w.price,7432.75);assert.ok(w.tests>=2);
 assert.equal(s.midlineFirst.above.midline,7432.75);assert.equal(s.midlineFirst.above.testedThisSession,false);
});

test('midline rejection cancels when the next bar closes back through the midline', ()=>{
 const {Z,prior,today,t}=case003();const f=createZoneFeed({zones:[Z]});
 f.newSession('d2');for(const m of prior)f.onMinute(m);f.newSession('d3');
 for(const m of today.filter(x=>x.t<t('10:55')))f.onMinute(m);
 assert.equal(evs(f,'SIREN_FORMING_SHORT').length,1);
 for(let i=0;i<5;i++){const c=7426+i*2;f.onMinute({t:t('10:55')+i*60,o:c-2,h:c+0.5,l:c-2,c,v:400,sellAtBid:150,buyAtAsk:250})}
 const C=evs(f,'SIREN_CANCELLED_SHORT');assert.equal(C.length,1);assert.match(C[0].reason,/MIDLINE_RECLAIMED|NEW_EXTREME_BEYOND_SWEEP/);
 assert.equal(evs(f,'SIREN_GO_SHORT').length,0);
});

test('Case 003 with sellers as the aggressors at the touch (52.5%): defender bar on vol >= 1.0x still forms', ()=>{
 const {Z,prior}=case003();const t=hh=>MST('12-03',hh);
 const today=build('12-03',[['07:00',7380],['09:00',7392],['09:45',7418],['10:05',7421],['10:45',7429],['10:51',7431],['10:55',7425],['11:00',7420.75],['11:10',7420],['11:20',7405]],
  {vol:x=>x>=t('10:50')&&x<t('10:55')?650:400,sellShare:x=>x>=t('10:50')&&x<t('10:55')?0.525:0.5,high:x=>x===t('10:51')?7432.25:null});
 const f=createZoneFeed({zones:[Z]});f.newSession('d2');for(const m of prior)f.onMinute(m);f.newSession('d3');for(const m of today)f.onMinute(m);
 const F=evs(f,'SIREN_FORMING_SHORT');assert.equal(F.length,1);assert.equal(hm(F[0].barCloseMs),'10:55');assert.equal(F[0].siren.absorption.kind,'DEFENDER_BAR');
 assert.equal(hm(evs(f,'SIREN_GO_SHORT')[0].barCloseMs),'11:00');
});
