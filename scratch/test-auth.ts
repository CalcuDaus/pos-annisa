import { supabase } from '../server/src/config/supabase';

async function testAuthAdmin() {
  const { data, error } = await supabase.auth.admin.listUsers();
  console.log('List users via auth admin:', data?.users?.length, error);
  if (data?.users) {
    console.log('Users:', data.users.map(u => ({ id: u.id, email: u.email, metadata: u.user_metadata })));
  }
}

testAuthAdmin();
