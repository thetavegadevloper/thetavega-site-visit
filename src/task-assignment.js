// Management task creation, including automatic project membership.
// The entire operation is atomic: failed tasks never leave team-membership records.
function inputError(message) {
 const error=new Error(message);
 error.status=400;
 return error;
}
export async function assignTaskToActiveEmployee({pool,projectId,employeeId,managerId,title,description,priority,dueDate,newId}) {
 const client=await pool.connect();
 let inTransaction=false;
 try {
  await client.query('BEGIN');
  inTransaction=true;
  const project=await client.query('SELECT id,site_id FROM projects WHERE id=$1 AND active=true',[projectId]);
  if(!project.rowCount)throw inputError('Choose an active project');
  const employee=await client.query("SELECT id FROM users WHERE id=$1 AND status='ACTIVE'",[employeeId]);
  if(!employee.rowCount)throw inputError('Choose an active employee. Pending accounts must be approved first.');
  const membership=await client.query(`INSERT INTO project_employees(project_id,user_id,assigned_by)
     VALUES($1,$2,$3) ON CONFLICT(project_id,user_id) DO NOTHING`,[projectId,employeeId,managerId]);
  const id=newId();
  const {rows}=await client.query(`INSERT INTO tasks(id,title,description,assigned_to,assigned_by,site_id,project_id,priority,due_date)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[id,title,description,employeeId,managerId,project.rows[0].site_id||null,projectId,priority,dueDate]);
  await client.query('INSERT INTO task_events(id,task_id,actor_id,status,note) VALUES($1,$2,$3,$4,$5)',[newId(),id,managerId,'PENDING','Task assigned']);
  await client.query('INSERT INTO audit_logs(id,actor_id,action,entity,entity_id,details) VALUES($1,$2,$3,$4,$5,$6)',[newId(),managerId,'ASSIGN_TASK','tasks',id,JSON.stringify({employee_id:employeeId,project_id:projectId,added_to_project:membership.rowCount>0})]);
  await client.query('COMMIT');
  inTransaction=false;
  return {task:rows[0],added_to_project:membership.rowCount>0};
 } catch(error) {
  if(inTransaction)await client.query('ROLLBACK');
  throw error;
 } finally {
  client.release();
 }
}
