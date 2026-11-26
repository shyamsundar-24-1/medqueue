import { searchDoctorsFromDatabase, fetchDoctorDetailById } from '../src/services/marketplaceService';
import { runPhase4BookingTests } from './phase4-booking.test';
import { runPhase5PaymentTests } from './phase5-payments.test';
import { runPhase6ProviderTests } from './phase6-provider.test';
import { runPhase7QueueTests } from './phase7-queue.test';
import { runPhase8AdminTests } from './phase8-admin.test';
import { runPhase9SchedulingTests } from './phase9-scheduling.test';
import assert from 'node:assert';

async function runTests() {
  console.log('=== STARTING CARECONNECT MARKETPLACE INTEGRATION TESTS ===\n');

  // Test 1: Verified doctors only
  const res1 = await searchDoctorsFromDatabase({ page: 1, pageSize: 10 });
  assert(res1.data.length > 0, 'Should return doctors');
  res1.data.forEach(doc => {
    assert.strictEqual(doc.is_verified, true, 'All returned doctors must be verified');
    assert(doc.registration_number, 'Must have valid medical registration number');
  });
  console.log('✓ Test 1: Only verified doctors appear in marketplace search');

  // Test 2: Search by doctor name
  const res2 = await searchDoctorsFromDatabase({ searchQuery: 'sharma' });
  assert(res2.data.length > 0, 'Should find Dr. Sharma');
  assert(res2.data[0].last_name.toLowerCase().includes('sharma'), 'Match should contain sharma');
  console.log('✓ Test 2: Doctor search by name works with case-insensitivity');

  // Test 3: Specialty filter
  const res3 = await searchDoctorsFromDatabase({ specialtySlug: 'cardiology' });
  assert(res3.data.length > 0, 'Should find cardiologists');
  const allCardio = res3.data.every(d => d.specialties.some(s => s.slug.includes('cardio')));
  assert(allCardio, 'All results must match cardiology');
  console.log('✓ Test 3: Specialty filter (Cardiology) works');

  // Test 4: Locality filter
  const res4 = await searchDoctorsFromDatabase({ locality: 'Vijay Nagar' });
  assert(res4.data.length > 0, 'Should find doctors in Vijay Nagar');
  const allVijayNagar = res4.data.every(d => d.clinics.some(c => c.locality.toLowerCase().includes('vijay nagar')));
  assert(allVijayNagar, 'All results must practice in Vijay Nagar');
  console.log('✓ Test 4: Location filter works for Indore localities');

  // Test 5: Sunday availability
  const res5 = await searchDoctorsFromDatabase({ availableSunday: true });
  assert(res5.data.length > 0, 'Should find Sunday doctors');
  res5.data.forEach(d => {
    assert.strictEqual(d.offers_sunday, true, 'Must explicitly publish Sunday availability');
  });
  console.log('✓ Test 5: Sunday availability is shown only when explicitly published');

  // Test 6: Separate Regular vs. Priority capacity pools
  const res6 = await searchDoctorsFromDatabase({});
  const doc = res6.data[0];
  assert(doc.regular_fee_paise > 0, 'Regular fee must be positive integer paise');
  assert(doc.priority_fee_paise > doc.regular_fee_paise, 'Priority fee must reflect separate reserved tier');
  assert(doc.clinics[0].regular_capacity > doc.clinics[0].priority_capacity, 'Priority capacity must be capped separately');
  console.log('✓ Test 6: Regular and priority availability remain strictly separate');

  // Test 7: Doctor profile details & slots
  const detail = await fetchDoctorDetailById('d1111111-1111-1111-1111-111111111111');
  assert(detail !== null, 'Should fetch doctor detail');
  assert(detail.doctor.is_verified === true, 'Detail must be verified');
  assert(detail.doctor.clinics.length > 0, 'Must have clinic locations');
  assert(detail.upcomingSlots.length > 0, 'Must have upcoming bookable slots');
  console.log('✓ Test 7: Doctor profiles show correct database information & slots');

  console.log('\n=== ALL 7 MARKETPLACE INTEGRATION TESTS PASSED ===');

  await runPhase4BookingTests();
  await runPhase5PaymentTests();
  await runPhase6ProviderTests();
  await runPhase7QueueTests();
  await runPhase8AdminTests();
  await runPhase9SchedulingTests();
}

runTests().catch(err => {
  console.error('Test failure:', err);
  process.exit(1);
});
