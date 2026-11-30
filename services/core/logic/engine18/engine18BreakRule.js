// Engine 18 break rule + per-level vote (owner-locked Nov 30, 2026).
//  - BREAK = a COMPLETED 5-minute candle with a FULL BODY beyond the level (open and close beyond),
//    not reclaimed by a later completed 5-minute close back on the original side. Matches Engine 3.
//  - A completed 1-minute full-body close beyond = DEFENSE_FAILING: an early warning (it may block new
//    entries) but it does NOT call a break.
//  - Vote for Engine 6: DEFENDED (proven on its side, not broken) / UNDEFENDED (no proof on its side,
//    or tested with no proof) / BROKEN (5-min full-body break, or accepted beyond, not reclaimed).
// Point-in-time: only completed bars at or before `now` are used; bodies before the latest proof are
// ignored (a level re-proven after an old break is judged from the new proof). Confirmation only.
export const BREAK_RULE_TEXT='Break = completed 5-min full-body close beyond; 1-min full-body close = defense failing (early warning)';

// 1-min bars {t: CLOSE time (unix s), o,h,l,c} -> completed 5-min bars (clock-aligned) {t: close, o,h,l,c}.
export function fiveMinBars(bars){
 const out=[];let cur=null;
 for(const b of bars){
  const bucket=Math.floor((b.t-60)/300);
  if(cur&&cur.bucket!==bucket){if(cur.complete)out.push(strip(cur));cur=null}
  if(!cur)cur={bucket,o:b.o,h:b.h,l:b.l,c:b.c,t:(bucket+1)*300,complete:false};
  cur.h=Math.max(cur.h,b.h);cur.l=Math.min(cur.l,b.l);cur.c=b.c;
  if(b.t===cur.t)cur.complete=true;   // the bucket's last minute has closed
 }
 if(cur&&cur.complete)out.push(strip(cur));
 return out;
}
const strip=x=>({t:x.t,o:x.o,h:x.h,l:x.l,c:x.c});

export function levelVote({price,homeSide,hasProof,lastProofT=null,acceptedBeyond=false,bars1=[],now=null,noDefenseRead=false}){
 if(!Number.isFinite(price)||!['BUY','SELL'].includes(homeSide))throw Error('price and homeSide BUY|SELL required');
 const upTo=b=>now==null||b.t<=now;
 const b1=bars1.filter(upTo),b5=fiveMinBars(b1);
 const beyond=b=>homeSide==='BUY'?Math.max(b.o,b.c)<price:Math.min(b.o,b.c)>price;
 const back=b=>homeSide==='BUY'?b.c>=price:b.c<=price;
 const after=b=>lastProofT==null||b.t>lastProofT;
 const lastOf=(arr,f)=>{for(let i=arr.length-1;i>=0;i--)if(f(arr[i]))return arr[i];return null};
 const body5=lastOf(b5,b=>beyond(b)&&after(b));
 const reclaimed5=body5?b5.some(b=>b.t>body5.t&&back(b)):false;
 const broken5=!!body5&&!reclaimed5;
 const body1=lastOf(b1,b=>beyond(b)&&after(b));
 const back1=body1?b1.some(b=>b.t>body1.t&&back(b)):false;
 const broken=broken5||!!acceptedBeyond;
 const defenseFailing=!broken&&!!body1&&!back1;
 const vote=broken?'BROKEN':hasProof?'DEFENDED':'UNDEFENDED';
 const warnings=[];if(defenseFailing)warnings.push('DEFENSE_FAILING');if(noDefenseRead&&!broken)warnings.push('NO_DEFENSE_READ');
 const mst=t=>!Number.isFinite(t)?null:new Date((t-7*3600)*1000).toISOString().slice(11,16);
 return {vote,warnings,asOf:now,
  evidence:{homeSide,lastProofT,break5At:body5?.t??null,break5AtMst:mst(body5?.t-300),reclaimed5,
   defenseFailingAt:body1?.t??null,defenseFailingAtMst:mst(body1?.t-60),acceptedBeyond:!!acceptedBeyond},
  rule:BREAK_RULE_TEXT};
}
