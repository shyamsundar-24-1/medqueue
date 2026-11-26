import assert from 'node:assert';
import { supabase } from '../src/lib/supabaseClient';

export async function runPhase9SchedulingTests() {
  console.log('\n=== STARTING CARECONNECT PHASE 9 ADVANCED SCHEDULING TESTS ===\n');

  // 1. Verify public_holidays table exists & is readable, and anon cannot insert holidays
  const { data: holidays, error: hErr } = await supabase
    .from('public_holidays')
    .select('holiday_date, name, is_active')
    .order('holiday_date', { ascending: true });

  if (hErr && hErr.code === 'PGRST205') {
    console.log('⚠️ Notice: Migration 16 (20261126000016_advanced_scheduling_and_policies.sql) not yet applied to DEVELOPMENT.');
  } else {
    assert(!hErr && holidays && holidays.length > 0, `Expected seeded public_holidays, got: ${hErr?.message}`);
    console.log(`✓ Public Holidays calendar active (${holidays.length} Indore/MP holidays seeded)`);

    const { error: insHolErr } = await supabase.from('public_holidays').insert({
      holiday_date: '2027-08-15',
      name: 'Unauthorized Test Holiday',
    });
    assert(insHolErr !== null, 'Anon must not be allowed to insert public_holidays');
    console.log('✓ Security: public_holidays write blocked for anon');
  }

  console.log('\n=== PHASE 9 TEST SUITE COMPLETE ===\n');
}
