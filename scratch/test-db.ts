import fs from 'node:fs';
import { SQL } from 'bun';

const envContent = fs.readFileSync('.env', 'utf-8');
const passMatch = envContent.match(/DATABASE_PASSWORD=(.*)/);
const dbPass = passMatch ? passMatch[1].trim() : '';
const projectRef = 'ujggsialuyogqmwifbfe';

async function testConn() {
  try {
    const connStr = `postgresql://postgres:${encodeURIComponent(dbPass)}@db.${projectRef}.supabase.co:5432/postgres`;
    const sql = new SQL(connStr);
    const res = await sql`SELECT 1 as connected`;
    console.log('Connected directly:', res);
    process.exit(0);
  } catch (e) {
    console.log('Direct 5432 failed:', e.message);
  }

  // Try pooler
  try {
    const connStrPooler = `postgresql://postgres.${projectRef}:${encodeURIComponent(dbPass)}@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`;
    const sqlPooler = new SQL(connStrPooler);
    const res = await sqlPooler`SELECT 1 as connected`;
    console.log('Connected via pooler:', res);
    process.exit(0);
  } catch (e2) {
    console.log('Pooler failed:', e2.message);
  }
}

testConn();
