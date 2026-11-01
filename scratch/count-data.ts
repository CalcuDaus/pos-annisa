import fs from 'node:fs';
import { supabase } from '../server/src/config/supabase';

async function checkCounts() {
  const tables = [
    'sales',
    'sale_items',
    'exchange_transactions',
    'account_transfers',
    'account_mutations',
    'expenses',
    'incomes',
    'debts',
    'deposits',
    'customers',
    'products',
    'inventory_logs',
    'categories',
    'accounts',
    'fee_tiers'
  ];

  console.log('--- TABLE COUNTS ---');
  for (const t of tables) {
    const { count, error } = await supabase.from(t).select('*', { count: 'exact', head: true });
    if (error) {
      console.log(`${t}: Error - ${error.message}`);
    } else {
      console.log(`${t}: ${count} rows`);
    }
  }

  // Also check accounts data
  const { data: accs } = await supabase.from('accounts').select('id, account_name, account_number, balance');
  console.log('\n--- ACCOUNTS ---');
  console.log(accs);
}

checkCounts();
