-- ==============================================================================
-- CareConnect: Idempotent Test Users Seed Script (All 6 Roles)
-- Run this in Supabase SQL Editor (Development Project ONLY).
-- Password for all 6 accounts: TestUser@123
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  v_patient_id      UUID := 'a1000000-0000-0000-0000-000000000001';
  v_doctor_id       UUID := 'a2000000-0000-0000-0000-000000000002';
  v_clinic_owner_id UUID := 'a3000000-0000-0000-0000-000000000003';
  v_receptionist_id UUID := 'a4000000-0000-0000-0000-000000000004';
  v_admin_id        UUID := 'a5000000-0000-0000-0000-000000000005';
  v_super_admin_id  UUID := 'a6000000-0000-0000-0000-000000000006';
  v_clinic_id       UUID := 'c9000000-0000-0000-0000-000000000001';
  v_practitioner_id UUID := 'd9000000-0000-0000-0000-000000000001';
  v_pw_hash         TEXT := crypt('TestUser@123', gen_salt('bf', 10));
  v_rec             RECORD;
BEGIN
  -- 1. Patient
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'patient@careconnect.test') THEN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) VALUES (
      v_patient_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'patient@careconnect.test', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"first_name":"Aarav","last_name":"Patel","role":"patient","locality":"Vijay Nagar"}',
      now(), now(), '', '', '', '', '', '', '', ''
    );
  ELSE
    SELECT id INTO v_patient_id FROM auth.users WHERE email = 'patient@careconnect.test';
  END IF;

  -- 2. Doctor
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'doctor@careconnect.test') THEN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) VALUES (
      v_doctor_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'doctor@careconnect.test', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"first_name":"Arjun","last_name":"Mehta","role":"doctor"}',
      now(), now(), '', '', '', '', '', '', '', ''
    );
  ELSE
    SELECT id INTO v_doctor_id FROM auth.users WHERE email = 'doctor@careconnect.test';
  END IF;

  -- 3. Clinic Owner
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'clinic@careconnect.test') THEN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) VALUES (
      v_clinic_owner_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'clinic@careconnect.test', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"first_name":"Priya","last_name":"Deshmukh","role":"clinic_owner"}',
      now(), now(), '', '', '', '', '', '', '', ''
    );
  ELSE
    SELECT id INTO v_clinic_owner_id FROM auth.users WHERE email = 'clinic@careconnect.test';
  END IF;

  -- 4. Receptionist
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'receptionist@careconnect.test') THEN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) VALUES (
      v_receptionist_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'receptionist@careconnect.test', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"first_name":"Meena","last_name":"Joshi","role":"patient"}',
      now(), now(), '', '', '', '', '', '', '', ''
    );
  ELSE
    SELECT id INTO v_receptionist_id FROM auth.users WHERE email = 'receptionist@careconnect.test';
  END IF;

  UPDATE public.user_roles
  SET role = 'receptionist', is_primary = true
  WHERE user_id = v_receptionist_id;

  -- 5. Admin
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'admin@careconnect.test') THEN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) VALUES (
      v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'admin@careconnect.test', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"first_name":"Platform","last_name":"Admin","role":"patient"}',
      now(), now(), '', '', '', '', '', '', '', ''
    );
  ELSE
    SELECT id INTO v_admin_id FROM auth.users WHERE email = 'admin@careconnect.test';
  END IF;

  UPDATE public.user_roles
  SET role = 'admin', is_primary = true
  WHERE user_id = v_admin_id;

  -- 5b. Super Admin
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = 'superadmin@careconnect.test') THEN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) VALUES (
      v_super_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'superadmin@careconnect.test', v_pw_hash, now(),
      '{"provider":"email","providers":["email"]}',
      '{"first_name":"Super","last_name":"Admin","role":"patient"}',
      now(), now(), '', '', '', '', '', '', '', ''
    );
  ELSE
    SELECT id INTO v_super_admin_id FROM auth.users WHERE email = 'superadmin@careconnect.test';
  END IF;

  UPDATE public.user_roles
  SET role = 'super_admin', is_primary = true
  WHERE user_id = v_super_admin_id;

  -- Ensure GoTrue-required non-null string columns, password hash & auth.identities exist for all test accounts
  UPDATE auth.users
  SET
    encrypted_password         = v_pw_hash,
    email_confirmed_at         = COALESCE(email_confirmed_at, now()),
    confirmation_token         = COALESCE(confirmation_token, ''),
    recovery_token             = COALESCE(recovery_token, ''),
    email_change_token_new     = COALESCE(email_change_token_new, ''),
    email_change               = COALESCE(email_change, ''),
    email_change_token_current = COALESCE(email_change_token_current, ''),
    phone_change               = COALESCE(phone_change, ''),
    phone_change_token         = COALESCE(phone_change_token, ''),
    reauthentication_token     = COALESCE(reauthentication_token, ''),
    is_sso_user                = COALESCE(is_sso_user, false),
    is_anonymous               = COALESCE(is_anonymous, false)
  WHERE email LIKE '%@careconnect.test';

  FOR v_rec IN
    SELECT id, email FROM auth.users WHERE email LIKE '%@careconnect.test'
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM auth.identities WHERE user_id = v_rec.id AND provider = 'email'
    ) THEN
      INSERT INTO auth.identities (
        id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
      ) VALUES (
        gen_random_uuid(),
        v_rec.id,
        v_rec.id::text,
        jsonb_build_object('sub', v_rec.id::text, 'email', v_rec.email, 'email_verified', true, 'phone_verified', false),
        'email',
        now(),
        now(),
        now()
      );
    END IF;
  END LOOP;

  -- 6. Seed Clinic owned by clinic@careconnect.test
  INSERT INTO public.clinics (
    id, owner_id, name, slug, locality, address_line1, city, state, phone,
    verification_status, is_verified, open_sunday, open_after_hours
  ) VALUES (
    v_clinic_id, v_clinic_owner_id,
    'Sunrise Heart & Multispeciality Clinic',
    'sunrise-heart-multispeciality-indore',
    'Vijay Nagar', 'Scheme 54, Vijay Nagar', 'Indore', 'Madhya Pradesh', '+91 731 400 1122',
    'verified', true, true, true
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.clinic_members (clinic_id, user_id, clinic_role, is_active)
  VALUES
    (v_clinic_id, v_clinic_owner_id, 'owner', true),
    (v_clinic_id, v_receptionist_id, 'receptionist', true)
  ON CONFLICT (clinic_id, user_id) DO UPDATE SET is_active = true;

  -- Also allow receptionist@careconnect.test to manage seeded demo clinics if present
  INSERT INTO public.clinic_members (clinic_id, user_id, clinic_role, is_active)
  SELECT c.id, v_receptionist_id, 'receptionist', true
  FROM public.clinics c
  WHERE c.id IN (
    'c1111111-1111-1111-1111-111111111111',
    'c2222222-2222-2222-2222-222222222222',
    'c3333333-3333-3333-3333-333333333333'
  )
  ON CONFLICT (clinic_id, user_id) DO UPDATE SET is_active = true;

  -- 7. Seed Practitioner for doctor@careconnect.test
  INSERT INTO public.practitioners (
    id, user_id, title, registration_number, registration_council, registration_year,
    experience_years, bio, consultation_duration_minutes,
    regular_fee_paise, priority_fee_paise, offers_sunday, offers_after_hours,
    verification_status, is_verified
  ) VALUES (
    v_practitioner_id, v_doctor_id, 'Dr.', 'MPMC-IND-99011', 'Madhya Pradesh Medical Council', 2014,
    12, 'MBBS, MD, DM (Cardiology) — Senior Consultant Cardiologist in Vijay Nagar, Indore.', 15,
    70000, 120000, true, true,
    'verified', true
  )
  ON CONFLICT (user_id) DO NOTHING;

  SELECT id INTO v_practitioner_id FROM public.practitioners WHERE user_id = v_doctor_id;

  INSERT INTO public.practitioner_clinics (
    practitioner_id, clinic_id, regular_capacity_per_day, priority_capacity_per_day, invitation_status
  ) VALUES (
    v_practitioner_id, v_clinic_id, 12, 3, 'accepted'
  )
  ON CONFLICT (practitioner_id, clinic_id) DO UPDATE SET invitation_status = 'accepted';

  -- 8. Ensure upcoming 7-day sample slots exist for all verified practitioners
  INSERT INTO public.appointment_slots (
    practitioner_id, clinic_id, slot_start_utc, slot_end_utc, tier, status, capacity, booked_count
  )
  SELECT
    pc.practitioner_id,
    pc.clinic_id,
    ((CURRENT_DATE + d.day_offset) + (s.hour_val || ' hours')::INTERVAL + (s.min_val || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    ((CURRENT_DATE + d.day_offset) + (s.hour_val || ' hours')::INTERVAL + ((s.min_val + 15) || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    s.tier_val::appointment_tier_type,
    'available'::slot_status_type,
    1,
    0
  FROM public.practitioner_clinics pc
  JOIN public.practitioners p ON p.id = pc.practitioner_id
  CROSS JOIN (SELECT generate_series(1, 7) AS day_offset) d
  CROSS JOIN (
    VALUES
      (10, 0, 'regular'),
      (10, 30, 'priority_reserved'),
      (19, 30, 'after_hours')
  ) AS s(hour_val, min_val, tier_val)
  WHERE p.is_verified = true
    AND pc.is_active = true
    AND pc.invitation_status = 'accepted'
    AND (s.tier_val <> 'after_hours' OR p.offers_after_hours = true)
    AND NOT EXISTS (
      SELECT 1 FROM public.appointment_slots existing
      WHERE existing.practitioner_id = pc.practitioner_id
        AND existing.clinic_id = pc.clinic_id
        AND existing.slot_start_utc = (((CURRENT_DATE + d.day_offset) + (s.hour_val || ' hours')::INTERVAL + (s.min_val || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata')
        AND existing.tier = s.tier_val::appointment_tier_type
    );
END $$;
