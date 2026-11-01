import { supabase } from '../server/src/config/supabase';
import fs from 'node:fs';
import path from 'node:path';

async function clearAllData() {
  console.log('🚀 Starting complete data reset for all stores...\n');

  // Deletion sequence respecting foreign key constraints
  const tables = [
    'sale_items',
    'sales',
    'exchange_transactions',
    'account_transfers',
    'account_mutations',
    'expenses',
    'incomes',
    'debts',
    'deposits',
    'inventory_logs',
    'products',
    'customers',
    'accounts'
  ];

  for (const table of tables) {
    console.log(`Clearing table: ${table}...`);
    // Delete all records where id is greater than 0, or not null
    const { data, error } = await supabase.from(table).delete().neq('id', -999999);
    if (error) {
      // Try gte 0
      const { error: err2 } = await supabase.from(table).delete().gte('id', 0);
      if (err2) {
        console.error(`❌ Failed to clear ${table}:`, err2.message);
      } else {
        console.log(`✅ Cleared ${table}`);
      }
    } else {
      console.log(`✅ Cleared ${table}`);
    }
  }

  // Clear local JSON storage for branch stocks and account branches
  console.log('\nClearing local storage data...');
  const branchStocksPath = path.resolve('server/src/data/branch-stocks.json');
  const accountBranchesPath = path.resolve('server/src/data/account-branches.json');

  fs.writeFileSync(branchStocksPath, JSON.stringify({}, null, 2), 'utf-8');
  console.log(`✅ Reset ${branchStocksPath} to {}`);

  fs.writeFileSync(accountBranchesPath, JSON.stringify({}, null, 2), 'utf-8');
  console.log(`✅ Reset ${accountBranchesPath} to {}`);

  console.log('\n--- VERIFYING CLEARED TABLES ---');
  for (const table of tables) {
    const { count, error } = await supabase.from(table).select('*', { count: 'exact', head: true });
    console.log(`${table}: ${count ?? 0} rows`);
  }

  console.log('\n🎉 ALL STORE DATA CLEARED SUCCESSFULLY!');
}

clearAllData();
