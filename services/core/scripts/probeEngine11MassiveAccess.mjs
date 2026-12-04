// Engine 11 — read-only Massive access probe (2 requests). Prints metadata only:
// HTTP status, row counts, tickers, timestamps, rate-limit headers. Never prints prices or the key.
const key=process.env.POLYGON_API_KEY||process.env.MASSIVE_API_KEY;
console.log('key configured:',!!key);
if(!key)process.exit(1);
const ns=iso=>String(BigInt(Date.parse(iso))*1000000n);
const reqs=[
 ['contracts ES as of 2020-03-02','/futures/v1/contracts?product_code=ES&date=2020-03-02&type=single&limit=20'],
 ['ESH0 daily 2020-03-01..2020-03-07','/futures/v1/aggs/ESH0?resolution=1session&window_start.gte='+ns('2020-03-01T00:00:00Z')+'&window_start.lt='+ns('2020-03-07T00:00:00Z')+'&limit=10&sort=window_start.asc'],
];
for(const [label,p] of reqs){
 const res=await fetch('https://api.massive.com'+p,{headers:{Authorization:'Bearer '+key,Accept:'application/json'}});
 const hdr={};for(const [k,v] of res.headers)if(/rate|limit|quota|credit|usage|retry|plan|x-request-id/i.test(k))hdr[k]=v;
 const text=await res.text();let j=null;try{j=JSON.parse(text);}catch{}
 console.log('\n==',label,'\nHTTP',res.status,'\nheaders',JSON.stringify(hdr));
 if(!res.ok){console.log('error body:',text.slice(0,400));continue;}
 const r=j?.results??[];
 console.log('status',j?.status,'rows',r.length,'next_url present',!!j?.next_url);
 if(label.startsWith('contracts'))console.log('tickers',r.map(x=>`${x.ticker}(last_trade ${x.last_trade_date??'?'} active ${x.active})`).join(', '));
 else console.log('bars',r.map(x=>`${x.ticker} ${new Date(Number(BigInt(x.window_start)/1000000n)).toISOString()} session ${x.session_end_date??'?'}`).join(' | '));
}
