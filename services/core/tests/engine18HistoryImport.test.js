import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {importOnce,startHistoryImport,listHistory,readHistoryDay} from '../logic/engine18/engine18HistoryImport.js';

const KEY='k'.repeat(32);
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'e18hist-'));
const bar=t=>({t,tClose:t+60,o:1,h:2,l:0.5,c:1.5,v:10,buyAtAsk:6,sellAtBid:3,trades:4});
// Synthetic worker (no licensed data).
const worker=(state,seen=[])=>async(u,o)=>{seen.push({u,key:o?.headers?.['x-engine18-owner-key']});
 const q=new URL(u).searchParams.get('date');
 const body=q?{minutes:state.days[q]||[]}:{symbol:'ESZ6',phase:state.phase,days:Object.keys(state.days).map(d=>({date:d,minutes:state.days[d].length}))};
 return {ok:true,status:200,json:async()=>body}};

test('import: needs owner key; while RUNNING copies only finished days; when DONE copies all once, sends key header',async()=>{
 const dir=tmp();const env={ENGINE18_OWNER_KEY:KEY};
 assert.deepEqual(await importOnce({env:{},dir,fetchImpl:worker({phase:'DONE',days:{}})}),{ok:false,reason:'NO_OWNER_KEY'});
 const st={phase:'RUNNING',days:{'2026-12-01':[bar(1796083200)],'2026-12-02':[bar(1796169600)]}};const seen=[];
 let r=await importOnce({env,dir,fetchImpl:worker(st,seen)});
 assert.equal(r.copied,1);assert.equal(r.done,false);assert.ok(seen.every(s=>s.key===KEY));
 st.phase='DONE';r=await importOnce({env,dir,fetchImpl:worker(st)});assert.equal(r.copied,1);assert.equal(r.skipped,1);assert.equal(r.done,true);
 r=await importOnce({env,dir,fetchImpl:worker(st)});assert.equal(r.copied,0);
 assert.deepEqual(await listHistory(dir),{ESZ6:['2026-12-01','2026-12-02']});
 assert.deepEqual(await readHistoryDay(dir,{symbol:'ESZ6',date:'2026-12-01'}),[bar(1796083200)]);
 assert.deepEqual(await readHistoryDay(dir,{symbol:'ESZ6',date:'2026-12-09'}),[]);
 await assert.rejects(readHistoryDay(dir,{symbol:'../x',date:'2026-12-01'}),/ES contract/);
 await assert.rejects(readHistoryDay(dir,{symbol:'ESZ6',date:'../../etc'}),/YYYY-MM-DD/);
});

test('import is OFF by default',()=>{const s=startHistoryImport({env:{}});assert.equal(s.status().enabled,false)});
