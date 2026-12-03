// Engine 1B ES shelves → snapshot price normalization.
// Pure, independently testable; importing a snapshot job has side effects.
const firstNumber = (...values) => {
  for (const value of values) {
    const n=Number(value);
    if(Number.isFinite(n))return n;
  }
  return null;
};

// A missing or unhealthy source must never become zero through Number(null).
// No fallback to stale metadata when the upstream feed marked itself unhealthy.
export function firstValidEsPrice(...values) {
  for(const value of values) {
    if(value===null||value===undefined||value===''||
       typeof value==='boolean')continue;
    const n=Number(value);
    if(Number.isFinite(n)&&n>0)return n;
  }
  return null;
}

export function normalizeEsEngine1Context(esJson) {
  const healthy=esJson?.ok!==false &&
    !esJson?.meta?.health?.status;
  const levels=Array.isArray(esJson?.levels)?esJson.levels:[];
  const price=healthy?firstValidEsPrice(
    esJson?.current_price,
    esJson?.currentPrice,
    esJson?.meta?.current_price,
    esJson?.meta?.currentPrice,
    esJson?.meta?.current_price_anchor,
    esJson?.meta?.currentPriceAnchor,
  ):null;
  const shelves=levels.map(z=>{
    const lo=Number(z?.lo),hi=Number(z?.hi);
    let distancePts=null;
    if(Number.isFinite(price)&&Number.isFinite(lo)&&Number.isFinite(hi)){
      const a=Math.min(lo,hi),b=Math.max(lo,hi);
      distancePts=price>=a&&price<=b?0:price<a?a-price:price-b;
    }
    return {...z,id:z?.id??null,type:z?.type??null,
      lo:Number.isFinite(lo)?lo:null,
      hi:Number.isFinite(hi)?hi:null,
      mid:firstNumber(z?.mid,z?.price),
      strength:firstNumber(z?.strength,z?.strength_raw),
      confidence:firstNumber(z?.confidence),
      distancePts:Number.isFinite(distancePts)?Number(distancePts.toFixed(2)):null,
      zoneType:"SHELF",source:"ES_ENGINE_1B_SHELVES"};
  });
  const sortedShelves=shelves
    .filter(z=>z.distancePts!==null&&Number.isFinite(z.distancePts))
    .sort((a,b)=>a.distancePts-b.distancePts);
  const activeShelf=sortedShelves.find(z=>z.distancePts===0)??null;
  return {
    ok:healthy,symbol:"ES",
    meta:{...(esJson?.meta||{}),symbol:"ES",
      current_price:price,currentPrice:price,source:"ES_ENGINE_1B_SHELVES"},
    active:{negotiated:null,institutional:null,shelf:activeShelf},
    nearest:{shelf:sortedShelves[0]??null},
    render:{negotiated:[],institutional:[],shelves},
    flags:{source:"ES_ENGINE_1B_SHELVES"},
  };
}
