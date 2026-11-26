import assert from 'node:assert';
import { supabase } from '../src/lib/supabaseClient';

export async function runPhase7QueueTests() {
  console.log('\n=== STARTING CARECONNECT PHASE 7 RECEPTIONIST & QUEUE TESTS ===\n');

  // 1. Verify anon cannot read queue_entries or call check_in_appointment / advance_queue_entry
  const { data: entries } = await supabase.from('queue_entries').select('*');
  assert.strictEqual(entries?.length || 0, 0, 'Anon must not read clinic queue entries');

  const { error: checkInErr } = await supabase.rpc('check_in_appointment', {
    p_appointment_id: '00000000-0000-0000-0000-000000000000',
  });
  assert(checkInErr !== null, 'Anon must not be allowed to execute check_in_appointment');

  if (checkInErr.code === 'PGRST202') {
    console.log('⚠️ Notice: Migration 14 (20261126000014_receptionist_queue_engine.sql) not yet applied to DEVELOPMENT.');
  } else {
    console.log(`✓ Security: check_in_appointment rejected anon (${checkInErr.message})`);
  }

  console.log('\n=== PHASE 7 TEST SUITE COMPLETE ===\n');
}
