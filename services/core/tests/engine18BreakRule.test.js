import test from 'node:test';
import assert from 'node:assert/strict';
import {fiveMinBars,levelVote,BREAK_RULE_TEXT} from '../logic/engine18/engine18BreakRule.js';

// Synthetic 1-min bars (t = CLOSE time). T0 is a clock-aligned 5-min boundary.
const T0=1796070000; // multiple of 300
const bar=(i,o,c,h=Math.max(o,c)+0.5,l=Math.min(o,c)-0.5)=>({t:T0+60*(i+1),o,h,l,c});

test('fiveMinBars: only completed, clock-aligned buckets',()=>{
 const b=[bar(0,1,2),bar(1,2,3),bar(2,3,4),bar(3,4,5),bar(4,5,6),bar(5,6,7)];
 const f=fiveMinBars(b);
 assert.equal(f.length,1);assert.deepEqual([f[0].o,f[0].c,f[0].t],[1,6,T0+300]);
});

test('B-shaped case: 1-min full-body closes above = DEFENSE_FAILING, no completed 5-min full body above = not BROKEN',()=>{
 const B=7374.5;
 // bucket 1 (5 bars): rally from below into B; last two bars have full bodies above B
 const b=[bar(0,7364.5,7365.5),bar(1,7365.5,7372.25),bar(2,7372.25,7375.75),bar(3,7375.75,7377.5),bar(4,7377.5,7376.5),
  // bucket 2: one more full body above, then closes back below
  bar(5,7376.25,7375),bar(6,7374.75,7374.25),bar(7,7374.25,7371),bar(8,7370.75,7372.25),bar(9,7372.25,7372)];
 const proofT=T0-600;
 const atBar=i=>levelVote({price:B,homeSide:'SELL',hasProof:true,lastProofT:proofT,bars1:b,now:T0+60*(i+1)});
 const v5=atBar(5);   // after the 3rd full-body 1-min close above
 assert.equal(v5.vote,'DEFENDED');assert.deepEqual(v5.warnings,['DEFENSE_FAILING']);
 assert.equal(v5.evidence.break5At,null);   // bucket 1 opened below B: not a full body above
 const v6=atBar(6);   // 1-min close back below B
 assert.deepEqual(v6.warnings,[]);assert.equal(v6.vote,'DEFENDED');
 const v9=atBar(9);   // bucket 2 completed: opened above, closed below -> no full body above
 assert.equal(v9.vote,'DEFENDED');assert.equal(v9.evidence.break5At,null);
 assert.equal(v9.rule,BREAK_RULE_TEXT);
});

test('completed 5-min full-body close beyond = BROKEN; a later completed 5-min close back = reclaimed',()=>{
 const S=7318; // support
 const b=[bar(0,7317,7316),bar(1,7316,7315),bar(2,7315,7314),bar(3,7314,7315),bar(4,7315,7316), // 5-min o 7317 c 7316: full body below
  bar(5,7316,7319),bar(6,7319,7320),bar(7,7320,7321),bar(8,7321,7320),bar(9,7320,7322)];          // 5-min closes back above
 const v4=levelVote({price:S,homeSide:'BUY',hasProof:true,lastProofT:T0-60,bars1:b,now:T0+300});
 assert.equal(v4.vote,'BROKEN');assert.equal(v4.evidence.break5At,T0+300);assert.deepEqual(v4.warnings,[]);
 const v9=levelVote({price:S,homeSide:'BUY',hasProof:true,lastProofT:T0-60,bars1:b,now:T0+600});
 assert.equal(v9.vote,'DEFENDED');assert.equal(v9.evidence.reclaimed5,true);
 // no lookahead: bars after `now` are ignored
 const v2=levelVote({price:S,homeSide:'BUY',hasProof:true,lastProofT:T0-60,bars1:b,now:T0+180});
 assert.equal(v2.vote,'DEFENDED');assert.deepEqual(v2.warnings,['DEFENSE_FAILING']);
});

test('bodies before the latest proof are ignored; no proof = UNDEFENDED; accepted beyond = BROKEN',()=>{
 const b=[bar(0,7317,7316),bar(1,7316,7315),bar(2,7315,7314),bar(3,7314,7315),bar(4,7315,7316)];
 const after=levelVote({price:7318,homeSide:'BUY',hasProof:true,lastProofT:T0+400,bars1:b,now:T0+300});
 assert.equal(after.vote,'DEFENDED');
 assert.equal(levelVote({price:7400,homeSide:'BUY',hasProof:false,bars1:[],now:T0}).vote,'UNDEFENDED');
 assert.equal(levelVote({price:7400,homeSide:'SELL',hasProof:true,acceptedBeyond:true,bars1:[],now:T0}).vote,'BROKEN');
 const nd=levelVote({price:7400,homeSide:'BUY',hasProof:false,bars1:[],now:T0,noDefenseRead:true});
 assert.deepEqual(nd.warnings,['NO_DEFENSE_READ']);
});
