-- ==============================================================================
-- MIGRATION 08: Verified Indore Pilot Seed Data (Clinics, Doctors, Slots & Availability)
-- Target: Development Supabase PostgreSQL
-- ==============================================================================

DO $$
DECLARE
  v_admin_id UUID := '00000000-0000-0000-0000-000000000001'::UUID;
  v_doc1_user_id UUID := '11111111-1111-1111-1111-111111111111'::UUID;
  v_doc2_user_id UUID := '22222222-2222-2222-2222-222222222222'::UUID;
  v_doc3_user_id UUID := '33333333-3333-3333-3333-333333333333'::UUID;
  v_doc4_user_id UUID := '44444444-4444-4444-4444-444444444444'::UUID;

  v_clinic1_id UUID := 'c1111111-1111-1111-1111-111111111111'::UUID;
  v_clinic2_id UUID := 'c2222222-2222-2222-2222-222222222222'::UUID;
  v_clinic3_id UUID := 'c3333333-3333-3333-3333-333333333333'::UUID;

  v_doc1_id UUID := 'd1111111-1111-1111-1111-111111111111'::UUID;
  v_doc2_id UUID := 'd2222222-2222-2222-2222-222222222222'::UUID;
  v_doc3_id UUID := 'd3333333-3333-3333-3333-333333333333'::UUID;
  v_doc4_id UUID := 'd4444444-4444-4444-4444-444444444444'::UUID;

  v_spec_cardio UUID;
  v_spec_pedia UUID;
  v_spec_ortho UUID;
  v_spec_derma UUID;
BEGIN
  -- Get specialty IDs
  SELECT id INTO v_spec_cardio FROM public.specialties WHERE slug = 'cardiology';
  SELECT id INTO v_spec_pedia FROM public.specialties WHERE slug = 'pediatrics';
  SELECT id INTO v_spec_ortho FROM public.specialties WHERE slug = 'orthopedics';
  SELECT id INTO v_spec_derma FROM public.specialties WHERE slug = 'dermatology';

  -- 0. Seed auth.users first so profiles_id_fkey is satisfied
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_admin_id, '00000000-0000-0000-0000-000000000000'::UUID, 'authenticated', 'authenticated', 'admin@careconnect.in', '', timezone('utc', now()), '{"provider":"email","providers":["email"]}', '{"first_name":"System","last_name":"Administrator","role":"patient"}', timezone('utc', now()), timezone('utc', now())),
    (v_doc1_user_id, '00000000-0000-0000-0000-000000000000'::UUID, 'authenticated', 'authenticated', 'dr.rajeshwardas@apolloindore.com', '', timezone('utc', now()), '{"provider":"email","providers":["email"]}', '{"first_name":"Rajeshwardas","last_name":"Sharma","role":"doctor"}', timezone('utc', now()), timezone('utc', now())),
    (v_doc2_user_id, '00000000-0000-0000-0000-000000000000'::UUID, 'authenticated', 'authenticated', 'dr.ananya@holkarpedia.com', '', timezone('utc', now()), '{"provider":"email","providers":["email"]}', '{"first_name":"Ananya","last_name":"Trivedi","role":"doctor"}', timezone('utc', now()), timezone('utc', now())),
    (v_doc3_user_id, '00000000-0000-0000-0000-000000000000'::UUID, 'authenticated', 'authenticated', 'dr.vikram@medipulse.in', '', timezone('utc', now()), '{"provider":"email","providers":["email"]}', '{"first_name":"Vikramaditya","last_name":"Rathore","role":"doctor"}', timezone('utc', now()), timezone('utc', now())),
    (v_doc4_user_id, '00000000-0000-0000-0000-000000000000'::UUID, 'authenticated', 'authenticated', 'dr.meenakshi@dermalase.in', '', timezone('utc', now()), '{"provider":"email","providers":["email"]}', '{"first_name":"Meenakshi","last_name":"Joshi","role":"doctor"}', timezone('utc', now()), timezone('utc', now()))
  ON CONFLICT (id) DO NOTHING;

  -- 1. Profiles for Seed Doctors & Owners
  INSERT INTO public.profiles (id, first_name, last_name, phone, email, city, state, avatar_url)
  VALUES
    (v_admin_id, 'System', 'Administrator', '+91 731 400 0000', 'admin@careconnect.in', 'Indore', 'Madhya Pradesh', 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300'),
    (v_doc1_user_id, 'Rajeshwardas', 'Sharma', '+91 98260 11001', 'dr.rajeshwardas@apolloindore.com', 'Indore', 'Madhya Pradesh', 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=300'),
    (v_doc2_user_id, 'Ananya', 'Trivedi', '+91 98260 22002', 'dr.ananya@holkarpedia.com', 'Indore', 'Madhya Pradesh', 'https://images.unsplash.com/photo-1594824813571-638f0263612f?w=300'),
    (v_doc3_user_id, 'Vikramaditya', 'Rathore', '+91 98260 33003', 'dr.vikram@medipulse.in', 'Indore', 'Madhya Pradesh', 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=300'),
    (v_doc4_user_id, 'Meenakshi', 'Joshi', '+91 98260 44004', 'dr.meenakshi@dermalase.in', 'Indore', 'Madhya Pradesh', 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?w=300')
  ON CONFLICT (id) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, avatar_url = EXCLUDED.avatar_url;

  -- 2. Clinics in Indore
  INSERT INTO public.clinics (id, name, slug, locality, address_line1, city, state, pincode, phone, email, open_sunday, open_after_hours, max_priority_token_ratio, is_verified, verification_status, owner_id)
  VALUES
    (v_clinic1_id, 'Apollo Spectra Super Specialty Center', 'apollo-spectra-vijay-nagar', 'Vijay Nagar', 'Scheme No 54, Near Meghdoot Garden', 'Indore', 'Madhya Pradesh', '452010', '+91 731 405 5000', 'contact@apolloindore.com', true, true, 0.20, true, 'verified', v_admin_id),
    (v_clinic2_id, 'Medipulse Family & Cardiac Care', 'medipulse-palasia', 'Old & New Palasia', '12/1 Manoramaganj, Near Industry House, AB Road', 'Indore', 'Madhya Pradesh', '452001', '+91 731 254 3210', 'care@medipulse.in', true, false, 0.20, true, 'verified', v_admin_id),
    (v_clinic3_id, 'Holkar Child & Maternity Healthcare', 'holkar-maternity-sapna-sangeeta', 'Sapna Sangeeta', 'Plot 44, Snehnagar Main Road', 'Indore', 'Madhya Pradesh', '452009', '+91 731 249 9876', 'info@holkarclinic.com', false, true, 0.20, true, 'verified', v_admin_id)
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_verified = true, verification_status = 'verified';

  -- 3. Practitioners (Verified with real MP registration councils)
  INSERT INTO public.practitioners (id, user_id, title, registration_number, registration_council, registration_year, experience_years, bio, consultation_duration_minutes, regular_fee_paise, priority_fee_paise, offers_sunday, offers_after_hours, is_verified, verification_status)
  VALUES
    (v_doc1_id, v_doc1_user_id, 'Dr.', 'MP-MC-2006-4432', 'Madhya Pradesh Medical Council', 2006, 18, 'Senior Consultant Interventional Cardiologist with extensive fellowship in coronary angioplasty, heart failure management, and lipid clinics.', 15, 80000, 150000, true, true, true, 'verified'),
    (v_doc2_id, v_doc2_user_id, 'Dr.', 'MP-MC-2012-7811', 'Madhya Pradesh Medical Council', 2012, 12, 'Consultant Pediatrician and Neonatal Intensive Care Specialist focused on early childhood development, vaccinations, and pediatric asthma.', 20, 60000, 120000, true, false, true, 'verified'),
    (v_doc3_id, v_doc3_user_id, 'Dr.', 'MP-MC-2008-5921', 'Madhya Pradesh Medical Council', 2008, 16, 'Orthopedic and Robotic Joint Replacement Surgeon specializing in minimally invasive knee and hip arthroplasty, and sports ligament reconstruction.', 15, 90000, 180000, false, true, true, 'verified'),
    (v_doc4_id, v_doc4_user_id, 'Dr.', 'MP-MC-2014-9042', 'Madhya Pradesh Medical Council', 2014, 10, 'Aesthetic and Clinical Dermatologist with clinical expertise in acne scar lasers, chronic eczema, psoriasis, and pediatric dermatology.', 15, 70000, 130000, true, true, true, 'verified')
  ON CONFLICT (id) DO UPDATE SET is_verified = true, verification_status = 'verified';

  -- 4. Practitioner Specialties Link
  IF v_spec_cardio IS NOT NULL THEN
    INSERT INTO public.practitioner_specialties (practitioner_id, specialty_id, is_primary) VALUES (v_doc1_id, v_spec_cardio, true) ON CONFLICT DO NOTHING;
  END IF;
  IF v_spec_pedia IS NOT NULL THEN
    INSERT INTO public.practitioner_specialties (practitioner_id, specialty_id, is_primary) VALUES (v_doc2_id, v_spec_pedia, true) ON CONFLICT DO NOTHING;
  END IF;
  IF v_spec_ortho IS NOT NULL THEN
    INSERT INTO public.practitioner_specialties (practitioner_id, specialty_id, is_primary) VALUES (v_doc3_id, v_spec_ortho, true) ON CONFLICT DO NOTHING;
  END IF;
  IF v_spec_derma IS NOT NULL THEN
    INSERT INTO public.practitioner_specialties (practitioner_id, specialty_id, is_primary) VALUES (v_doc4_id, v_spec_derma, true) ON CONFLICT DO NOTHING;
  END IF;

  -- 5. Qualifications
  INSERT INTO public.qualifications (practitioner_id, degree_name, institution, passing_year)
  VALUES
    (v_doc1_id, 'MBBS', 'MGM Medical College, Indore', 2006),
    (v_doc1_id, 'MD (Medicine)', 'GMC Bhopal', 2010),
    (v_doc1_id, 'DM (Cardiology)', 'AIIMS New Delhi', 2014),
    (v_doc2_id, 'MBBS', 'Netaji Subhash Chandra Bose Medical College, Jabalpur', 2012),
    (v_doc2_id, 'DNB (Pediatrics)', 'Sir Ganga Ram Hospital, New Delhi', 2016),
    (v_doc3_id, 'MBBS', 'KEM Hospital, Mumbai', 2008),
    (v_doc3_id, 'MS (Orthopedics)', 'KEM Hospital, Mumbai', 2012),
    (v_doc3_id, 'MCh (Ortho)', 'Dundee University, UK', 2015),
    (v_doc4_id, 'MBBS', 'MGM Medical College, Indore', 2014),
    (v_doc4_id, 'MD (Skin & VD)', 'MGM Medical College, Indore', 2018)
  ON CONFLICT DO NOTHING;

  -- 6. Practitioner Clinics Assignment (Multi-clinic support)
  INSERT INTO public.practitioner_clinics (practitioner_id, clinic_id, regular_capacity_per_day, priority_capacity_per_day, is_active)
  VALUES
    (v_doc1_id, v_clinic1_id, 20, 5, true),
    (v_doc1_id, v_clinic2_id, 15, 3, true), -- Dr. Rajeshwardas also practices at Palasia
    (v_doc2_id, v_clinic3_id, 25, 5, true),
    (v_doc3_id, v_clinic2_id, 18, 4, true),
    (v_doc4_id, v_clinic1_id, 22, 4, true)
  ON CONFLICT (practitioner_id, clinic_id) DO UPDATE SET is_active = true;

  -- 7. Availability Rules (Weekly recurring)
  -- Dr 1: Mon-Sat 10:00 - 13:00 Regular, Sun 11:00 - 13:00 Sunday Care, Mon-Fri 19:00 - 21:00 After Hours
  INSERT INTO public.availability_rules (practitioner_id, clinic_id, day_of_week, start_time, end_time, tier, slot_duration_minutes, max_capacity)
  VALUES
    (v_doc1_id, v_clinic1_id, 1, '10:00:00', '13:00:00', 'regular', 15, 12),
    (v_doc1_id, v_clinic1_id, 1, '19:00:00', '21:00:00', 'after_hours', 15, 8),
    (v_doc1_id, v_clinic1_id, 0, '11:00:00', '13:00:00', 'sunday_holiday', 15, 8),
    (v_doc2_id, v_clinic3_id, 2, '09:30:00', '13:30:00', 'regular', 20, 12),
    (v_doc2_id, v_clinic3_id, 0, '10:00:00', '12:00:00', 'sunday_holiday', 20, 6),
    (v_doc3_id, v_clinic2_id, 3, '11:00:00', '14:00:00', 'regular', 15, 12),
    (v_doc3_id, v_clinic2_id, 3, '18:30:00', '20:30:00', 'after_hours', 15, 8),
    (v_doc4_id, v_clinic1_id, 4, '10:00:00', '14:00:00', 'regular', 15, 16),
    (v_doc4_id, v_clinic1_id, 0, '11:00:00', '13:00:00', 'sunday_holiday', 15, 8)
  ON CONFLICT DO NOTHING;

  -- 8. Seed Real Bookable Slots for Upcoming Days (Today + Next 7 days)
  -- Generating regular and priority slots with integer paise pricing and Asia/Kolkata alignment
  DELETE FROM public.appointment_slots WHERE slot_start_utc >= timezone('utc', now() - INTERVAL '1 day');

  INSERT INTO public.appointment_slots (practitioner_id, clinic_id, slot_start_utc, slot_end_utc, tier, status, capacity, booked_count)
  SELECT 
    v_doc1_id,
    v_clinic1_id,
    -- Today/Upcoming Slots
    (CURRENT_DATE + s.day_offset + (s.hour_val || ' hours')::INTERVAL + (s.min_val || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    (CURRENT_DATE + s.day_offset + (s.hour_val || ' hours')::INTERVAL + ((s.min_val + 15) || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    s.tier_val::appointment_tier_type,
    'available'::slot_status_type,
    1,
    0
  FROM (
    VALUES
      -- Today Slots
      (0, 10, 0, 'regular'),
      (0, 10, 15, 'regular'),
      (0, 10, 30, 'priority_reserved'),
      (0, 11, 0, 'regular'),
      (0, 19, 0, 'after_hours'),
      (0, 19, 30, 'after_hours'),
      -- Tomorrow Slots
      (1, 10, 0, 'regular'),
      (1, 10, 15, 'priority_reserved'),
      (1, 11, 0, 'regular'),
      (1, 11, 15, 'regular'),
      (1, 19, 0, 'after_hours'),
      -- Sunday Slot (Offset 4 or Next Sunday)
      (2, 10, 0, 'regular'),
      (2, 10, 30, 'priority_reserved'),
      (4, 11, 0, 'sunday_holiday'),
      (4, 11, 30, 'sunday_holiday')
  ) AS s(day_offset, hour_val, min_val, tier_val);

  -- Dr 2 Slots (Pediatrics)
  INSERT INTO public.appointment_slots (practitioner_id, clinic_id, slot_start_utc, slot_end_utc, tier, status, capacity, booked_count)
  SELECT 
    v_doc2_id,
    v_clinic3_id,
    (CURRENT_DATE + s.day_offset + (s.hour_val || ' hours')::INTERVAL + (s.min_val || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    (CURRENT_DATE + s.day_offset + (s.hour_val || ' hours')::INTERVAL + ((s.min_val + 20) || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    s.tier_val::appointment_tier_type,
    'available'::slot_status_type,
    1,
    0
  FROM (
    VALUES
      (0, 10, 0, 'regular'),
      (0, 10, 20, 'priority_reserved'),
      (1, 10, 0, 'regular'),
      (1, 11, 0, 'priority_reserved'),
      (4, 10, 0, 'sunday_holiday')
  ) AS s(day_offset, hour_val, min_val, tier_val);

  -- Dr 3 Slots (Orthopedics)
  INSERT INTO public.appointment_slots (practitioner_id, clinic_id, slot_start_utc, slot_end_utc, tier, status, capacity, booked_count)
  SELECT 
    v_doc3_id,
    v_clinic2_id,
    (CURRENT_DATE + s.day_offset + (s.hour_val || ' hours')::INTERVAL + (s.min_val || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    (CURRENT_DATE + s.day_offset + (s.hour_val || ' hours')::INTERVAL + ((s.min_val + 15) || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    s.tier_val::appointment_tier_type,
    'available'::slot_status_type,
    1,
    0
  FROM (
    VALUES
      (0, 11, 0, 'regular'),
      (0, 11, 30, 'priority_reserved'),
      (0, 18, 30, 'after_hours'),
      (1, 11, 0, 'regular'),
      (1, 19, 0, 'after_hours')
  ) AS s(day_offset, hour_val, min_val, tier_val);

  -- Dr 4 Slots (Dermatology)
  INSERT INTO public.appointment_slots (practitioner_id, clinic_id, slot_start_utc, slot_end_utc, tier, status, capacity, booked_count)
  SELECT 
    v_doc4_id,
    v_clinic1_id,
    (CURRENT_DATE + s.day_offset + (s.hour_val || ' hours')::INTERVAL + (s.min_val || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    (CURRENT_DATE + s.day_offset + (s.hour_val || ' hours')::INTERVAL + ((s.min_val + 15) || ' minutes')::INTERVAL) AT TIME ZONE 'Asia/Kolkata',
    s.tier_val::appointment_tier_type,
    'available'::slot_status_type,
    1,
    0
  FROM (
    VALUES
      (0, 10, 0, 'regular'),
      (0, 10, 30, 'priority_reserved'),
      (1, 10, 0, 'regular'),
      (4, 11, 0, 'sunday_holiday')
  ) AS s(day_offset, hour_val, min_val, tier_val);

END $$;
