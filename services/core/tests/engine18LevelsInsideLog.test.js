// Per-minute levelsInside log on the main backend (issue #713). Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {writeZoneFeed,pruneZoneFeed,levelsInsideRecord,zoneFeedFile} from '../logic/engine18/engine18ZoneRead.js';

const zone=(li)=>({zoneId:'Z1',approachSide:'ABOVE',zone:{low:7186,high:7226,midline:7206},levels:{},...(li?{levelsInside:li}:{})});
const lvl={price:7223.5,zoneId:'Z1',source:'E22',kind:'E22',defender:'BUYERS',protects:'LONG',state:'SWEPT_AND_HELD',asOfMs:1796785080000};
const resp=(zones,asOfMs)=>({status:'LIVE',snapshot:{zoneFeed:{schema:'engine18.zoneFeed.v1',asOfMs,price:7223.75,zones,events:[]}}});

test('levelsInside passes through the zone-feed file unchanged and is logged once per minute; absent flag = no log',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'e18li-'));
 const f1=zoneFeedFile(resp([zone([lvl])],1796785080000),{recordedAtMs:1796785085000});
 assert.deepEqual(f1.zones[0].levelsInside,[lvl]);assert.equal(f1.zones[0].approachSide,'ABOVE');
 await writeZoneFeed(dir,f1);
 const f2=zoneFeedFile(resp([zone([lvl])],1796785140000),{recordedAtMs:1796785145000});await writeZoneFeed(dir,f2);
 const files=fs.readdirSync(path.join(dir,'levels-inside'));assert.equal(files.length,1);
 const rows=fs.readFileSync(path.join(dir,'levels-inside',files[0]),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.length,2);assert.equal(rows[0].schema,'engine18.levelsInsideLog.v1');assert.equal(rows[1].zones[0].levelsInside[0].defender,'BUYERS');
 const dir2=fs.mkdtempSync(path.join(os.tmpdir(),'e18li-'));
 await writeZoneFeed(dir2,zoneFeedFile(resp([zone(null)],1796785080000)));assert.equal(fs.existsSync(path.join(dir2,'levels-inside')),false);
 assert.equal(levelsInsideRecord({asOfMs:1,zones:[zone(null)]}),null);
});

test('prune removes old levels-inside days too',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'e18li-'));fs.mkdirSync(path.join(dir,'levels-inside'));
 fs.writeFileSync(path.join(dir,'levels-inside','2026-01-01.jsonl'),'{}\n');fs.writeFileSync(path.join(dir,'levels-inside','2026-12-08.jsonl'),'{}\n');
 const n=await pruneZoneFeed(dir,{keepDays:120,nowMs:Date.UTC(2026,11,8)});
 assert.equal(n,1);assert.deepEqual(fs.readdirSync(path.join(dir,'levels-inside')),['2026-12-08.jsonl']);
});
