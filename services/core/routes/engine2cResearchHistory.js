// Thin adapter only. Engine2C research cannot affect trading, Replay, or LIVE OHLC.
import {createResearchHistoricalHandler} from '../logic/engine2c/researchHistoricalServingV2.js';
import {createHash,timingSafeEqual} from 'node:crypto';
const digest=v=>createHash('sha256').update(String(v)).digest();
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length>0&&b.length>0&&timingSafeEqual(digest(a),digest(b));
const flag=x=>x==='true';
// Owner decision 2026-12-05: the chart history loads with no key.
// Set ENGINE2C_HISTORY_REQUIRE_KEY=true to bring the key back.
export function makeEngine2cResearchRoute({settings=process.env,privateRoot=settings.ENGINE2C_PRIVATE_ROOT?
  settings.ENGINE2C_PRIVATE_ROOT.replace(/\/+$/,'')+'/pages':undefined,
  engine11Root=(settings.ENGINE11_HISTORY_ROOT||'/var/data/replay/engine11').replace(/\/+$/,'')+'/pages'}={}){
 const key=settings.ENGINE2C_HISTORY_OWNER_KEY;
 const open=!flag(settings.ENGINE2C_HISTORY_REQUIRE_KEY);
 const configured=flag(settings.ENGINE2C_HISTORY_ENABLED)&&flag(settings.ENGINE2C_HISTORY_LICENSED)&&
    (open||typeof key==='string'&&key.length>=32);
 const handler=createResearchHistoricalHandler({
   enabled:configured,licensedAudience:configured,privateRoot,viewRoots:{engine11:engine11Root},
   verifySession:async({headers})=>{
     if(open)return {authenticated:true,subject:'owner-research-test'};
     const header=String(headers['x-engine2c-access']??'');
     return equal(header,key)?{authenticated:true,subject:'owner-research-test'}:null;
   },
   authorizeViewer:async({subject})=>configured&&subject==='owner-research-test'
 });
 return async (req,res)=>{
   // This endpoint must never be broadly cached or embedded in trading snapshots.
   const response=await handler({method:req.method,query:req.query,headers:req.headers,context:{ip:req.ip}});
   for(const [k,v] of Object.entries(response.headers??{}))res.setHeader(k,v);
   // Do not rely on project-wide reflective CORS policy for this licensed page.
   const origin=req.get('origin');
   if(open){
     // Read-only GET history with no credentials: any dashboard origin (LIVE or preview) may load it.
     res.setHeader('Access-Control-Allow-Origin','*');
     res.setHeader('Access-Control-Allow-Headers','Accept, X-Engine2C-Access');
     res.setHeader('Access-Control-Allow-Methods','GET');
     res.removeHeader('Access-Control-Allow-Credentials');
   }else if(origin==='https://frye-dashboard.onrender.com'){
     res.setHeader('Access-Control-Allow-Origin',origin);
     res.setHeader('Vary','Origin, Cookie, Authorization');
     res.setHeader('Access-Control-Allow-Headers','Accept, X-Engine2C-Access');
     res.setHeader('Access-Control-Allow-Methods','GET');
   }else{
     res.removeHeader('Access-Control-Allow-Origin');
     res.removeHeader('Access-Control-Allow-Credentials');
   }
   res.status(response.status).send(response.body);
 };
}
