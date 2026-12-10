// Owner-only per-minute order-book log on the main backend (Dec 10). Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {bookRecord,bookLogTick,bookLogEnabled} from '../logic/engine18/engine18BookLog.js';
import {compactRecord} from '../logic/engine18/engine18LevelRecord.js';
import {zoneFeedFile} from '../logic/engine18/engine18ZoneRead.js';

const KEY='k'.repeat(32);
const owner={status:'LIVE',snapshot:{t:1796913660,price:7266,orderBook:{access:'OWNER',quality:'RECONCILED',label:'DIAGNOSTIC_NOT_VERIFIED',hugeRule:{bid:{median:33,hugeMinQty:99},ask:{median:31,hugeMinQty:94}}},
 lines:[{id:'S7268',side:'SELL',price:7268,state:'SWEPT_AND_HELD',restingSize:{available:true,qty:210,side:'ASK',orders:40,huge:true}},{id:'B7236',side:'BUY',price:7236,restingSize:{available:false}}],
 zoneFeed:{zones:[{zoneId:'Z',levels:{TOP:{price:7226,restingSize:{available:true,qty:20,side:'BID',huge:false}}}}]},
 watchedLevels:[{id:'A',price:7223.5,restingOrders:{available:true,qty:18,side:'BID',huge:false}}]}};

test('book record: per-level totals only, owner access required',()=>{
 const r=bookRecord(owner);assert.equal(r.t,1796913660);assert.deepEqual(r.levels.map(x=>[x.price,x.qty,x.huge]),[[7268,210,true],[7226,20,false],[7223.5,18,false]]);
 assert.equal(r.huge.askMin,94);
 assert.equal(bookRecord({snapshot:{...owner.snapshot,orderBook:{access:'PUBLIC'}}}),null);
});

test('tick: separate owner-key fetch, one line per new minute, off without flag or key',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'e18book-'));const seen=[];
 const fetchImpl=async(u,o)=>{seen.push(o.headers['x-engine18-owner-key']);return {ok:true,json:async()=>owner}};
 const env={ENGINE18_BOOK_LOG_ENABLED:'YES',ENGINE18_OWNER_KEY:KEY,ENGINE18_BOOK_LOG_DIR:dir};const status={};
 await bookLogTick({env,fetchImpl,url:'http://w/engine18/live',status});await bookLogTick({env,fetchImpl,url:'http://w/engine18/live',status});
 assert.deepEqual(seen,[KEY,KEY]);const f=fs.readdirSync(dir);assert.equal(f.length,1);assert.equal(fs.readFileSync(path.join(dir,f[0]),'utf8').trim().split('\n').length,1);
 assert.equal(bookLogEnabled({ENGINE18_BOOK_LOG_ENABLED:'YES'}),false);assert.equal(bookLogEnabled({ENGINE18_OWNER_KEY:KEY}),false);
 const s2={};assert.equal(await bookLogTick({env:{},fetchImpl,url:'x',status:s2}),null);
});

test('engine files never carry resting size; takeover passes through',()=>{
 const pub={status:'LIVE',health:{},snapshot:{...owner.snapshot,takeover:{active:[{id:'TO-S-1',side:'SELLERS_TAKING_OVER',stage:2,status:'ACTIVE',level:{price:7268},stage2:{level:{price:7236}}}]},
  zoneFeed:{schema:'engine18.zoneFeed.v1',asOfMs:1796913660000,price:7266,zones:[],events:[],takeover:{schema:'engine18.takeover.v1',active:[]}}}};
 const rec=compactRecord(pub);assert.ok(!JSON.stringify(rec).includes('restingSize'));assert.deepEqual(rec.takeover,[{id:'TO-S-1',side:'SELLERS_TAKING_OVER',stage:2,status:'ACTIVE',level:7268,s2:7236,s3:null}]);
 const zf=zoneFeedFile(pub);assert.equal(zf.takeover.schema,'engine18.takeover.v1');
});
