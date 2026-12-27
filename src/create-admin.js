import 'dotenv/config';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {pool} from './db.js';
const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL||'').trim().toLowerCase();
const password = String(process.env.BOOTSTRAP_ADMIN_PASSWORD||'');
const name=String(process.env.BOOTSTRAP_ADMIN_NAME||'Site Visit Super Admin').trim();
if(!email.includes('@')||password.length<12||/REPLACE|YOUR_PASSWORD/i.test(password)){
  console.error('Set BOOTSTRAP_ADMIN_EMAIL and a strong BOOTSTRAP_ADMIN_PASSWORD (12+ characters) in .env');process.exit(1);
}
try{
 const existing=await pool.query('SELECT id FROM users WHERE lower(email)=$1',[email]);
 if(existing.rowCount){console.error('Account already exists; refusing to overwrite password/role.');process.exitCode=1;}
 else {await pool.query(`INSERT INTO users(id,employee_code,full_name,email,phone,role,status,password_hash)
 VALUES($1,$2,$3,$4,$5,'SUPERADMIN','ACTIVE',$6)`,[crypto.randomUUID(),'TV-ADMIN-001',name,email,'NOT_SET',await bcrypt.hash(password,12)]);
 console.log('Super Admin created:',email);}
}catch(e){console.error(e.message);process.exitCode=1;}finally{await pool.end();}
