// Place search is discovery only: never treat a returned place as a verified site pin.
// Limited-use Photon demo; production requires an approved map/geocoding provider.
const normalize = (v) => String(v ?? '').trim().replace(/\s+/g,' ');
const validCoord = (lat,lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180;
const toRad=x=>x*Math.PI/180;
export function distanceKm(latA,lonA,latB,lonB){
 const dLat=toRad(latB-latA),dLon=toRad(lonB-lonA),a=Math.sin(dLat/2)**2+Math.cos(toRad(latA))*Math.cos(toRad(latB))*Math.sin(dLon/2)**2;
 return 6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(Math.max(0,1-a)));
}
export function normalizePhotonFeature(f){
 const p=f?.properties || {};
 const [lon,lat]=f?.geometry?.coordinates || [];
 if(!validCoord(lat,lon))return null;
 const city=normalize(p.city || p.town || p.village || p.county || p.state);
 const labelParts=[p.name,p.housenumber&&p.street?`${p.housenumber} ${p.street}`:p.street,p.district,city,p.state,p.postcode,p.country];
 const seen=new Set();const address=labelParts.map(normalize).filter(v=>{const k=v.toLowerCase();if(!v||seen.has(k))return false;seen.add(k);return true;}).join(', ');
 return {id:`${p.osm_type||'P'}-${p.osm_id||`${lat}-${lon}`}`,name:normalize(p.name||p.street||city||'Selected place'),address,city,latitude:lat,longitude:lon};
}
const cache=new Map();let queue=Promise.resolve(),lastRequestAt=0;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const withRateLimit=fn=>{
 const task=queue.catch(()=>{}).then(async()=>{const wait=Math.max(0,1100-(Date.now()-lastRequestAt));if(wait)await sleep(wait);lastRequestAt=Date.now();return fn();});queue=task.catch(()=>{});return task;
};
export function makeFocus(input){
 if(!input || input.latitude==null || input.longitude==null)return null;
 const lat=Number(input.latitude),lon=Number(input.longitude),radiusKm=Number(input.radiusKm??30);
 if(!validCoord(lat,lon)||!Number.isFinite(radiusKm)||radiusKm<1||radiusKm>75)throw Object.assign(new Error('Invalid search region. Choose a valid city or area.'),{status:400});
 return {lat,lon,radiusKm};
}
export function focusBounds(focus){
 const latDelta=focus.radiusKm/111.32,lonDelta=focus.radiusKm/(111.32*Math.max(0.1,Math.cos(toRad(focus.lat))));
 return [Math.max(-180,focus.lon-lonDelta),Math.max(-90,focus.lat-latDelta),Math.min(180,focus.lon+lonDelta),Math.min(90,focus.lat+latDelta)].map(x=>x.toFixed(6)).join(',');
}
export async function searchPlaces(input,{fetchImpl=fetch,providerUrl=process.env.GEOCODER_BASE_URL||'https://photon.komoot.io',country=process.env.GEOCODER_COUNTRY||'IN',focus=null}={}){
 const q=normalize(input);if(q.length<3||q.length>120)throw Object.assign(new Error('Search a place name or address (3–120 characters)'),{status:400});
 const region=makeFocus(focus);
 const cacheKey=`${providerUrl}:${country}:${q.toLowerCase()}:${region?`${region.lat.toFixed(4)}:${region.lon.toFixed(4)}:${region.radiusKm}`:'national'}`;
 const stored=cache.get(cacheKey);if(stored&&stored.expires>Date.now())return stored.items;
 const url=new URL('/api/',providerUrl);url.searchParams.set('q',q);url.searchParams.set('limit','12');url.searchParams.set('lang','en');
 if(country.trim())url.searchParams.set('countrycode',country.trim().toUpperCase());
 if(region){url.searchParams.set('lat',String(region.lat));url.searchParams.set('lon',String(region.lon));url.searchParams.set('zoom','13');url.searchParams.set('bbox',focusBounds(region));}
 try{
  const items=await withRateLimit(async()=>{
   const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),9000);
   try{const response=await fetchImpl(url.toString(),{signal:controller.signal,headers:{Accept:'application/json','User-Agent':'ThetavegaSiteVisit/1.3 (internal location lookup)'}});
    if(!response.ok)throw Error(`Geocoder HTTP ${response.status}`);const data=await response.json();if(!Array.isArray(data?.features))throw Error('Malformed geocoder response');
    let all=data.features.map(normalizePhotonFeature).filter(Boolean);
    if(region){all=all.map(x=>({...x,distance_km:distanceKm(region.lat,region.lon,x.latitude,x.longitude)})).filter(x=>x.distance_km<=region.radiusKm).sort((a,b)=>a.distance_km-b.distance_km);}
    return all.slice(0,8);
   }finally{clearTimeout(timer);}
  });
  if(cache.size>400)cache.clear();cache.set(cacheKey,{items,expires:Date.now()+15*60*1000});return items;
 }catch(e){throw Object.assign(new Error('Place search unavailable. You can still choose your site on the map or enter verified coordinates.'),{status:503});}
}
