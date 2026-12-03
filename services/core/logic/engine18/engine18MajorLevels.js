// Engine 18: rank liquidity levels and pick the MAJOR level above and below price (owner, Dec 3 2026:
// "I don't know where the major liquidity areas are on this map").
// Uses only snapshot fields (no invented data). Descriptive ranking, not a probability. Confirmation only.
//
// score = 2 x independent source types (excludes owner-zone edges)
//       + 0.5 x times held (counted sweeps that held, or defended touches, whichever is larger; capped at 10)
//       + volume factor: session-profile volume within +/-2 pts of the level / median bin volume (capped at 3)
// Excluded: BROKEN votes, BROKEN / BROKEN_FLIP states, levels with no price.

const r2=x=>Math.round(x*4)/4;

export function heldCount(line){
 const defended=(line.defenseHistory||[]).filter(h=>/DEFENDED/.test(h.type||'')).reduce((a,h)=>a+(h.touches||1),0);
 return Math.max(line.sweepsCounted||0,defended);
}

export function profileVolumeFactor(profile,price,bandPts=2){
 const bins=profile?.bins;if(!Array.isArray(bins)||!bins.length)return null;
 const vols=bins.map(b=>b.volume).filter(v=>v>0).sort((a,b)=>a-b);if(!vols.length)return null;
 const med=vols[Math.floor(vols.length/2)];if(!(med>0))return null;
 const near=bins.filter(b=>Math.abs(b.price-price)<=bandPts);if(!near.length)return null;
 const avg=near.reduce((a,b)=>a+b.volume,0)/near.length;
 return Math.round(avg/med*100)/100;
}

export function isExcluded(line){
 return line.vote==='BROKEN'||/BROKEN/.test(line.state||'');
}

export function scoreLine(line,profile){
 const ind=line.strengthExOwnerZone??(line.independentSourceTypes||[]).length??0;
 const held=Math.min(heldCount(line),10);
 const vf=profileVolumeFactor(profile,line.price);
 const vol=vf==null?0:Math.min(vf,3);
 return {score:Math.round((2*ind+0.5*held+vol)*100)/100,parts:{independentSources:ind,held,volumeFactor:vf}};
}

// lines: snapshot.lines (map cards). Returns {ranked:[{id,price,side,score,parts,major,shortLabel}], majors:{above,below}}
export function rankLevels({lines=[],price,profile=null,pocNearPts=5,bandPts=2}){
 const poc=profile?.poc??null;
 const ranked=lines.filter(l=>Number.isFinite(l.price)).map(l=>{
  const excluded=isExcluded(l);const {score,parts}=scoreLine(l,profile);
  return {id:l.id,price:l.price,side:l.price>price?'ABOVE':'BELOW',homeSide:l.homeSide??l.side,excluded,score:excluded?0:score,parts};
 }).sort((a,b)=>b.score-a.score);
 const pick=side=>ranked.find(x=>!x.excluded&&x.side===side&&x.score>0)||null;
 const make=(x,side)=>{
  if(!x)return null;
  const wall=side==='ABOVE'?'SELL WALL':'BUY FLOOR';
  const nearPoc=poc!=null&&Math.abs(poc-x.price)<=pocNearPts;
  const lo=nearPoc?Math.min(x.price-bandPts,poc):x.price-bandPts,hi=nearPoc?Math.max(x.price+bandPts,poc):x.price+bandPts;
  const held=x.parts.held;
  const strength=x.score>=6?'strong':x.score>=4?'moderate':'weak';
  return {id:x.id,price:x.price,side,role:wall,band:{lo:r2(lo),hi:r2(hi)},score:x.score,strength,parts:x.parts,
   withPoc:nearPoc?poc:null,
   shortLabel:`${x.price.toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2})} · ${wall}${held?` · held ${held}×`:''}${nearPoc?' · POC':''}`};
 };
 const above=make(pick('ABOVE'),'ABOVE'),below=make(pick('BELOW'),'BELOW');
 const majorIds=new Set([above?.id,below?.id].filter(Boolean));
 const fmt=m=>m?`${m.price.toLocaleString('en-US',{maximumFractionDigits:2})} (${m.strength})`:'none';
 return {ranked:ranked.map(x=>({...x,major:majorIds.has(x.id)})),
  majors:{above,below,summary:`MAJOR above: ${fmt(above)} · MAJOR below: ${fmt(below)}${above&&below?' · price between':''}`,
   method:'score = 2×independent sources + 0.5×times held (cap 10) + session-volume factor ±2 pts (cap 3); BROKEN excluded; descriptive, not a probability'}};
}
