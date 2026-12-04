// Engine 18 SESSION VOLUME PROFILE (price-by-volume) for the live worker. Pure: no sockets/timers/persistence.
// Session = the current CME Globex session, which opens 17:00 America/Chicago (16:00 MST) the prior day.
// Bins are FIXED price steps (default 1 pt = 4 ES ticks), keyed by the bin's lower edge.
// Live trades are added at their exact price. Warm-start minutes (HISTORY plant, OHLCV only) are spread evenly
// across the minute's high-low range and their share is reported as `approxShare` (approximate, not exact).
// Descriptive only: POC / value area / HVN / air pockets are locations of traded volume, not predictions.
export const PROFILE_DEFAULTS=Object.freeze({binPts:1,maxBins:400,valueAreaPct:70,hvnX:1.5,maxHvn:6,
 pocketX:0.25,pocketMinBins:3});

const CHI=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',year:'numeric',month:'2-digit',
 day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
function chicagoOffsetSec(tsSec){
 const p=Object.fromEntries(CHI.formatToParts(new Date(tsSec*1000)).map(x=>[x.type,x.value]));
 const asUtc=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour%24,+p.minute,+p.second)/1000;
 return asUtc-tsSec; // e.g. -21600 (CST) / -18000 (CDT)
}
// Unix seconds of the 17:00 Chicago session open at or before tsSec.
export function sessionStartFor(tsSec){
 tsSec=Math.floor(tsSec); // trade times carry microseconds; a fractional input made every trade look like a new session
 const off=chicagoOffsetSec(tsSec);const local=tsSec+off;
 let open=Math.floor(local/86400)*86400+17*3600;if(local<open)open-=86400;
 let utc=open-off;const off2=chicagoOffsetSec(utc);if(off2!==off)utc=open-off2; // DST edge
 return utc;
}
const r2=x=>Math.round(x*100)/100;
const median=a=>{const v=a.filter(x=>x>0).sort((x,y)=>x-y);if(!v.length)return 0;const k=v.length>>1;return v.length%2?v[k]:(v[k-1]+v[k])/2};

export function createSessionProfile(params={}){
 const P={...PROFILE_DEFAULTS,keepSessions:3,...params};
 // Dec 3: keep the last `keepSessions` sessions (each its own bins) so a 3-day profile can be built.
 // `snapshot()` = current session only (unchanged); `snapshot({sessions:3})` = merged last 3 sessions.
 const sessions=new Map(); // sessionStart -> {bins:Map, exactVol, approxVol, trades, approxMinutes}
 let start=null;
 const key=p=>Math.round(Math.floor(p/P.binPts+1e-9)*P.binPts*100)/100;
 const newSess=()=>({bins:new Map(),exactVol:0,approxVol:0,trades:0,approxMinutes:0});
 const bin=(S,k)=>{let b=S.bins.get(k);if(!b){b={volume:0,buy:0,sell:0,approx:0};S.bins.set(k,b)}return b};
 // Returns the session record for ss, or null if ss is older than the oldest kept session.
 function sessFor(ss){
  if(sessions.has(ss))return sessions.get(ss);
  if(start!==null&&ss<start){const oldest=Math.min(...sessions.keys());if(sessions.size>=P.keepSessions&&ss<oldest)return null}
  const S=newSess();sessions.set(ss,S);if(start===null||ss>start)start=ss;
  while(sessions.size>P.keepSessions)sessions.delete(Math.min(...sessions.keys()));
  return sessions.has(ss)?S:null;
 }
 return {
  // tsSec: trade time (Unix s). side: 'B' (buyer aggressor) | 'S' (seller) | null.
  addTrade({tsSec,price,size,side}){
   if(!Number.isFinite(tsSec)||!Number.isFinite(price)||!Number.isFinite(size)||size<=0)return false;
   const S=sessFor(sessionStartFor(tsSec));if(!S)return false;
   const b=bin(S,key(price));b.volume+=size;if(side==='B')b.buy+=size;else if(side==='S')b.sell+=size;
   S.exactVol+=size;S.trades++;return true;
  },
  // Warm-start minute {t,o,h,l,c,v,buyAtAsk,sellAtBid}: volume spread evenly over [l, h] bins (approximate).
  addMinuteApprox(m){
   if(!m||!Number.isFinite(m.t)||!Number.isFinite(m.v)||m.v<=0||!Number.isFinite(m.h)||!Number.isFinite(m.l))return false;
   const S=sessFor(sessionStartFor(m.t));if(!S)return false;
   const lo=key(m.l),hi=key(m.h);const n=Math.max(1,Math.round((hi-lo)/P.binPts)+1);
   const per=m.v/n,bf=Number.isFinite(m.buyAtAsk)?m.buyAtAsk/m.v:0,sf=Number.isFinite(m.sellAtBid)?m.sellAtBid/m.v:0;
   for(let i=0;i<n;i++){const b=bin(S,key(lo+i*P.binPts));b.volume+=per;b.buy+=per*bf;b.sell+=per*sf;b.approx+=per}
   S.approxVol+=m.v;S.approxMinutes++;return true;
  },
  sessionStart:()=>start,
  sessionStarts:()=>[...sessions.keys()].sort((a,b)=>a-b),
  // Engine 1 zone history (Dec 4): raw bins inside [lo, hi] for the current session (sessions=1) or the last N,
  // re-binned to stepPts. Exact trade bins plus approximate warm-start minutes (flagged by `approx`).
  rangeBins({lo,hi,sessions:nSess=1,stepPts=1}={}){
   if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo)return [];
   const keys=[...sessions.keys()].sort((a,b)=>b-a).slice(0,Math.max(1,nSess));const m=new Map();
   for(const k of keys)for(const [p,b] of sessions.get(k).bins){if(p<lo-1e-9||p>hi+1e-9)continue;
    const q=Math.round(Math.floor(p/stepPts+1e-9)*stepPts*100)/100;const x=m.get(q)||{price:q,volume:0,buy:0,sell:0,approx:0};
    x.volume+=b.volume;x.buy+=b.buy;x.sell+=b.sell;x.approx+=b.approx;m.set(q,x)}
   return [...m.values()].sort((a,b)=>a.price-b.price);
  },
  snapshot({contract=null,sessions:nSess=1}={}){
   const keys=[...sessions.keys()].sort((a,b)=>b-a).slice(0,Math.max(1,nSess));
   if(!keys.length)return null;
   const bins=new Map();let exactVol=0,approxVol=0,trades=0,approxMinutes=0;
   for(const k of keys){const S=sessions.get(k);exactVol+=S.exactVol;approxVol+=S.approxVol;trades+=S.trades;approxMinutes+=S.approxMinutes;
    for(const [p,b] of S.bins){const x=bins.get(p)||{volume:0,buy:0,sell:0,approx:0};x.volume+=b.volume;x.buy+=b.buy;x.sell+=b.sell;x.approx+=b.approx;bins.set(p,x)}}
   if(!bins.size)return null;
   const fromStart=Math.min(...keys);
   let step=P.binPts;let rows=[...bins.entries()].map(([price,b])=>({price,...b})).sort((a,b)=>a.price-b.price);
   // Bound the payload: merge adjacent bins (2x step) until within maxBins.
   while(rows.length>P.maxBins){step*=2;const m=new Map();
    for(const r of rows){const k=Math.round(Math.floor(r.price/step+1e-9)*step*100)/100;const x=m.get(k)||{price:k,volume:0,buy:0,sell:0,approx:0};
     x.volume+=r.volume;x.buy+=r.buy;x.sell+=r.sell;x.approx+=r.approx;m.set(k,x)}
    rows=[...m.values()].sort((a,b)=>a.price-b.price)}
   // fill gaps inside the range so air pockets are visible as zero bins
   const filled=[];for(let i=0;i<rows.length;i++){filled.push(rows[i]);const nx=rows[i+1];
    if(nx)for(let p=r2(rows[i].price+step);p<nx.price-1e-9;p=r2(p+step))filled.push({price:p,volume:0,buy:0,sell:0,approx:0})}
   rows=filled.length<=P.maxBins*1.5?filled:rows;
   const total=rows.reduce((a,r)=>a+r.volume,0);
   let pi=0;rows.forEach((r,i)=>{if(r.volume>rows[pi].volume)pi=i});
   // value area: expand from the POC toward the larger neighbor until valueAreaPct of volume
   let lo=pi,hi=pi,acc=rows[pi].volume;const target=total*P.valueAreaPct/100;
   while(acc<target&&(lo>0||hi<rows.length-1)){
    const dn=lo>0?rows[lo-1].volume:-1,up=hi<rows.length-1?rows[hi+1].volume:-1;
    if(up>=dn){hi++;acc+=rows[hi].volume}else{lo--;acc+=rows[lo].volume}}
   const med=median(rows.map(r=>r.volume));
   const hvn=rows.filter((r,i)=>med>0&&r.volume>=P.hvnX*med&&rows.slice(Math.max(0,i-2),i+3).every(x=>x.volume<=r.volume))
    .sort((a,b)=>b.volume-a.volume).slice(0,P.maxHvn).map(r=>r.price).sort((a,b)=>a-b);
   const airPockets=[];let run=null;
   rows.forEach((r,i)=>{const thin=i>0&&i<rows.length-1&&r.volume<P.pocketX*med;
    if(thin){run??={lo:r.price,hi:r2(r.price+step),n:0};run.hi=r2(r.price+step);run.n++}
    else{if(run&&run.n>=P.pocketMinBins)airPockets.push({lo:run.lo,hi:run.hi});run=null}});
   return {schema:'engine18.sessionProfile.v1',contract,sessionStart:start,
    window:nSess>1?`${keys.length}-session`:'session',label:nSess>1?`${nSess}-day`:'session',sessionsIncluded:keys.length,
    fromSessionStart:fromStart,
    sessionStartMst:new Date((start-7*3600)*1000).toISOString().slice(0,16).replace('T',' '),
    binPts:step,bins:rows.map(r=>({price:r.price,volume:Math.round(r.volume),buyAtAsk:Math.round(r.buy),sellAtBid:Math.round(r.sell)})),
    poc:rows[pi].price,vah:r2(rows[hi].price+step),val:rows[lo].price,valueAreaPct:P.valueAreaPct,
    hvn,airPockets,totalVolume:Math.round(total),trades,approxShare:total?r2(approxVol/(exactVol+approxVol)):0,approxMinutes,
    note:approxVol?'Warm-start minutes are spread evenly over each minute range (approximate); live trades are exact.':'Live trades at exact prices.'};
  },
 };
}
