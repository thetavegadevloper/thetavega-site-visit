import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyAttendance} from '../src/attendance-policy.js';
const gps={lat:19.8762,lon:75.3433,accuracy:20};
test('remote check-in without a site is recorded for review',()=>{
 const x=classifyAttendance(null,gps);
 assert.equal(x.locationType,'REMOTE');assert.equal(x.reviewStatus,'PENDING');assert.equal(x.meters,null);
});
test('GPS inside site radius is ON_SITE',()=>{
 const x=classifyAttendance({latitude:19.8762,longitude:75.3433,radius_m:200},gps);
 assert.equal(x.locationType,'ON_SITE');assert.equal(x.reviewStatus,'NOT_REQUIRED');assert.equal(x.meters,0);
});
test('GPS outside site radius is OFF_SITE and pending',()=>{
 const x=classifyAttendance({latitude:19.8800,longitude:75.3433,radius_m:50},gps);
 assert.equal(x.locationType,'OFF_SITE');assert.equal(x.reviewStatus,'PENDING');assert.ok(x.meters>400);
});
test('adjustable radius changes classification',()=>{
 const site={latitude:19.8800,longitude:75.3433,radius_m:50};
 assert.equal(classifyAttendance(site,gps).locationType,'OFF_SITE');
 site.radius_m=2000;
 assert.equal(classifyAttendance(site,gps).locationType,'ON_SITE');
});
