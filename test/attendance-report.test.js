import test from 'node:test';
import assert from 'node:assert/strict';
import {reportRange,attendanceRows} from '../src/attendance-report.js';

test('Date range is accepted and safely bounded',()=>{
 assert.deepEqual(reportRange('2026-12-01','2026-12-27'),{from:'2026-12-01',to:'2026-12-27',employeeId:null});
 assert.throws(()=>reportRange('2026-12-30','2026-12-01'));
 assert.throws(()=>reportRange('2026-02-30','2026-03-01'));
 assert.throws(()=>reportRange('2025-01-01','2026-12-31'));
});

test('Report SQL joins attendance to users and includes employees with no attendance',async()=>{
 const sample=[{employee_id:'abc',employee_name:'Example',attendance_id:null,site_or_reason:''}];
 const get=async(sql,params)=>{
  assert.match(sql,/FROM users u\s+LEFT JOIN attendance a/);
  assert.match(sql,/COALESCE\(NULLIF\(a.location_note,''\),s.name,'Remote \/ Anywhere'\)/);
  assert.deepEqual(params,['2026-12-01','2026-12-27',null]);
  return {rows:sample};
 };
 assert.deepEqual(await attendanceRows(get,reportRange('2026-12-01','2026-12-27')),sample);
});
