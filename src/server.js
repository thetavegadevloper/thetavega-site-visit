import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import {rateLimit} from 'express-rate-limit';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {pool,query} from './db.js';
import {auth,management,permissions,issueToken} from './security.js';
import {coords} from './geo.js';
import {classifyAttendance} from './attendance-policy.js';
import {searchPlaces} from './places.js';
import {reportRange,attendanceRows,attendanceWorkbook} from './attendance-report.js';
import {assignTaskToActiveEmployee} from './task-assignment.js';
import {sendTaskPush,isExpoPushToken,sendSelfTestPush} from './task-notifications.js';

const app=express();
// Render proxies HTTPS to the application; required for accurate IP rate limiting.
app.set('trust proxy',1);
const port=Number(process.env.PORT||5001);
const allowedOrigins=(process.env.CORS_ORIGIN||'').split(',').map(x=>x.trim()).filter(Boolean);
app.use(helmet());
app.use(cors(allowedOrigins.length?{origin:allowedOrigins}:{}));
app.use(express.json({limit:'250kb'}));
const managementRoles=['MANAGER','ADMIN','HR','SUPERADMIN'];
const rid=()=>crypto.randomUUID();
const str=(value,max=300)=>String(value??'').trim().slice(0,max);
const dateOnly=(v)=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):null;
const uuid=v=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v||''));
const publicUser=(u)=>{const {password_hash,emergency_contact_name,emergency_contact_phone,...rest}=u;return rest;};
const route=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const api='/api/v1';
const respond=(res,code,data)=>res.status(code).json(data);
async function audit(actor,action,entity,entityId,details={}){await query('INSERT INTO audit_logs(id,actor_id,action,entity,entity_id,details) VALUES($1,$2,$3,$4,$5,$6)',[rid(),actor,action,entity,entityId,JSON.stringify(details)]);}
const registerFields=(body)=>({
 full_name:str(body.full_name,120), email:str(body.email,200).toLowerCase(),
 phone:str(body.phone,30), gender:str(body.gender,30), date_of_birth:dateOnly(body.date_of_birth),
 address:str(body.address,500), 
 department:str(body.department,100),designation:str(body.designation,100),employment_type:str(body.employment_type||'FULL_TIME',30), joining_date:dateOnly(body.joining_date)
});
function validateRegister(b){
 if(!b.full_name||!b.email.includes('@')||!b.phone||!b.address||!b.department||!b.designation||!b.joining_date)return 'Fill name, email, phone, address, department, designation and joining date';
 return null;
}
async function insertUser(body,role='EMPLOYEE',status='PENDING'){
 const b=registerFields(body); const message=validateRegister(b);
 if(message){const e=new Error(message);e.status=400;throw e;}
 const masters=await query(`SELECT
   EXISTS(SELECT 1 FROM departments WHERE lower(name)=lower($1) AND active=true) department_ok,
   EXISTS(SELECT 1 FROM designations WHERE lower(name)=lower($2) AND active=true) designation_ok`,[b.department,b.designation]);
 if(!masters.rows[0].department_ok||!masters.rows[0].designation_ok){const e=new Error('Select a valid department and designation from the lists');e.status=400;throw e;}
 const password=String(body.password||''); if(password.length<10){const e=new Error('Password must be at least 10 characters');e.status=400;throw e;}
 const id=rid();const hash=await bcrypt.hash(password,12);
 const codeRow=await query("SELECT 'TV-' || LPAD(nextval('employee_code_seq')::text,6,'0') AS code");
 const employeeCode=codeRow.rows[0].code;
 const {rows}=await query(`INSERT INTO users(id,employee_code,full_name,email,phone,gender,date_of_birth,address,department,designation,employment_type,joining_date,role,status,password_hash)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,[id,employeeCode,b.full_name,b.email,b.phone,b.gender,b.date_of_birth,b.address,b.department,b.designation,b.employment_type,b.joining_date,role,status,hash]);
 return publicUser(rows[0]);
}
app.get('/',(_req,res)=>res.json({service:'Thetavega Site Visit API',version:'1.7.0'}));
app.get(`${api}/health`,(_req,res)=>res.json({ok:true,service:'thetavega-site-visit'}));
app.get(`${api}/health/db`,route(async(_req,res)=>{await query('SELECT 1');res.json({ok:true,database:'connected'});}));
app.get(`${api}/lookups/people`,route(async(_req,res)=>{
 const [d,g]=await Promise.all([
  query('SELECT name FROM departments WHERE active=true ORDER BY name'),
  query('SELECT name FROM designations WHERE active=true ORDER BY name')
 ]);
 res.set('Cache-Control','public, max-age=300');
 res.json({departments:d.rows.map(r=>r.name),designations:g.rows.map(r=>r.name)});
}));
// Short-lived one-use download token, not the employee's session JWT in a URL.
const downloadLimiter=rateLimit({windowMs:60*1000,limit:25,standardHeaders:'draft-7',legacyHeaders:false});
app.get(`${api}/reports/attendance/download`,downloadLimiter,route(async(req,res)=>{
 const ticket=str(req.query.ticket,160);
 if(!/^[a-f0-9]{64}$/.test(ticket))return respond(res,401,{error:'Download ticket is invalid'});
 const tokenHash=crypto.createHash('sha256').update(ticket).digest('hex');
 const {rows}=await query(`UPDATE report_download_tickets SET used_at=now()
   WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now()
   RETURNING requested_by,from_date::text AS from_date,to_date::text AS to_date,employee_id`,[tokenHash]);
 if(!rows.length)return respond(res,401,{error:'Download link expired or already used. Request a new link.'});
 const r=rows[0],range=reportRange(r.from_date,r.to_date,r.employee_id);
 const records=await attendanceRows(query,range);
 const workbook=await attendanceWorkbook(records,range);
 await audit(r.requested_by,'EXPORT_ATTENDANCE','report_download_tickets',tokenHash,{from:range.from,to:range.to,records:records.length});
 res.set({'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
   'Content-Disposition':`attachment; filename="THETAVEGA_Attendance_${range.from}_to_${range.to}.xlsx"`,
   'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
 res.end(Buffer.from(workbook));
}));
const authLimiter=rateLimit({windowMs:15*60*1000,limit:20,standardHeaders:'draft-7',legacyHeaders:false});
const registerLimiter=rateLimit({windowMs:60*60*1000,limit:10,standardHeaders:'draft-7',legacyHeaders:false});
app.post(`${api}/auth/register`,registerLimiter,route(async(req,res)=>respond(res,201,{message:'Registration submitted. Management approval required before login.',user:await insertUser(req.body)})));
app.post(`${api}/auth/login`,authLimiter,route(async(req,res)=>{
 const email=str(req.body.email,200).toLowerCase();const password=String(req.body.password||'');
 const {rows}=await query('SELECT * FROM users WHERE email=$1',[email]);
 const user=rows[0];if(!user || !(await bcrypt.compare(password,user.password_hash)))return respond(res,401,{error:'Incorrect email or password'});
 if(user.status!=='ACTIVE')return respond(res,403,{error:user.status==='PENDING'?'Account pending management approval':'Account disabled'});
 res.json({token:issueToken(user),user:publicUser(user)});
}));
// Each request checks the active database role, so old tokens cannot retain revoked access.
app.use(api,auth,route(async(req,res,next)=>{
 const {rows}=await query('SELECT * FROM users WHERE id=$1',[req.jwt.sub]);
 if(!rows[0]||rows[0].status!=='ACTIVE')return respond(res,401,{error:'Account inactive'});
 req.user=rows[0];next();
}));
app.get(`${api}/auth/me`,(req,res)=>res.json({user:publicUser(req.user)}));
// Notification inbox is private to the authenticated account.
app.get(`${api}/me/notifications`,route(async(req,res)=>{
 const [items,count]=await Promise.all([
  query(`SELECT id,kind,task_id,title,body,created_at,read_at
         FROM user_notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`,[req.user.id]),
  query('SELECT count(*)::int AS unread_count FROM user_notifications WHERE user_id=$1 AND read_at IS NULL',[req.user.id])
 ]);
 res.set('Cache-Control','no-store');res.json({items:items.rows,unread_count:count.rows[0].unread_count});
}));
app.patch(`${api}/me/notifications/:id/read`,route(async(req,res)=>{
 if(!uuid(req.params.id))return respond(res,400,{error:'Invalid notification ID'});
 const {rows}=await query('UPDATE user_notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=$1 AND user_id=$2 RETURNING id,read_at',[req.params.id,req.user.id]);
 if(!rows.length)return respond(res,404,{error:'Notification not found'});
 res.json({notification:rows[0]});
}));
app.post(`${api}/me/notifications/read-all`,route(async(req,res)=>{
 const result=await query('UPDATE user_notifications SET read_at=NOW() WHERE user_id=$1 AND read_at IS NULL',[req.user.id]);
 res.json({ok:true,count:result.rowCount});
}));
// Device token belongs to whoever is signed in now; no caller can register for another user.
app.get(`${api}/me/push-status`,route(async(req,res)=>{
 const {rows}=await query('SELECT COUNT(*)::int AS device_count FROM user_push_tokens WHERE user_id=$1',[req.user.id]);
 res.set('Cache-Control','no-store');
 res.json({device_count:rows[0].device_count,registered:rows[0].device_count>0});
}));
// Self-test is scoped to the current user, at most three attempts per 15 minutes.
const pushTestLimiter=rateLimit({windowMs:15*60*1000,limit:3,standardHeaders:'draft-7',legacyHeaders:false});
app.post(`${api}/me/push-test`,pushTestLimiter,route(async(req,res)=>{
 const result=await sendSelfTestPush(req.user.id);
 res.json({ok:true,...result,note:'Accepted by Expo does not guarantee delivery to the phone.'});
}));
app.post(`${api}/me/push-tokens`,route(async(req,res)=>{
 const token=str(req.body?.token,300),platform=str(req.body?.platform,20).toLowerCase();
 if(!isExpoPushToken(token)||!['android','ios'].includes(platform))return respond(res,400,{error:'Valid Expo push token and platform required'});
 await query(`INSERT INTO user_push_tokens(token,user_id,platform) VALUES($1,$2,$3)
   ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id,platform=EXCLUDED.platform,updated_at=NOW()`,[token,req.user.id,platform]);
 res.json({ok:true});
}));
app.delete(`${api}/me/push-tokens`,route(async(req,res)=>{
 const token=str(req.body?.token,300);
 if(!isExpoPushToken(token))return respond(res,400,{error:'Valid Expo push token required'});
 await query('DELETE FROM user_push_tokens WHERE token=$1 AND user_id=$2',[token,req.user.id]);
 res.json({ok:true});
}));


app.get(`${api}/sites`,route(async(_req,res)=>{
 const {rows}=await query('SELECT * FROM sites WHERE active=true ORDER BY name');res.json({items:rows});
}));
app.get(`${api}/projects`,route(async(req,res)=>{
 const privileged=managementRoles.includes(req.user.role);
 const sql=privileged ? `SELECT p.*,s.name site_name FROM projects p LEFT JOIN sites s ON s.id=p.site_id WHERE p.active=true ORDER BY p.name`
 : `SELECT p.*,s.name site_name FROM projects p LEFT JOIN sites s ON s.id=p.site_id WHERE p.active=true AND (EXISTS (SELECT 1 FROM project_employees pe WHERE pe.user_id=$1 AND pe.project_id=p.id) OR EXISTS (SELECT 1 FROM tasks t WHERE t.assigned_to=$1 AND t.project_id=p.id)) ORDER BY p.name`;
 const {rows}=await query(sql,privileged?[]:[req.user.id]);res.json({items:rows});
}));
app.get(`${api}/me/tasks`,route(async(req,res)=>{
 const projectId=req.query.project_id;
 if(projectId && !uuid(projectId))return respond(res,400,{error:'Invalid project filter'});
 const {rows}=await query(`SELECT t.*,s.name site_name,p.name project_name,u.full_name assigned_by_name FROM tasks t LEFT JOIN sites s ON s.id=t.site_id LEFT JOIN projects p ON p.id=t.project_id JOIN users u ON u.id=t.assigned_by WHERE t.assigned_to=$1 AND ($2::uuid IS NULL OR t.project_id=$2) ORDER BY t.created_at DESC`,[req.user.id,projectId||null]);res.json({items:rows});
}));
app.patch(`${api}/me/tasks/:id`,route(async(req,res)=>{
 const status=str(req.body.status,20).toUpperCase(),note=str(req.body.note,1000);
 if(!['PENDING','IN_PROGRESS','COMPLETED'].includes(status))return respond(res,400,{error:'Invalid status'});
 const {rows}=await query('UPDATE tasks SET status=$1, progress_note=$2,updated_at=now() WHERE id=$3 AND assigned_to=$4 RETURNING *',[status,note,req.params.id,req.user.id]);
 if(!rows.length)return respond(res,404,{error:'Assigned task not found'});
 await query('INSERT INTO task_events(id,task_id,actor_id,status,note) VALUES($1,$2,$3,$4,$5)',[rid(),rows[0].id,req.user.id,status,note]);
 res.json({task:rows[0]});
}));
app.get(`${api}/me/attendance`,route(async(req,res)=>{const {rows}=await query('SELECT a.*,s.name site_name FROM attendance a LEFT JOIN sites s ON s.id=a.site_id WHERE a.employee_id=$1 ORDER BY a.check_in_at DESC LIMIT 60',[req.user.id]);res.json({items:rows});}));
// A foreground GPS reading is recorded at check-in even when the employee is off-site.
// Outside-geofence and remote attendance are PENDING manager review, not payroll-approved.
app.post(`${api}/me/attendance/check-in`,route(async(req,res)=>{
 const siteId=req.body.site_id||null;
 if(siteId&&!uuid(siteId))return respond(res,400,{error:'Invalid selected site'});
 const g=coords(req.body);if(!g)return respond(res,400,{error:'Valid GPS coordinates with accuracy <= 200m are required'});
 let site=null;
 if(siteId){
  const {rows}=await query('SELECT * FROM sites WHERE id=$1 AND active=true',[siteId]);
  site=rows[0];if(!site)return respond(res,404,{error:'Selected site is unavailable'});
 }
 const {meters,locationType,reviewStatus}=classifyAttendance(site,g);
 const note=str(req.body.location_note,300);
 if(reviewStatus==='PENDING'&&note.length<3)return respond(res,400,{error:'Enter a reason (at least 3 characters) for remote or outside-site attendance'});
 const id=rid();
 const {rows}=await query(`INSERT INTO attendance(id,employee_id,site_id,work_date,check_in_at,check_in_lat,check_in_lon,check_in_accuracy_m,location_type,distance_m,allowed_radius_m,location_note,review_status)
 VALUES($1,$2,$3,(now() AT TIME ZONE 'Asia/Kolkata')::date,now(),$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
 [id,req.user.id,siteId,g.lat,g.lon,g.accuracy,locationType,meters,site?.radius_m??null,note,reviewStatus]);
 await audit(req.user.id,'CHECK_IN','attendance',id,{site_id:siteId,location_type:locationType,review_status:reviewStatus,accuracy_m:g.accuracy});
 res.status(201).json({attendance:rows[0]});
}));
app.post(`${api}/me/attendance/check-out`,route(async(req,res)=>{
 const g=coords(req.body);if(!g)return respond(res,400,{error:'Valid GPS coordinates with accuracy <= 200m are required'});
 const {rows}=await query(`UPDATE attendance SET check_out_at=now(),check_out_lat=$2,check_out_lon=$3,check_out_accuracy_m=$4,status='COMPLETED'
 WHERE id=(SELECT id FROM attendance WHERE employee_id=$1 AND check_out_at IS NULL ORDER BY check_in_at DESC LIMIT 1) RETURNING *`,[req.user.id,g.lat,g.lon,g.accuracy]);
 if(!rows.length)return respond(res,409,{error:'No active check-in found'});
 await audit(req.user.id,'CHECK_OUT','attendance',rows[0].id);res.json({attendance:rows[0]});
}));
app.use(`${api}/management`,management);
app.get(`${api}/management/dashboard`,route(async(req,res)=>{
 const [users,sites,tasks,attendance]=await Promise.all([
  query("SELECT count(*)::int AS total,count(*) FILTER(WHERE status='PENDING')::int AS pending,count(*) FILTER(WHERE status='ACTIVE')::int AS active FROM users"),
  query('SELECT count(*)::int AS total FROM sites WHERE active=true'),
  query("SELECT count(*)::int AS total,count(*) FILTER(WHERE status='COMPLETED')::int AS completed,count(*) FILTER(WHERE status='IN_PROGRESS')::int AS in_progress FROM tasks"),
  query("SELECT count(*)::int AS total,count(*) FILTER(WHERE check_out_at IS NULL)::int AS checked_in,count(*) FILTER(WHERE review_status='PENDING')::int AS pending_review FROM attendance WHERE work_date=(now() AT TIME ZONE 'Asia/Kolkata')::date")
 ]);res.json({employees:users.rows[0],sites:sites.rows[0],tasks:tasks.rows[0],attendance:attendance.rows[0]});
}));
app.get(`${api}/management/masters`,route(async(_req,res)=>{
 const [d,g]=await Promise.all([query('SELECT * FROM departments ORDER BY name'),query('SELECT * FROM designations ORDER BY name')]);
 res.json({departments:d.rows,designations:g.rows});
}));
app.post(`${api}/management/masters/:type`,permissions('HR','ADMIN','SUPERADMIN'),route(async(req,res)=>{
 const table=req.params.type==='departments'?'departments':req.params.type==='designations'?'designations':null;
 if(!table)return respond(res,400,{error:'Invalid master type'});
 const name=str(req.body.name,80);
 if(name.length<2||!/[a-z]/i.test(name))return respond(res,400,{error:'Enter a valid name (2-80 characters)'});
 const {rows}=await query(`INSERT INTO ${table}(name) VALUES($1) RETURNING *`,[name]);
 await audit(req.user.id,'CREATE_MASTER',table,rows[0].id,{name});res.status(201).json({item:rows[0]});
}));
app.patch(`${api}/management/masters/:type/:id`,permissions('HR','ADMIN','SUPERADMIN'),route(async(req,res)=>{
 const table=req.params.type==='departments'?'departments':req.params.type==='designations'?'designations':null;
 if(!table||!uuid(req.params.id)||typeof req.body.active!=='boolean')return respond(res,400,{error:'Select a valid master record and active status'});
 const {rows}=await query(`UPDATE ${table} SET active=$1 WHERE id=$2 RETURNING *`,[req.body.active,req.params.id]);
 if(!rows.length)return respond(res,404,{error:'Master not found'});
 await audit(req.user.id,'UPDATE_MASTER',table,req.params.id,{active:req.body.active});res.json({item:rows[0]});
}));
app.get(`${api}/management/employees`,route(async(req,res)=>{
 const {rows}=await query(`SELECT id,employee_code,full_name,email,phone,department,designation,joining_date,role,status,created_at FROM users ORDER BY created_at DESC LIMIT 500`);res.json({items:rows});
}));
app.post(`${api}/management/employees`,route(async(req,res)=>{
 const user=await insertUser(req.body,'EMPLOYEE','ACTIVE');await audit(req.user.id,'CREATE_EMPLOYEE','users',user.id);res.status(201).json({user});
}));
app.patch(`${api}/management/employees/:id/status`,permissions('ADMIN','HR','SUPERADMIN'),route(async(req,res)=>{
 const status=str(req.body.status,20).toUpperCase();if(!['ACTIVE','DISABLED'].includes(status))return respond(res,400,{error:'Invalid status'});
 if(req.params.id===req.user.id)return respond(res,400,{error:'Cannot change your own status'});
 const target=await query('SELECT role FROM users WHERE id=$1',[req.params.id]);if(!target.rowCount)return respond(res,404,{error:'Employee not found'});
 if(target.rows[0].role==='SUPERADMIN'&&req.user.role!=='SUPERADMIN')return respond(res,403,{error:'Only Super Admin can change this user'});
 const {rows}=await query('UPDATE users SET status=$1,updated_at=now() WHERE id=$2 RETURNING id,full_name,status',[status,req.params.id]);await audit(req.user.id,'CHANGE_USER_STATUS','users',req.params.id,{status});res.json({user:rows[0]});
}));
app.patch(`${api}/management/employees/:id/role`,permissions('SUPERADMIN'),route(async(req,res)=>{
 const role=str(req.body.role,20).toUpperCase();if(!['EMPLOYEE',...managementRoles].includes(role))return respond(res,400,{error:'Invalid role'});
 if(req.params.id===req.user.id)return respond(res,400,{error:'Cannot change your own role'});
 const {rows}=await query('UPDATE users SET role=$1,updated_at=now() WHERE id=$2 RETURNING id,full_name,role',[role,req.params.id]);if(!rows.length)return respond(res,404,{error:'Employee not found'});
 await audit(req.user.id,'CHANGE_USER_ROLE','users',req.params.id,{role});res.json({user:rows[0]});
}));
// OpenStreetMap/Photon geocoding: suggestions are approximate and OPTIONAL.
// The app must confirm a manual GPS pin before saving any attendance site.
// This endpoint is not a Google Cloud / billing integration.
const placeSearchLimiter=rateLimit({windowMs:15*60*1000,limit:45,standardHeaders:'draft-7',legacyHeaders:false});
app.get(`${api}/management/places/search`,placeSearchLimiter,route(async(req,res)=>{
 const q=str(req.query.q,121),city=str(req.query.city,91);
 if(q.length<3||q.length>120)return respond(res,400,{error:'Enter 3–120 characters'});
 const hasFocus=req.query.near_lat!==undefined||req.query.near_lon!==undefined;
 if(hasFocus&&(req.query.near_lat===undefined||req.query.near_lon===undefined))return respond(res,400,{error:'Both near_lat and near_lon are required'});
 const focus=hasFocus?{latitude:req.query.near_lat,longitude:req.query.near_lon,radiusKm:30}:null;
 // The selected city coordinates take priority. Without them, append city text as a hint.
 const textQuery=focus||!city||q.toLowerCase().includes(city.toLowerCase())?q:`${q}, ${city}`;
 const items=await searchPlaces(textQuery,{focus});
 res.set('Cache-Control','private, no-store');res.json({items,provider:'OpenStreetMap / Photon',approximate:true});
}));
app.get(`${api}/management/sites`,route(async(req,res)=>{const {rows}=await query('SELECT * FROM sites ORDER BY created_at DESC LIMIT 500');res.json({items:rows});}));
app.post(`${api}/management/sites`,route(async(req,res)=>{
 const code=str(req.body.code,40).toUpperCase(),name=str(req.body.name,150),address=str(req.body.address,400),city=str(req.body.city,100);
 const latitude=Number(req.body.latitude),longitude=Number(req.body.longitude),radius=Number(req.body.radius_m||200);
 if(!code||!name||!address||!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180||!Number.isFinite(radius)||radius<25||radius>5000)return respond(res,400,{error:'Site code, name, address, valid GPS latitude/longitude and radius (25-5000m) are required'});
 const id=rid();const {rows}=await query(`INSERT INTO sites(id,code,name,address,city,latitude,longitude,radius_m,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[id,code,name,address,city,latitude,longitude,Math.round(radius),req.user.id]);
 await audit(req.user.id,'CREATE_SITE','sites',id);res.status(201).json({site:rows[0]});
}));
// Site owners can adjust the radius without moving the verified site pin.
app.patch(`${api}/management/sites/:id`,route(async(req,res)=>{
 if(!uuid(req.params.id))return respond(res,400,{error:'Invalid site'});
 const r=Number(req.body.radius_m);
 if(!Number.isInteger(r)||r<25||r>5000)return respond(res,400,{error:'Radius must be an integer from 25 to 5000 metres'});
 const {rows}=await query('UPDATE sites SET radius_m=$1 WHERE id=$2 RETURNING *',[r,req.params.id]);
 if(!rows.length)return respond(res,404,{error:'Site not found'});
 await audit(req.user.id,'CHANGE_SITE_RADIUS','sites',req.params.id,{radius_m:r});
 res.json({site:rows[0]});
}));
app.get(`${api}/management/projects`,route(async(req,res)=>{const {rows}=await query('SELECT p.*,s.name site_name FROM projects p LEFT JOIN sites s ON s.id=p.site_id ORDER BY p.created_at DESC');res.json({items:rows});}));
app.post(`${api}/management/projects`,route(async(req,res)=>{
 const name=str(req.body.name,150),code=str(req.body.code,40).toUpperCase(),description=str(req.body.description,800),siteId=req.body.site_id||null;
 if(!name||!code||(siteId&&!uuid(siteId)))return respond(res,400,{error:'Project name and code are required'});
 const id=rid(),{rows}=await query('INSERT INTO projects(id,name,code,description,site_id,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[id,name,code,description,siteId,req.user.id]);await audit(req.user.id,'CREATE_PROJECT','projects',id);res.status(201).json({project:rows[0]});
}));
app.get(`${api}/management/project-members`,route(async(req,res)=>{
 const {rows}=await query(`SELECT pe.project_id,pe.user_id,pe.created_at,u.full_name,u.employee_code,u.status FROM project_employees pe JOIN users u ON u.id=pe.user_id ORDER BY pe.created_at DESC LIMIT 2500`);
 res.json({items:rows});
}));
app.post(`${api}/management/projects/:id/assign`,route(async(req,res)=>{
 if(!uuid(req.params.id)||!uuid(req.body.employee_id))return respond(res,400,{error:'Select a valid project and employee'});
 const client=await pool.connect();
 try{
   await client.query('BEGIN');
   const project=await client.query('SELECT id,site_id FROM projects WHERE id=$1 AND active=true',[req.params.id]);
   if(!project.rowCount){await client.query('ROLLBACK');return respond(res,404,{error:'Active project not found'});}
   const employee=await client.query("SELECT id FROM users WHERE id=$1 AND status='ACTIVE'",[req.body.employee_id]);
   if(!employee.rowCount){await client.query('ROLLBACK');return respond(res,400,{error:'Employee must be active'});}
   const assigned=await client.query(`INSERT INTO project_employees(project_id,user_id,assigned_by) VALUES($1,$2,$3) ON CONFLICT(project_id,user_id) DO NOTHING`,[req.params.id,req.body.employee_id,req.user.id]);
   await client.query(`INSERT INTO audit_logs(id,actor_id,action,entity,entity_id,details) VALUES($1,$2,$3,$4,$5,$6)`,[rid(),req.user.id,'ASSIGN_PROJECT','project_employees',req.params.id,JSON.stringify({employee_id:req.body.employee_id})]);
   await client.query('COMMIT');res.json({ok:true,created:assigned.rowCount>0});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));
app.get(`${api}/management/tasks`,route(async(req,res)=>{
 const projectId=req.query.project_id;
 if(projectId && !uuid(projectId))return respond(res,400,{error:'Invalid project filter'});
 const {rows}=await query(`SELECT t.*,u.full_name employee_name,s.name site_name,p.name project_name,manager.full_name assigned_by_name FROM tasks t JOIN users u ON u.id=t.assigned_to JOIN users manager ON manager.id=t.assigned_by LEFT JOIN sites s ON s.id=t.site_id LEFT JOIN projects p ON p.id=t.project_id WHERE ($1::uuid IS NULL OR t.project_id=$1) ORDER BY t.created_at DESC LIMIT 500`,[projectId||null]);res.json({items:rows});
}));
// Task assignment is direct for ANY active employee: project membership is added
// automatically in the same transaction. Site access does not depend on teams.
app.post(`${api}/management/tasks`,route(async(req,res)=>{
 const title=str(req.body.title,200),description=str(req.body.description,1500),assignedTo=req.body.assigned_to,projectId=req.body.project_id;
 const priority=str(req.body.priority||'MEDIUM',20).toUpperCase(),due=dateOnly(req.body.due_date);
 if(!title||!uuid(assignedTo)||!uuid(projectId)||!['LOW','MEDIUM','HIGH'].includes(priority))return respond(res,400,{error:'Select an active employee, project and task title'});
 if(req.body.due_date && !due)return respond(res,400,{error:'Due date must be YYYY-MM-DD'});
 const result=await assignTaskToActiveEmployee({pool,projectId,employeeId:assignedTo,managerId:req.user.id,title,description,priority,dueDate:due,newId:rid});
 // Task is committed. Send to registered devices before returning success.
 // Failed push delivery must never undo successful task assignment.
 try {
  const push=await sendTaskPush({userId:assignedTo,title,taskId:result.task.id});
  if(!push.registered_devices)console.info('Task notification saved; employee has no registered push device.');
 }catch(e){console.warn('Task saved but Expo push attempt failed:',e.message);}
 res.status(201).json(result);
}));
// Authorized management can open an employee's complete recent task history.
// This does not grant task access to other employees in the mobile app.
app.get(`${api}/management/employees/:id/tasks`,route(async(req,res)=>{
 if(!uuid(req.params.id))return respond(res,400,{error:'Invalid employee ID'});
 const employee=await query('SELECT id,full_name,employee_code,department,designation,status FROM users WHERE id=$1',[req.params.id]);
 if(!employee.rowCount)return respond(res,404,{error:'Employee not found'});
 const {rows}=await query(`SELECT t.*,p.name project_name,s.name site_name,
    manager.full_name assigned_by_name,
    COALESCE((SELECT json_agg(json_build_object('status',e.status,'note',e.note,'at',e.created_at,'by',actor.full_name) ORDER BY e.created_at)
       FROM task_events e JOIN users actor ON actor.id=e.actor_id WHERE e.task_id=t.id),'[]'::json) AS events
    FROM tasks t LEFT JOIN projects p ON p.id=t.project_id
    LEFT JOIN sites s ON s.id=t.site_id JOIN users manager ON manager.id=t.assigned_by
    WHERE t.assigned_to=$1 ORDER BY t.created_at DESC LIMIT 300`,[req.params.id]);
 res.set('Cache-Control','private, no-store');
 res.json({employee:employee.rows[0],items:rows,total:rows.length,limit:300});
}));
app.get(`${api}/management/reports/attendance`,route(async(req,res)=>{
 const range=reportRange(str(req.query.from,10),str(req.query.to,10),req.query.employee_id||null);
 const items=await attendanceRows(query,range);
 res.set('Cache-Control','private, no-store');res.json({items,period:{from:range.from,to:range.to},total:items.length});
}));
app.post(`${api}/management/reports/attendance/export-ticket`,route(async(req,res)=>{
 const range=reportRange(str(req.body.from,10),str(req.body.to,10),req.body.employee_id||null);
 const token=crypto.randomBytes(32).toString('hex');
 const hash=crypto.createHash('sha256').update(token).digest('hex');
 await query("DELETE FROM report_download_tickets WHERE expires_at < now() - interval '1 day'");
 await query(`INSERT INTO report_download_tickets(token_hash,requested_by,from_date,to_date,employee_id,expires_at)
 VALUES($1,$2,$3,$4,$5,now()+interval '90 seconds')`,[hash,req.user.id,range.from,range.to,range.employeeId]);
 // Use server-rendered URL (not a hardcoded localhost) behind Render's HTTPS proxy.
 const origin=`${req.protocol}://${req.get('host')}`;
 res.set('Cache-Control','no-store');res.json({url:`${origin}${api}/reports/attendance/download?ticket=${token}`,expires_in_seconds:90});
}));
app.get(`${api}/management/attendance`,route(async(req,res)=>{const {rows}=await query(`SELECT a.*,u.full_name employee_name,u.employee_code,s.name site_name FROM attendance a JOIN users u ON u.id=a.employee_id LEFT JOIN sites s ON s.id=a.site_id ORDER BY a.check_in_at DESC LIMIT 150`);res.json({items:rows});}));
app.patch(`${api}/management/attendance/:id/review`,route(async(req,res)=>{
 if(!uuid(req.params.id))return respond(res,400,{error:'Invalid attendance ID'});
 const status=str(req.body.review_status,20).toUpperCase();
 if(!['APPROVED','REJECTED'].includes(status))return respond(res,400,{error:'Review must be APPROVED or REJECTED'});
 const {rows}=await query(`UPDATE attendance SET review_status=$1,reviewed_by=$2,reviewed_at=now()
 WHERE id=$3 AND review_status='PENDING' RETURNING *`,[status,req.user.id,req.params.id]);
 if(!rows.length)return respond(res,409,{error:'Attendance not found or already reviewed'});
 await audit(req.user.id,'REVIEW_OFFSITE_ATTENDANCE','attendance',req.params.id,{review_status:status});
 res.json({attendance:rows[0]});
}));
app.use((req,res)=>res.status(404).json({error:'Route not found'}));
app.use((err,req,res,_next)=>{
 if(err.code==='23505')return respond(res,409,{error:'This code, email, department, designation, or attendance record already exists'});
 if(err.code==='23503')return respond(res,400,{error:'Referenced employee, site or project not found'});
 if(err.code==='22P02')return respond(res,400,{error:'Invalid identifier supplied'});
 console.error('API error:',err.message);
 respond(res,err.status||500,{error:err.status?err.message:'Request failed. Check backend logs.'});
});
const server=app.listen(port,'0.0.0.0',()=>console.log(`Thetavega Site Visit API: http://localhost:${port}/api/v1/health`));
export {app,server};
