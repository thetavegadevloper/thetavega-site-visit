import test from 'node:test';
import assert from 'node:assert/strict';
import {searchPlaces,makeFocus,distanceKm} from '../src/places.js';

test('reject invalid focus coordinates and radius',()=>{assert.throws(()=>makeFocus({latitude:200,longitude:75}),{status:400});assert.throws(()=>makeFocus({latitude:19.87,longitude:75.34,radiusKm:500}),{status:400});});
test('local search excludes other states even if provider returns them',async()=>{
 let received='';const mock=async(url)=>{received=url;return {ok:true,json:async()=>({features:[
 {geometry:{coordinates:[75.34,19.876]},properties:{name:'Local Site',city:'Chhatrapati Sambhajinagar',osm_id:2}},
 {geometry:{coordinates:[77.75,20.93]},properties:{name:'Rana Nagar, Amravati',osm_id:3}}]})};};
 const results=await searchPlaces('rana nagar nearby test',{providerUrl:'https://test.example',fetchImpl:mock,focus:{latitude:19.876,longitude:75.34,radiusKm:30}});
 assert.equal(results.length,1);assert.equal(results[0].name,'Local Site');assert.match(received,/bbox=/);assert.match(received,/lat=19.876/);
});
test('distance calculations use real coordinates',()=>{assert.equal(distanceKm(19.876,75.343,19.876,75.343),0);assert.ok(distanceKm(19.876,75.343,20.93,77.75)>100);});
