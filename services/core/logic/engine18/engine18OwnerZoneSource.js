// Engine 18: owner zone source (owner decision Dec 1 2026: use the owner's CURRENT zones file on main).
// Read-only. Fetches services/core/data/es-smz-manual-zones.txt from the main branch every few minutes;
// the bundled copy is only a fallback. Identical zone lines are de-duplicated. The file is never written.
import crypto from 'node:crypto';

export const OWNER_ZONES_MAIN_URL='https://raw.githubusercontent.com/bfrye1973/frye-market-backend/main/services/core/data/es-smz-manual-zones.txt';
const MAX_BYTES=64*1024;

// Drop repeated zone lines (comments/whitespace ignored for the comparison). Blank lines kept.
export function dedupeZoneText(text){
 const seen=new Set();const out=[];
 for(const line of String(text||'').split(/\r?\n/)){
  const k=line.replace(/#.*$/,'').replace(/\s+/g,' ').trim();
  if(k){if(seen.has(k))continue;seen.add(k)}
  out.push(line);
 }
 return out.join('\n');
}
export const zoneTextHash=text=>crypto.createHash('sha256').update(String(text)).digest('hex').slice(0,12);

// parse(text) -> zones[]; onChange({text,zones,source,fetchedAt,hash}) fires when the content changes.
export function createOwnerZoneSource({url=OWNER_ZONES_MAIN_URL,fetchImpl=globalThis.fetch,fallbackText='',parse,
 refreshMs=300000,timeoutMs=10000,now=Date.now,onChange=()=>{},onLog=()=>{},setIntervalImpl=setInterval}={}){
 if(typeof parse!=='function')throw Error('parse required');
 const fb=dedupeZoneText(fallbackText);
 let cur={text:fb,zones:parse(fb),source:'BUNDLED_FALLBACK',fetchedAt:null,hash:zoneTextHash(fb)};
 let lastAttemptAt=null,lastError=null,timer=null,okFetches=0,failedFetches=0;
 async function refresh(){
  lastAttemptAt=now();
  const ac=new AbortController();const to=setTimeout(()=>ac.abort(),timeoutMs);
  try{
   const r=await fetchImpl(url,{signal:ac.signal,headers:{'cache-control':'no-cache'}});
   if(!r.ok)throw Error('HTTP '+r.status);
   const raw=await r.text();
   if(raw.length>MAX_BYTES)throw Error('too large');
   const text=dedupeZoneText(raw);const zones=parse(text);
   if(!zones.length)throw Error('no zones parsed'); // never replace good zones with an empty/garbled file
   okFetches++;lastError=null;
   const hash=zoneTextHash(text);
   const changed=hash!==cur.hash||cur.source!=='MAIN_BRANCH';
   cur={text,zones,source:'MAIN_BRANCH',fetchedAt:now(),hash};
   if(changed){onLog('ENGINE18_OWNER_ZONES_UPDATED '+JSON.stringify({source:cur.source,hash,zones:zones.length,
    list:zones.map(z=>z.kind+' '+z.lo+'-'+z.hi)}));onChange(cur)}
   return {ok:true,changed};
  }catch(e){failedFetches++;lastError=String(e?.name==='AbortError'?'timeout':e?.message||e).slice(0,80);
   onLog('ENGINE18_OWNER_ZONES_FETCH_FAILED '+lastError+' (keeping '+cur.source+')');return {ok:false,error:lastError}}
  finally{clearTimeout(to)}
 }
 return {
  refresh,
  start(){if(timer)return;const p=refresh();timer=setIntervalImpl(()=>{refresh()},refreshMs);timer?.unref?.();return p},
  stop(){if(timer){clearInterval(timer);timer=null}},
  current:()=>cur,
  health:()=>({source:cur.source,fetchedAt:cur.fetchedAt,hash:cur.hash,zones:cur.zones.length,lastAttemptAt,lastError,okFetches,failedFetches,url}),
 };
}
