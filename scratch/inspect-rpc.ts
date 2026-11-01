import fs from 'node:fs';

const envContent = fs.readFileSync('.env', 'utf-8');
const keyMatch = envContent.match(/SUPABASE_SERVICE_ROLE_KEY=(.*)/);
const serviceKey = keyMatch ? keyMatch[1].trim() : '';
const urlMatch = envContent.match(/SUPABASE_URL=(.*)/);
const supabaseUrl = urlMatch ? urlMatch[1].trim() : '';

async function inspectRPC() {
  const res = await fetch(`${supabaseUrl}/rest/v1/`, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`
    }
  });
  const json = await res.json();
  const paths = Object.keys(json.paths || {});
  const rpcPaths = paths.filter(p => p.startsWith('/rpc/'));
  console.log('Available RPC paths:', rpcPaths);
}

inspectRPC();
