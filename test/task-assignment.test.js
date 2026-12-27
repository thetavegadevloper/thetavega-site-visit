import test from 'node:test';
import assert from 'node:assert/strict';
import {assignTaskToActiveEmployee} from '../src/task-assignment.js';

const args={projectId:'project-1',employeeId:'employee-1',managerId:'manager-1',title:'Review factory',description:'Complete visit',priority:'MEDIUM',dueDate:null,newId:()=> 'id-1'};
function fakePool({projectFound=true,employeeFound=true,membershipCreated=true,failOn='' }={}) {
 const calls=[];
 const client={
  async query(sql,params){
   calls.push({sql,params});
   if(failOn && sql.includes(failOn))throw new Error('database write failed');
   if(sql.includes('FROM projects'))return {rowCount:projectFound?1:0,rows:projectFound?[{site_id:'site-1'}]:[]};
   if(sql.includes('FROM users'))return {rowCount:employeeFound?1:0,rows:employeeFound?[{id:'employee-1'}]:[]};
   if(sql.includes('INSERT INTO project_employees'))return {rowCount:membershipCreated?1:0};
   if(sql.includes('INSERT INTO tasks'))return {rowCount:1,rows:[{id:'id-1',title:'Review factory',assigned_to:'employee-1'}]};
   return {rowCount:1,rows:[]};
  },
  release(){calls.push({sql:'RELEASE'});}
 };
 return {pool:{async connect(){return client;}},calls};
}

test('assigns an active employee even without pre-existing project team membership',async()=>{
 const {pool,calls}=fakePool();
 const result=await assignTaskToActiveEmployee({...args,pool});
 assert.equal(result.task.assigned_to,'employee-1');
 assert.equal(result.added_to_project,true);
 assert.ok(calls.find(x=>x.sql.includes('INSERT INTO project_employees')));
 assert.ok(calls.find(x=>x.sql.includes('INSERT INTO tasks')));
 assert.ok(calls.find(x=>x.sql.includes('INSERT INTO task_events')));
 assert.ok(calls.find(x=>x.sql.includes('INSERT INTO audit_logs')));
 assert.ok(calls.find(x=>x.sql==='COMMIT'));
 assert.equal(calls.at(-1).sql,'RELEASE');
});

test('assigns a task when an employee already belongs to the team',async()=>{
 const {pool,calls}=fakePool({membershipCreated:false});
 const result=await assignTaskToActiveEmployee({...args,pool});
 assert.equal(result.added_to_project,false);
 assert.ok(calls.find(x=>x.sql==='COMMIT'));
});

test('rejects pending and disabled employees without writing tasks',async()=>{
 const {pool,calls}=fakePool({employeeFound:false});
 await assert.rejects(assignTaskToActiveEmployee({...args,pool}),/active employee/);
 assert.ok(calls.find(x=>x.sql==='ROLLBACK'));
 assert.ok(!calls.find(x=>x.sql.includes('INSERT INTO tasks')));
});

test('rejects inactive projects without writing a membership',async()=>{
 const {pool,calls}=fakePool({projectFound:false});
 await assert.rejects(assignTaskToActiveEmployee({...args,pool}),/active project/);
 assert.ok(calls.find(x=>x.sql==='ROLLBACK'));
 assert.ok(!calls.find(x=>x.sql.includes('project_employees')));
});

test('rolls back new membership and releases connection if task insert fails',async()=>{
 const {pool,calls}=fakePool({failOn:'INSERT INTO tasks'});
 await assert.rejects(assignTaskToActiveEmployee({...args,pool}),/database write failed/);
 assert.ok(calls.find(x=>x.sql.includes('INSERT INTO project_employees')));
 assert.ok(calls.find(x=>x.sql==='ROLLBACK'));
 assert.ok(!calls.find(x=>x.sql==='COMMIT'));
 assert.equal(calls.at(-1).sql,'RELEASE');
});
