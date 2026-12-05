// Free structural levels (synthetic bars only).
import test from 'node:test';
import assert from 'node:assert/strict';
import {structuralLevels,sessionDate} from '../logic/engine18/engine18Structural.js';
import {createConfluenceTracker,pointsFor,summarize} from '../logic/engine18/engine18Confluence.js';

const AZ=(d,hm)=>{const [h,m]=hm.split(':').map(Number);return Date.parse(`2026-${d}T00:00:00Z`)/1000+(h+7)*3600+m*60};
function minutes(fromS,toS,f){const out=[];for(let t=fromS;t<toS;t+=60){const c=f(t);out.push({time:t,open:c,high:c+0.5,low:c-0.5,close:c,volume:100})}return out}

test('prior-day settle/high/low, overnight high/low (developing), VWAP, rounds; point-in-time', ()=>{
 const prev=minutes(AZ('12-02','15:00'),AZ('12-03','14:00'),t=>t===AZ('12-03','13:59')?7410:7400+((t/60)%20));
 const cur=minutes(AZ('12-03','16:00'),AZ('12-04','08:00'),t=>t<AZ('12-04','07:30')?7380+((t/60)%10):7395);
 const st=structuralLevels({bars1m:[...prev,...cur],nowMs:AZ('12-04','08:00')*1000,price:7395});
 const k=x=>st.levels.find(l=>l.kind===x);
 assert.equal(st.session,'2026-12-04');assert.equal(k('PRIOR_SETTLE').price,7410);assert.equal(k('PRIOR_HIGH').price,7419.5);
 assert.equal(k('ON_HIGH').developing,false);assert.equal(k('ON_HIGH').price,7389.5);assert.ok(k('VWAP'));
 assert.ok(st.levels.some(l=>l.kind==='ROUND_100'&&l.price===7400));assert.ok(st.levels.some(l=>l.kind==='ROUND_50'&&l.price===7350));
 const early=structuralLevels({bars1m:[...prev,...cur],nowMs:AZ('12-04','05:00')*1000,price:7385});
 assert.equal(early.levels.find(l=>l.kind==='ON_HIGH').developing,true);
 assert.equal(sessionDate(AZ('12-03','15:00')),'2026-12-04');
});

test('week / month open from 1h bars', ()=>{
 const h=[];for(let t=AZ('11-29','16:00');t<AZ('12-04','10:00');t+=3600)h.push({time:t,open:7000+(t-AZ('11-29','16:00'))/3600,high:9999,low:1,close:7000,volume:1});
 const st=structuralLevels({bars1h:h,nowMs:AZ('12-04','10:00')*1000,price:7050});
 const wk=st.levels.find(l=>l.kind==='WEEK_OPEN');const mo=st.levels.find(l=>l.kind==='MONTH_OPEN');
 assert.equal(wk.price,7000);assert.ok(mo.price>7000);
});

test('scorecard: structural kinds count as ONE source type and get their own buckets', ()=>{
 const st={levels:[{kind:'ROUND_100',price:7400},{kind:'PRIOR_HIGH',price:7400},{kind:'VWAP',price:7402}]};
 const pts=pointsFor({lines:[],watched:[],profile:{},price:7420},{structural:st});
 const sp=pts.filter(p=>p.type==='STRUCTURAL');assert.equal(sp.length,2);assert.deepEqual(sp[0].kinds,['ROUND_100','PRIOR_HIGH']);
 const rec=(t,price)=>({t,price,lines:[{id:'L',side:'SELL',price:7401,strength:3}],watched:[],profile:{poc:7399}});
 const tr=createConfluenceTracker();tr.onRecord(rec(1,7420),{structural:st});
 for(const [i,p] of [7401,7390,7388,7410,7415].entries())tr.onRecord(rec(2+i*60,p),{structural:st});
 const s=summarize(tr.finals());assert.ok(s.some(b=>b.bucket==='with round 00'));
 const c=tr.finals()[0];assert.ok(c.structuralKinds.includes('ROUND_100'));assert.equal(c.types.filter(x=>x==='STRUCTURAL').length,1);
});
