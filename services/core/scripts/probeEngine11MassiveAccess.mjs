// Engine 11 — read-only Massive access probe #2 (5 requests, owner-approved Dec 4).
// Prints metadata only: HTTP status, row counts, tickers, timestamps, headers. Never prices or the key.
const key=process.env.POLYGON_API_KEY||process.env.MASSIVE_API_KEY;
console.log('key configured:',!!key);
if(!key)process.exit(1);
const ns=iso=>String(BigInt(Date.parse(iso))*1000000n);
const q=(t,res,from,to,limit=50)=>`/futures/v1/aggs/${t}?resolution=${res}&window_start.gte=${ns(from)}&window_start.lt=${ns(to)}&limit=${limit}&sort=window_start.asc`;
const reqs=[
 ['ESH0 daily 2020-02-20..03-04 (earliest date)',q('ESH0','1session','2020-02-20T00:00:00Z','2020-03-04T00:00:00Z')],
 ['ESH0 5min 2020-03-04 14:00-16:00Z',q('ESH0','5min','2020-03-04T14:00:00Z','2020-03-04T16:00:00Z')],
 ['ESZ1 daily 2021-11-01..11-06',q('ESZ1','1session','2021-11-01T00:00:00Z','2021-11-06T00:00:00Z')],
 ['ESU2 5min 2022-08-03 14:00-15:00Z',q('ESU2','5min','2022-08-03T14:00:00Z','2022-08-03T15:00:00Z')],
 ['ESM3 1hour 2023-05-03 00:00-12:00Z',q('ESM3','1hour','2023-05-03T00:00:00Z','2023-05-03T12:00:00Z')],
];
for(const [label,p] of reqs){
 const res=await fetch('https://api.massive.com'+p,{headers:{Authorization:'Bearer '+key,Accept:'application/json'}});
 const names=[...res.headers.keys()];
 const hdr={};for(const [k,v] of res.headers)if(/rate|limit|quota|credit|usage|retry|plan|cost|bill|x-/i.test(k)&&!/cookie|auth/i.test(k))hdr[k]=v;
 const text=await res.text();let j=null;try{j=JSON.parse(text);}catch{}
 console.log('\n==',label,'\nHTTP',res.status,'\nheader names',names.join(','),'\nheaders',JSON.stringify(hdr));
 if(!res.ok){console.log('error body:',text.slice(0,400));continue;}
 const r=j?.results??[];
 console.log('status',j?.status,'rows',r.length,'next_url present',!!j?.next_url);
 if(r.length)console.log('first',r[0].ticker,new Date(Number(BigInt(r[0].window_start)/1000000n)).toISOString(),'session',r[0].session_end_date??'?','| last',new Date(Number(BigInt(r.at(-1).window_start)/1000000n)).toISOString(),'session',r.at(-1).session_end_date??'?');
 if(p.includes('1session'))console.log('sessions',r.map(x=>x.session_end_date).join(','));
}
