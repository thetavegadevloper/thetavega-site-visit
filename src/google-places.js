// Google Places API (New) text search. Discovery only: an administrator must confirm
// an exact pin. Never log or expose the server-side Places API key to the mobile app.
import {distanceKm} from './places.js';

const clean=(value,max=180)=>String(value??'').trim().replace(/\s+/g,' ').slice(0,max);
const point=(lat,lon)=>Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
const error=(message,status=400)=>Object.assign(new Error(message),{status});

export function normalizeGooglePlace(place,focus=null){
 const lat=Number(place?.location?.latitude),lon=Number(place?.location?.longitude);
 if(!point(lat,lon))return null;
 const result={
  id:clean(place.id,200), place_id:clean(place.id,200),
  name:clean(place.displayName?.text||place.formattedAddress||'Unnamed place',200),
  address:clean(place.formattedAddress,400),
  latitude:lat,longitude:lon,
  provider:'Google Places',
  maps_url:typeof place.googleMapsUri==='string'&&place.googleMapsUri.startsWith('https://www.google.com/maps/')?place.googleMapsUri:null
 };
 if(focus)result.distance_km=Number(distanceKm(focus.lat,focus.lon,lat,lon).toFixed(1));
 return result;
}

export async function searchGooglePlaces(input,{city='',focus=null,apiKey=process.env.GOOGLE_PLACES_API_KEY,fetchImpl=fetch}={}){
 const q=clean(input,120),area=clean(city,90);
 if(q.length<3)return Promise.reject(error('Enter at least 3 characters for your location search.'));
 if(!apiKey||apiKey.includes('REPLACE_WITH'))throw error('Google Places is not configured. Add GOOGLE_PLACES_API_KEY to the backend .env and restart.',503);
 const lat=Number(focus?.latitude),lon=Number(focus?.longitude),radius=Number(focus?.radiusKm??35);
 const focused=focus&&point(lat,lon)&&radius>=1&&radius<=50?{lat,lon,radius}:null;
 // Include an entered city in the query; Google's locationBias alone is advisory.
 const searchText=area&&!q.toLowerCase().includes(area.toLowerCase())?`${q}, ${area}, India`:q;
 const payload={textQuery:searchText,regionCode:'IN',languageCode:'en',pageSize:12};
 if(focused)payload.locationBias={circle:{center:{latitude:lat,longitude:lon},radius:radius*1000}};
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),10000);
 try{
  const response=await fetchImpl('https://places.googleapis.com/v1/places:searchText',{
   method:'POST',signal:controller.signal,
   headers:{'Content-Type':'application/json','X-Goog-Api-Key':apiKey,
    'X-Goog-FieldMask':'places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri'},
   body:JSON.stringify(payload)
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
   // Do not return untrusted provider details containing account or API information.
   if(response.status===400)throw error('Google search rejected the request. Try a shorter business name and city.',502);
   if(response.status===403)throw error('Google Places API access denied. Enable Places API (New), billing, and check the backend API key restrictions.',503);
   if(response.status===429)throw error('Google Places search quota reached. Try again later or place the map pin manually.',503);
   throw error('Google Places is temporarily unavailable. Place the site pin manually.',503);
  }
  let items=(data.places||[]).map(x=>normalizeGooglePlace(x,focused)).filter(Boolean);
  // Reject unexpectedly distant results from a chosen city, rather than exposing
  // unrelated companies from other Indian states as if they were local matches.
  if(focused)items=items.filter(x=>x.distance_km<=Math.max(50,focused.radius+15));
  return items.slice(0,10);
 }catch(e){
  if(e.status)throw e;
  if(e.name==='AbortError')throw error('Google Places timed out. Check internet and try again.',504);
  throw error('Google Places is unreachable. Check backend internet or use manual pin selection.',503);
 }finally{clearTimeout(timer);}
}
