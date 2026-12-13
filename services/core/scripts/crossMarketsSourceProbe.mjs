import {describeInverseVixConfirmation} from "../logic/engine25/crossMarketsVixConfirmationV1.js";
import {calculateSMI,swingStructure} from "../logic/engine25/crossMarketsV1.js";
// Explicit one-time read-only source diagnostic for Engine 25. No writes,
// no licensed OHLC dumps, no API keys, no orders, no subscriptions.
// Reads seven existing backend chart endpoints once; logs only compact status.
const origin="https://frye-market-backend-1.onrender.com";
const sourceObservations={};
const checks=[
  ["ES","/api/v1/futures/ohlc?symbol=ES&timeframe=4h&limit=100&debug=1"],
  ["BTC","/api/v1/futures/ohlc?symbol=BTC&timeframe=4h&limit=100&debug=1"],
  ["WTI","/api/v1/futures/ohlc?symbol=CL&timeframe=4h&limit=100&debug=1"],
  ["BRENT","/api/v1/futures/ohlc?symbol=BZ&timeframe=4h&limit=100&debug=1"],
  ["QQQ","/api/v1/ohlc?symbol=QQQ&timeframe=4h&limit=100"],
  ["NVDA","/api/v1/ohlc?symbol=NVDA&timeframe=4h&limit=100"],
  ["TLT","/api/v1/ohlc?symbol=TLT&timeframe=4h&limit=100"],
  ["VIX","/api/v1/ohlc?symbol=I%3AVIX&timeframe=4h&limit=100"]
];
const provisional=(rows)=>{
 // Keep the latest potentially forming bar OUT. The presence of a successor
 // suggests, but does not exchange-certify, the preceding bar is completed.
 const input=rows.slice(0,-1).map(b=>({time:b.time*1000,
   high:b.high,low:b.low,close:b.close}));
 if(input.length<55||input.some(b=>![b.time,b.high,b.low,b.close].every(Number.isFinite)))
   return {status:"INSUFFICIENT_VALID_HISTORY"};
 try{
  const smi=calculateSMI(input,{kLength:50,dLength:5,emaLength:5});
  const a=smi.at(-1),p=smi.at(-2);
  const structure=swingStructure(input);
  return {status:"PROVISIONAL_UNCERTIFIED_BAR_ALIGNMENT",
    asOfBarOpenTime:input.at(-1).time/1000,
    smiMain:Number(a.main.toFixed(3)),smiSignal:Number(a.signal.toFixed(3)),
    smiDirection:a.main>p.main?"RISING":a.main<p.main?"FALLING":"FLAT",
    priceStructure:structure.state,
    caveat:"TradingView/exchange session alignment and bar finality NOT verified"};
 }catch{return {status:"CALCULATION_UNAVAILABLE"};}
};
const compact=(name,result)=>{
 const futures=!Array.isArray(result);
 const rows=futures?result?.bars:result;
 if(!Array.isArray(rows))return {symbol:name,status:"INCOMPATIBLE_RESPONSE"};
 const last=rows.at(-1),first=rows[0];
 return {symbol:name,status:rows.length?"RECEIVED":"EMPTY",
   count:rows.length,
   resolvedContract:futures?result?.resolvedSymbol??null:null,
   sourceTimeframe:futures?result?.timeframe??null:"4h_requested",
   firstOpenTime:first?.time??null,lastOpenTime:last?.time??null,
   lastClose:Number.isFinite(last?.close)?last.close:null,
   provisionalSMI:rows.length>=55?provisional(rows):null,
   note:"RAW_CHART_OBSERVATION_NOT_CERTIFIED_COMPLETED_4H_BAR"};
};
for(const [symbol,path] of checks){
 try{
  const response=await fetch(origin+path,{method:"GET",signal:AbortSignal.timeout(14000),
    redirect:"error",headers:{Accept:"application/json"}});
  if(!response.ok){console.log(JSON.stringify({symbol,status:"HTTP_ERROR",code:response.status}));continue;}
  const size=Number(response.headers.get("content-length")||0);
  if(size>1500000){console.log(JSON.stringify({symbol,status:"EXCESSIVE_RESPONSE"}));continue;}
  const text=await response.text();
  if(text.length>1500000){console.log(JSON.stringify({symbol,status:"EXCESSIVE_RESPONSE"}));continue;}
  const record=compact(symbol,JSON.parse(text));
  sourceObservations[symbol]=record;
  console.log(JSON.stringify(record));
 }catch(e){
  // No exception URL/body: never leak credentials/response content.
  const reason=e?.name==="TimeoutError"?"TIMEOUT":
    e?.name==="SyntaxError"?"NON_JSON_RESPONSE":"NETWORK_OR_SOURCE_UNAVAILABLE";
  console.log(JSON.stringify({symbol,status:reason}));
 }
}

const adapt=(id)=>{
 const p=sourceObservations[id]?.provisionalSMI;
 return p?.status==="PROVISIONAL_UNCERTIFIED_BAR_ALIGNMENT"?
  {status:"PROVISIONAL",asOf:p.asOfBarOpenTime*1000,
   smi:{direction:p.smiDirection}}:null;
};
const inverse=describeInverseVixConfirmation({
 es:adapt("ES"),vix:adapt("VIX"),requireCurrent:false
});
console.log(JSON.stringify({report:"ES_VIX_INVERSE_CONFIRMATION",
  ...inverse,verification:"PROVISIONAL_REAL_SOURCE_NOT_SESSION_CERTIFIED"}));

// Owner-requested one-time read-only current market snapshot; no production scheduler.
