import fs from 'node:fs';
import { SQL } from 'bun';

const envContent = fs.readFileSync('.env', 'utf-8');
const passMatch = envContent.match(/DATABASE_PASSWORD=(.*)/);
const dbPass = passMatch ? passMatch[1].trim() : '';
const projectRef = 'ujggsialuyogqmwifbfe';

const regions = [
  'ap-southeast-1',
  'ap-southeast-2',
  'ap-northeast-1',
  'us-east-1',
  'eu-central-1'
];

async function findWorkingPooler() {
  for (const reg of regions) {
    const connStr = `postgresql://postgres.${projectRef}:${encodeURIComponent(dbPass)}@aws-0-${reg}.pooler.supabase.com:6543/postgres`;
    try {
      const sql = new SQL(connStr);
      const res = await sql`SELECT 1 as connected`;
      console.log(`SUCCESS with region ${reg}!`, res);
      return;
    } catch (e) {
      console.log(`Region ${reg} failed:`, e.message);
    }
  }
}

findWorkingPooler();
