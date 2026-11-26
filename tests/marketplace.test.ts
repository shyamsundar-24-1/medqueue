import { test, expect } from 'vitest';
import { searchDoctorsFromDatabase, fetchDoctorDetailById } from '../src/services/marketplaceService';

test('1. Only returns verified doctors with approved verification status', async () => {
  const res = await searchDoctorsFromDatabase({ page: 1, pageSize: 10 });
  expect(res.data.length).toBeGreaterThan(0);
  res.data.forEach(doc => {
    expect(doc.is_verified).toBe(true);
    expect(doc.registration_number).toBeTruthy();
  });
});

test('2. Doctor search by name matches query case-insensitively', async () => {
  const res = await searchDoctorsFromDatabase({ searchQuery: 'sharma' });
  expect(res.data.length).toBeGreaterThan(0);
  expect(res.data[0].last_name.toLowerCase()).toContain('sharma');
});

test('3. Specialty filter filters correctly for cardiology', async () => {
  const res = await searchDoctorsFromDatabase({ specialtySlug: 'cardiology' });
  expect(res.data.length).toBeGreaterThan(0);
  const hasCardio = res.data.every(d => d.specialties.some(s => s.slug.includes('cardio')));
  expect(hasCardio).toBe(true);
});

test('4. Location filters correctly by Indore locality', async () => {
  const res = await searchDoctorsFromDatabase({ locality: 'Vijay Nagar' });
  expect(res.data.length).toBeGreaterThan(0);
  const inVijayNagar = res.data.every(d => d.clinics.some(c => c.locality.toLowerCase().includes('vijay nagar')));
  expect(inVijayNagar).toBe(true);
});

test('5. Sunday availability is only true when explicitly offered', async () => {
  const res = await searchDoctorsFromDatabase({ availableSunday: true });
  expect(res.data.length).toBeGreaterThan(0);
  res.data.forEach(d => {
    expect(d.offers_sunday).toBe(true);
  });
});

test('6. Regular and priority capacity pools remain distinct', async () => {
  const res = await searchDoctorsFromDatabase({});
  const doc = res.data[0];
  expect(doc.regular_fee_paise).toBeGreaterThan(0);
  expect(doc.priority_fee_paise).toBeGreaterThan(doc.regular_fee_paise);
  expect(doc.clinics[0].regular_capacity).toBeGreaterThan(doc.clinics[0].priority_capacity);
});

test('7. Doctor detail retrieval includes structured qualifications and clinics', async () => {
  const detail = await fetchDoctorDetailById('d1111111-1111-1111-1111-111111111111');
  expect(detail).not.toBeNull();
  if (detail) {
    expect(detail.doctor.is_verified).toBe(true);
    expect(detail.doctor.clinics.length).toBeGreaterThan(0);
    expect(detail.upcomingSlots.length).toBeGreaterThan(0);
  }
});
