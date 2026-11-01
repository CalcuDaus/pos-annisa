import fs from 'node:fs';

const envContent = fs.readFileSync('.env', 'utf-8');
const keyMatch = envContent.match(/SUPABASE_SERVICE_ROLE_KEY=(.*)/);
const serviceKey = keyMatch ? keyMatch[1].trim() : '';
const urlMatch = envContent.match(/SUPABASE_URL=(.*)/);
const supabaseUrl = urlMatch ? urlMatch[1].trim() : '';

async function inspectSchema() {
  const res = await fetch(`${supabaseUrl}/rest/v1/`, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`
    }
  });
  const json = await res.json();
  console.log('Tables in PostgREST:', Object.keys(json.definitions || {}));
}

inspectSchema();
