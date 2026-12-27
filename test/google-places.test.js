import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeGooglePlace,searchGooglePlaces} from '../src/google-places.js';

test('Google Places normalization returns location and business name',()=>{
 const result=normalizeGooglePlace({id:'123',displayName:{text:'Test Workshop'},formattedAddress:'Rana Nagar',location:{latitude:19.8,longitude:75.35}});
 assert.equal(result.name,'Test Workshop');assert.equal(result.latitude,19.8);
});
test('Google Places API key required',async()=>{
 await assert.rejects(searchGooglePlaces('Test Workshop',{apiKey:''}),/not configured/);
});
test('Google Places search includes city and retains provider key server-side',async()=>{
 let request;
 const items=await searchGooglePlaces('Thetavega',{city:'Chhatrapati Sambhajinagar',apiKey:'demo-test-key',fetchImpl:async(url,opts)=>{
  request={url,opts};return {ok:true,json:async()=>({places:[{id:'p1',displayName:{text:'Thetavega Tech'},formattedAddress:'Chhatrapati Sambhajinagar, India',location:{latitude:19.88,longitude:75.35}}]})};
 }});
 assert.equal(items.length,1);
 assert.match(JSON.parse(request.opts.body).textQuery,/Chhatrapati Sambhajinagar/);
 assert.equal(request.opts.headers['X-Goog-Api-Key'],'demo-test-key');
 assert.equal(items[0].name,'Thetavega Tech');
});
test('Google Places focused results do not include businesses 1000km away',async()=>{
 const items=await searchGooglePlaces('Rana Nagar',{focus:{latitude:19.88,longitude:75.35},apiKey:'demo-test-key',fetchImpl:async()=>({ok:true,json:async()=>({places:[{id:'p2',displayName:{text:'Far Away'},location:{latitude:28.6,longitude:77.2}}]})})});
 assert.equal(items.length,0);
});
