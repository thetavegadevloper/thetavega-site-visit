import test from 'node:test';
import assert from 'node:assert/strict';
import {distanceM,coords} from '../src/geo.js';
test('same location has zero distance',()=>assert.equal(distanceM(19.87,75.34,19.87,75.34),0));
test('distance has metres scale',()=>assert.ok(distanceM(19.87,75.34,19.871,75.34)>100));
test('reject invalid GPS',()=>{assert.equal(coords({latitude:null,longitude:75,accuracy_m:10}),null);assert.equal(coords({latitude:150,longitude:75,accuracy_m:10}),null);assert.equal(coords({latitude:10,longitude:75,accuracy_m:500}),null);});
test('accept valid GPS',()=>assert.deepEqual(coords({latitude:19.87,longitude:75.34,accuracy_m:15}),{lat:19.87,lon:75.34,accuracy:15}));
