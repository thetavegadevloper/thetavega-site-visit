import 'dotenv/config';
import pg from 'pg';
if (!process.env.DATABASE_URL) throw new Error('Missing DATABASE_URL in .env');
export const pool = new pg.Pool({connectionString: process.env.DATABASE_URL, max: 10});
export const query = (sql, args=[]) => pool.query(sql,args);
