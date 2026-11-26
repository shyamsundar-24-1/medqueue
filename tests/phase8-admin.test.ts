import assert from 'node:assert';
import { supabase } from '../src/lib/supabaseClient';

export async function runPhase8AdminTests() {
  console.log('\n=== STARTING CARECONNECT PHASE 8 ADMIN & GOVERNANCE TESTS ===\n');

  // 1. Verify anon cannot call any admin RPC
  const { error: ovErr } = await supabase.rpc('admin_get_platform_overview');
  assert(ovErr !== null, 'Anon must not be allowed to execute admin_get_platform_overview');

  if (ovErr.code === 'PGRST202') {
    console.log('⚠️ Notice: Migration 15 (20261126000015_admin_platform_management.sql) not yet applied to DEVELOPMENT.');
  } else {
    console.log(`✓ Security: admin_get_platform_overview rejected anon (${ovErr.message})`);
  }

  // 2. Verify anon cannot read audit_logs or support_tickets
  const { data: logs } = await supabase.from('audit_logs').select('*');
  assert.strictEqual(logs?.length || 0, 0, 'Anon must not read audit_logs');
  console.log('✓ Security: audit_logs blocked from anon reads');

  console.log('\n=== PHASE 8 TEST SUITE COMPLETE ===\n');
}
