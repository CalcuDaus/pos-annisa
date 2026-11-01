import dns from 'node:dns/promises';

const regions = [
  'ap-southeast-1',
  'ap-southeast-2',
  'ap-northeast-1',
  'ap-northeast-2',
  'us-east-1',
  'us-east-2',
  'us-west-1',
  'eu-central-1',
  'eu-west-1',
  'eu-west-2'
];

async function checkPoolers() {
  const projectRef = 'ujggsialuyogqmwifbfe';
  for (const reg of regions) {
    const host = `aws-0-${reg}.pooler.supabase.com`;
    try {
      const addresses = await dns.resolve(host);
      console.log(`Resolved ${host}:`, addresses[0]);
    } catch (e) {
      // ignore
    }
  }
}

checkPoolers();
