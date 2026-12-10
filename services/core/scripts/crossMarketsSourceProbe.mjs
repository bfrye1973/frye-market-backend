// Explicit one-time read-only source diagnostic for Engine 25. No writes,
// no licensed OHLC dumps, no API keys, no orders, no subscriptions.
// Reads seven existing backend chart endpoints once; logs only compact status.
const origin="https://frye-market-backend-1.onrender.com";
const checks=[
  ["ES","/api/v1/futures/ohlc?symbol=ES&timeframe=4h&limit=100&debug=1"],
  ["BTC","/api/v1/futures/ohlc?symbol=BTC&timeframe=4h&limit=100&debug=1"],
  ["WTI","/api/v1/futures/ohlc?symbol=CL&timeframe=4h&limit=100&debug=1"],
  ["BRENT","/api/v1/futures/ohlc?symbol=BZ&timeframe=4h&limit=100&debug=1"],
  ["QQQ","/api/v1/ohlc?symbol=QQQ&timeframe=4h&limit=100"],
  ["NVDA","/api/v1/ohlc?symbol=NVDA&timeframe=4h&limit=100"],
  ["TLT","/api/v1/ohlc?symbol=TLT&timeframe=4h&limit=100"]
];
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
  console.log(JSON.stringify(compact(symbol,JSON.parse(text))));
 }catch(e){
  // No exception URL/body: never leak credentials/response content.
  const reason=e?.name==="TimeoutError"?"TIMEOUT":
    e?.name==="SyntaxError"?"NON_JSON_RESPONSE":"NETWORK_OR_SOURCE_UNAVAILABLE";
  console.log(JSON.stringify({symbol,status:reason}));
 }
}
