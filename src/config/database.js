import pg from 'pg';

let pool;
export function getPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;
  if (!pool) pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 3000 });
  return pool;
}
