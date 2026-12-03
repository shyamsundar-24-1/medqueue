import './setup-dom';
import assert from 'node:assert/strict';
import React, { useState } from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { sortQueueAppointments } from '../src/utils/queueOrder';
import { findAvailabilityRuleConflict } from '../src/utils/ruleConflict';
import {
  DoctorRegistrationExtras,
  QualificationDraft,
  resolveSubmittedQualifications,
} from '../src/components/domain/DoctorRegistrationExtras';
import { ToastProvider, useFeedbackToast } from '../src/components/ui/Toast';
import { DoctorProfilePage } from '../src/pages/public/DoctorProfilePage';
import { ReceptionistDashboard } from '../src/pages/receptionist/ReceptionistDashboard';
import { RoleProvider } from '../src/app/RoleContext';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  cleanup();
  try {
    await fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`✗ ${name}`);
    console.error(err);
  }
}

async function main() {
  console.log('=== CARECONNECT OFFLINE UNIT & SMOKE TESTS ===\n');

  // 1. Unit Test: Priority + OPD Queue Ordering (30-min slot window + priority)
  await runTest('1. Queue order puts in_consultation first, Priority before Regular in same slot window, prevents far-future jump', () => {
    const ordered = sortQueueAppointments([
      {
        id: 'reg-1',
        appointment_status: 'checked_in',
        tier: 'regular',
        scheduled_start_utc: '2026-12-03T04:30:00Z',
        token_number: 'REG-001',
      },
      {
        id: 'conf-1',
        appointment_status: 'confirmed',
        tier: 'priority_reserved',
        scheduled_start_utc: '2026-12-03T04:00:00Z',
        token_number: 'PRIO-001',
      },
      {
        id: 'prio-same-win',
        appointment_status: 'checked_in',
        tier: 'priority_reserved',
        scheduled_start_utc: '2026-12-03T04:30:00Z',
        token_number: 'PRIO-002',
      },
      {
        id: 'prio-later-win',
        appointment_status: 'checked_in',
        tier: 'priority_reserved',
        scheduled_start_utc: '2026-12-03T06:30:00Z',
        token_number: 'PRIO-003',
      },
      {
        id: 'active',
        appointment_status: 'in_consultation',
        tier: 'regular',
        scheduled_start_utc: '2026-12-03T04:15:00Z',
        token_number: 'REG-000',
      },
    ]);
    assert.deepEqual(
      ordered.map((a: any) => a.id),
      ['active', 'prio-same-win', 'reg-1', 'prio-later-win', 'conf-1']
    );
  });

  // 2. Unit Test: Cross-Clinic Conflict Detection
  await runTest('2. Blocks overlapping rules across different clinics and names conflicting clinic', () => {
    const conflict = findAvailabilityRuleConflict(
      [
        {
          clinic_id: 'clinic-umesh',
          day_of_week: 2,
          start_time: '10:00',
          end_time: '13:00',
          tier: 'regular',
          is_active: true,
        },
      ],
      {
        clinic_id: 'clinic-ankit',
        day_of_week: 2,
        start_time: '11:00',
        end_time: '14:00',
        tier: 'regular',
      },
      (id) => (id === 'clinic-umesh' ? 'Umesh Clinic' : 'Ankit Clinic')
    );

    assert.ok(conflict);
    assert.match(conflict, /Umesh Clinic/);
    assert.match(conflict, /Tuesday/);
  });

  // 3. Unit Test: Parallel Regular + Priority in Same Clinic
  await runTest('3. Allows Regular + Priority in same window at same clinic, blocks duplicate Regular', () => {
    const existing = [
      {
        clinic_id: 'clinic-umesh',
        day_of_week: 1,
        start_time: '10:00',
        end_time: '13:00',
        tier: 'regular',
        is_active: true,
      },
    ];

    const parallelPriority = findAvailabilityRuleConflict(
      existing,
      {
        clinic_id: 'clinic-umesh',
        day_of_week: 1,
        start_time: '10:00',
        end_time: '13:00',
        tier: 'priority_reserved',
      },
      () => 'Umesh Clinic'
    );
    assert.equal(parallelPriority, null);

    const duplicateRegular = findAvailabilityRuleConflict(
      existing,
      {
        clinic_id: 'clinic-umesh',
        day_of_week: 1,
        start_time: '12:00',
        end_time: '14:00',
        tier: 'regular',
      },
      () => 'Umesh Clinic'
    );
    assert.ok(duplicateRegular);
    assert.match(duplicateRegular, /overlaps with your existing Regular rule/);
  });

  // 4. Unit Test: Qualification Submission Helper
  await runTest('4. Captures both added qualifications and unsaved inline degree fields on submit', () => {
    const added: QualificationDraft[] = [
      { degreeName: 'MBBS', institution: 'MGM Medical College', passingYear: 2012 },
    ];
    const submitted = resolveSubmittedQualifications(added, 'MD (Medicine)', 'AIIMS Delhi', 2016);
    assert.equal(submitted.length, 2);
    assert.equal(submitted[1].degreeName, 'MD (Medicine)');
  });

  // 5. Component Smoke Test: DoctorRegistrationExtras
  await runTest('5. DoctorRegistrationExtras keeps Primary and Secondary independent and shows Primary badge', () => {
    const Wrapper = () => {
      const [primaryId, setPrimaryId] = useState('');
      const [extraIds, setExtraIds] = useState<string[]>([]);
      const [quals, setQuals] = useState<QualificationDraft[]>([]);
      const [degName, setDegName] = useState('');
      const [degInst, setDegInst] = useState('');
      const [degYear, setDegYear] = useState(2018);
      const [sun, setSun] = useState(false);
      const [aft, setAft] = useState(false);
      const [avatar, setAvatar] = useState('');

      return (
        <DoctorRegistrationExtras
          allSpecialties={[
            { id: 's1', name: 'Cardiologist', slug: 'cardiology', description: null, icon_name: null },
            { id: 's2', name: 'Dentist', slug: 'dentistry', description: null, icon_name: null },
            { id: 's3', name: 'General Physician', slug: 'general-medicine', description: null, icon_name: null },
          ]}
          primarySpecialtyId={primaryId}
          onPrimarySpecialtyChange={setPrimaryId}
          extraSpecialtyIds={extraIds}
          onExtraSpecialtyIdsChange={setExtraIds}
          qualifications={quals}
          onQualificationsChange={setQuals}
          degName={degName}
          onDegNameChange={setDegName}
          degInst={degInst}
          onDegInstChange={setDegInst}
          degYear={degYear}
          onDegYearChange={setDegYear}
          offersSunday={sun}
          onOffersSundayChange={setSun}
          offersAfterHours={aft}
          onOffersAfterHoursChange={setAft}
          avatarUrl={avatar}
          onAvatarUrlChange={setAvatar}
        />
      );
    };

    render(<Wrapper />);
    const selects = screen.getAllByRole('combobox') as HTMLSelectElement[];
    const primarySelect = selects[0];
    const secondarySelect = selects[1];

    fireEvent.change(primarySelect, { target: { value: 's1' } });
    assert.equal(secondarySelect.value, '');

    const addButtons = screen.getAllByRole('button', { name: /add/i });
    fireEvent.click(addButtons[0]);

    assert.ok(screen.getByText('Primary'));
    const sundayBox = screen.getByLabelText(/Offers Sunday Care/i) as HTMLInputElement;
    assert.equal(sundayBox.checked, false);
    fireEvent.click(sundayBox);
    assert.equal(sundayBox.checked, true);
  });

  // 6. Component Smoke Test: ToastProvider Popup
  await runTest('6. ToastProvider displays floating alert popup and dismisses cleanly', () => {
    const Demo = () => {
      const setFeedback = useFeedbackToast();
      return (
        <button
          type="button"
          onClick={() => setFeedback({ type: 'error', text: 'Overlaps with Umesh Clinic' })}
        >
          Trigger Error
        </button>
      );
    };

    render(
      <ToastProvider>
        <Demo />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Error' }));
    const alertBox = screen.getByRole('alert');
    assert.match(alertBox.textContent || '', /Overlaps with Umesh Clinic/);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    assert.equal(screen.queryByRole('alert'), null);
  });

  // 7. Component Smoke Test: Public DoctorProfilePage exact tier fees & primary+secondary specialties
  await runTest('7. Public DoctorProfilePage renders primary + secondary specialties and exact tier pricing', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/rest/v1/practitioners')) {
        return new Response(
          JSON.stringify({
            id: 'd1',
            user_id: 'u1',
            title: 'Dr.',
            registration_number: 'MP-12345',
            registration_council: 'MPMC',
            registration_year: 2015,
            experience_years: 8,
            bio: 'Consultant specialist.',
            consultation_duration_minutes: 15,
            regular_fee_paise: 50000,
            priority_fee_paise: 90000,
            offers_sunday: true,
            offers_after_hours: true,
            is_verified: true,
            profiles: { first_name: 'Umesh', last_name: 'Verma', avatar_url: '', city: 'Indore', state: 'MP' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/practitioner_specialties')) {
        return new Response(
          JSON.stringify([
            { is_primary: false, specialties: { id: 'sp2', name: 'General Physician', slug: 'general-medicine' } },
            { is_primary: true, specialties: { id: 'sp1', name: 'Cardiologist', slug: 'cardiology' } },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/qualifications')) {
        return new Response(
          JSON.stringify([{ id: 'q1', degree_name: 'MBBS, MD', institution: 'MGM Indore', passing_year: 2014 }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/practitioner_clinics')) {
        return new Response(
          JSON.stringify([
            {
              regular_capacity_per_day: 20,
              priority_capacity_per_day: 5,
              clinics: {
                id: 'c1',
                name: 'Umesh Clinic',
                slug: 'umesh-clinic',
                locality: 'Vijay Nagar',
                address_line1: '12 Main Rd',
                city: 'Indore',
                phone: '9876543210',
                open_sunday: true,
                open_after_hours: true,
                is_verified: true,
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/appointment_slots')) {
        return new Response(
          JSON.stringify([
            { id: 'sl1', slot_start_utc: '2026-12-03T04:30:00Z', slot_end_utc: '2026-12-03T04:45:00Z', tier: 'regular', status: 'available', clinic_id: 'c1' },
            { id: 'sl2', slot_start_utc: '2026-12-03T04:45:00Z', slot_end_utc: '2026-12-03T05:00:00Z', tier: 'priority_reserved', status: 'available', clinic_id: 'c1' },
            { id: 'sl3', slot_start_utc: '2026-12-03T05:00:00Z', slot_end_utc: '2026-12-03T05:15:00Z', tier: 'sunday_holiday', status: 'available', clinic_id: 'c1' },
            { id: 'sl4', slot_start_utc: '2026-12-03T14:30:00Z', slot_end_utc: '2026-12-03T14:45:00Z', tier: 'after_hours', status: 'available', clinic_id: 'c1' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    try {
      render(<DoctorProfilePage doctorId="d1" onBack={() => {}} onBookSlot={() => {}} />);

      await waitFor(() => {
        assert.ok(screen.getByText('Cardiologist'));
      });
      assert.ok(screen.getByText('General Physician'));
      assert.ok(screen.getByText(/MBBS, MD/));
      assert.ok(screen.getAllByText('₹500').length >= 1);
      assert.ok(screen.getAllByText('₹900').length >= 1);
      assert.ok(screen.getAllByText('₹700').length >= 1);
      assert.ok(screen.getAllByText('₹800').length >= 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  // 8. Component Smoke Test: Unauthenticated / unapproved ReceptionistWorkspace renders safely
  await runTest('8. ReceptionistDashboard renders safe guest/unlinked guard without crashing', async () => {
    render(
      <RoleProvider>
        <ToastProvider>
          <ReceptionistDashboard section="queue" />
        </ToastProvider>
      </RoleProvider>
    );

    await waitFor(() => {
      assert.ok(screen.getByText(/No Clinic Linked/i));
    });
  });

  console.log(`\n=== TEST SUMMARY: ${passed} passed, ${failed} failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
