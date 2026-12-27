import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePhotonFeature,searchPlaces} from '../src/places.js';

test('Photon longitude/latitude are mapped to latitude/longitude correctly',()=>{
  const item=normalizePhotonFeature({geometry:{coordinates:[75.3433,19.8762]},properties:{name:'Test Site',city:'Chhatrapati Sambhajinagar',state:'Maharashtra',country:'India',osm_type:'N',osm_id:10}});
  assert.equal(item.latitude,19.8762);assert.equal(item.longitude,75.3433);
  assert.match(item.address,/Test Site/);assert.equal(item.city,'Chhatrapati Sambhajinagar');
});
test('Reject coordinates outside the earth',()=>{
  assert.equal(normalizePhotonFeature({geometry:{coordinates:[1000,999]},properties:{name:'Invalid'}}),null);
});
test('Place search requires 3 characters',async()=>{
  await assert.rejects(searchPlaces('aa'),{status:400});
});
test('Place search normalizes mock API without a network call',async()=>{
  let target='';
  const fake=async(url)=>{target=url;return {ok:true,json:async()=>({features:[{geometry:{coordinates:[78.9,22.7]},properties:{name:'Office',city:'Nagpur'}}]})};};
  const items=await searchPlaces('testsite unique example',{fetchImpl:fake,providerUrl:'https://photon.example',country:'IN'});
  assert.equal(items.length,1);assert.equal(items[0].name,'Office');assert.match(target,/countrycode=IN/);
});
