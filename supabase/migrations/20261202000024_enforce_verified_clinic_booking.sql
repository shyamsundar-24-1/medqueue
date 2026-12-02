-- ==============================================================================
-- MIGRATION 24: Enforce Clinic Verification Across Search, Slot Generation & Booking
-- ==============================================================================

-- 1. Update search_verified_doctors to only include Admin-verified clinics (c.is_verified = true)
CREATE OR REPLACE FUNCTION public.search_verified_doctors(
  p_search_query TEXT DEFAULT NULL,
  p_specialty_slug TEXT DEFAULT NULL,
  p_locality TEXT DEFAULT NULL,
  p_available_sunday BOOLEAN DEFAULT NULL,
  p_available_after_hours BOOLEAN DEFAULT NULL,
  p_min_experience INTEGER DEFAULT NULL,
  p_max_fee_paise INTEGER DEFAULT NULL,
  p_category appointment_tier_type DEFAULT NULL,
  p_limit INTEGER DEFAULT 20,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  doctor_id UUID,
  user_id UUID,
  first_name VARCHAR,
  last_name VARCHAR,
  title VARCHAR,
  avatar_url TEXT,
  registration_number VARCHAR,
  experience_years INTEGER,
  bio TEXT,
  consultation_duration_minutes INTEGER,
  regular_fee_paise INTEGER,
  priority_fee_paise INTEGER,
  offers_sunday BOOLEAN,
  offers_after_hours BOOLEAN,
  is_verified BOOLEAN,
  specialties JSONB,
  qualifications JSONB,
  clinics JSONB,
  available_regular_slots_count BIGINT,
  available_priority_slots_count BIGINT,
  next_available_slot_utc TIMESTAMPTZ,
  total_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH filtered_docs AS (
    SELECT
      doc.id AS f_doc_id,
      doc.user_id AS f_user_id,
      p.first_name AS f_first_name,
      p.last_name AS f_last_name,
      doc.title AS f_title,
      p.avatar_url AS f_avatar_url,
      doc.registration_number AS f_reg_num,
      doc.experience_years AS f_exp_years,
      doc.bio AS f_bio,
      doc.consultation_duration_minutes AS f_duration,
      doc.regular_fee_paise AS f_regular_fee,
      doc.priority_fee_paise AS f_priority_fee,
      doc.offers_sunday AS f_sunday,
      doc.offers_after_hours AS f_after_hours,
      doc.is_verified AS f_verified,

      (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'slug', s.slug,
          'is_primary', ps.is_primary
        ) ORDER BY ps.is_primary DESC, s.name ASC), '[]'::jsonb)
        FROM public.practitioner_specialties ps
        JOIN public.specialties s ON s.id = ps.specialty_id
        WHERE ps.practitioner_id = doc.id
      ) AS f_specialties,

      (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', q.id,
          'degree_name', q.degree_name,
          'institution', q.institution,
          'passing_year', q.passing_year
        )), '[]'::jsonb)
        FROM public.qualifications q
        WHERE q.practitioner_id = doc.id
      ) AS f_qualifications,

      (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'slug', c.slug,
          'locality', c.locality,
          'address_line1', c.address_line1,
          'city', c.city,
          'phone', c.phone,
          'open_sunday', c.open_sunday,
          'open_after_hours', c.open_after_hours,
          'regular_capacity', pc.regular_capacity_per_day,
          'priority_capacity', pc.priority_capacity_per_day
        )), '[]'::jsonb)
        FROM public.practitioner_clinics pc
        JOIN public.clinics c ON c.id = pc.clinic_id
        WHERE pc.practitioner_id = doc.id
          AND pc.is_active = true
          AND pc.invitation_status = 'accepted'
          AND c.is_verified = true
      ) AS f_clinics,

      (
        SELECT COUNT(*)
        FROM public.appointment_slots sl
        JOIN public.clinics c_reg ON c_reg.id = sl.clinic_id
        WHERE sl.practitioner_id = doc.id
          AND c_reg.is_verified = true
          AND sl.status = 'available'
          AND sl.tier = 'regular'
          AND sl.slot_start_utc >= timezone('utc', now())
      ) AS f_reg_slots,

      (
        SELECT COUNT(*)
        FROM public.appointment_slots sl
        JOIN public.clinics c_prio ON c_prio.id = sl.clinic_id
        WHERE sl.practitioner_id = doc.id
          AND c_prio.is_verified = true
          AND sl.status = 'available'
          AND sl.tier = 'priority_reserved'
          AND sl.slot_start_utc >= timezone('utc', now())
      ) AS f_prio_slots,

      (
        SELECT MIN(sl.slot_start_utc)
        FROM public.appointment_slots sl
        JOIN public.clinics c_nxt ON c_nxt.id = sl.clinic_id
        WHERE sl.practitioner_id = doc.id
          AND c_nxt.is_verified = true
          AND sl.status = 'available'
          AND sl.slot_start_utc >= timezone('utc', now())
      ) AS f_next_slot

    FROM public.practitioners doc
    JOIN public.profiles p ON p.id = doc.user_id
    WHERE doc.is_verified = true
      AND EXISTS (
        SELECT 1
        FROM public.practitioner_clinics pc_v
        JOIN public.clinics c_v ON c_v.id = pc_v.clinic_id
        WHERE pc_v.practitioner_id = doc.id
          AND pc_v.is_active = true
          AND pc_v.invitation_status = 'accepted'
          AND c_v.is_verified = true
      )
      AND (
        p_search_query IS NULL OR btrim(p_search_query) = '' OR
        (p.first_name || ' ' || p.last_name) ILIKE '%' || p_search_query || '%' OR
        doc.title || ' ' || p.first_name || ' ' || p.last_name ILIKE '%' || p_search_query || '%' OR
        EXISTS (
          SELECT 1 FROM public.practitioner_specialties ps2
          JOIN public.specialties s2 ON s2.id = ps2.specialty_id
          WHERE ps2.practitioner_id = doc.id AND s2.name ILIKE '%' || p_search_query || '%'
        ) OR
        EXISTS (
          SELECT 1 FROM public.practitioner_clinics pc2
          JOIN public.clinics c2 ON c2.id = pc2.clinic_id
          WHERE pc2.practitioner_id = doc.id
            AND pc2.is_active = true
            AND c2.is_verified = true
            AND (c2.name ILIKE '%' || p_search_query || '%' OR c2.locality ILIKE '%' || p_search_query || '%')
        )
      )
      AND (
        p_specialty_slug IS NULL OR p_specialty_slug = 'all' OR
        EXISTS (
          SELECT 1 FROM public.practitioner_specialties ps3
          JOIN public.specialties s3 ON s3.id = ps3.specialty_id
          WHERE ps3.practitioner_id = doc.id
            AND ps3.is_primary = true
            AND (s3.slug = p_specialty_slug OR s3.name ILIKE p_specialty_slug)
        )
      )
      AND (
        p_locality IS NULL OR p_locality = 'all' OR
        EXISTS (
          SELECT 1 FROM public.practitioner_clinics pc3
          JOIN public.clinics c3 ON c3.id = pc3.clinic_id
          WHERE pc3.practitioner_id = doc.id
            AND pc3.is_active = true
            AND c3.is_verified = true
            AND c3.locality ILIKE '%' || p_locality || '%'
        )
      )
      AND (p_available_sunday IS NULL OR p_available_sunday = false OR doc.offers_sunday = true)
      AND (p_available_after_hours IS NULL OR p_available_after_hours = false OR doc.offers_after_hours = true)
      AND (p_min_experience IS NULL OR doc.experience_years >= p_min_experience)
      AND (p_max_fee_paise IS NULL OR doc.regular_fee_paise <= p_max_fee_paise)
      AND (
        p_category IS NULL OR
        EXISTS (
          SELECT 1 FROM public.appointment_slots sl_cat
          JOIN public.clinics c_cat ON c_cat.id = sl_cat.clinic_id
          WHERE sl_cat.practitioner_id = doc.id
            AND c_cat.is_verified = true
            AND sl_cat.status = 'available'
            AND sl_cat.tier = p_category
            AND sl_cat.slot_start_utc >= timezone('utc', now())
        )
      )
  ),
  counted AS (
    SELECT COUNT(*) AS total FROM filtered_docs
  )
  SELECT
    fd.f_doc_id,
    fd.f_user_id,
    fd.f_first_name,
    fd.f_last_name,
    fd.f_title,
    fd.f_avatar_url,
    fd.f_reg_num,
    fd.f_exp_years,
    fd.f_bio,
    fd.f_duration,
    fd.f_regular_fee,
    fd.f_priority_fee,
    fd.f_sunday,
    fd.f_after_hours,
    fd.f_verified,
    fd.f_specialties,
    fd.f_qualifications,
    fd.f_clinics,
    fd.f_reg_slots,
    fd.f_prio_slots,
    fd.f_next_slot,
    c.total
  FROM filtered_docs fd
  CROSS JOIN counted c
  ORDER BY fd.f_next_slot ASC NULLS LAST, fd.f_exp_years DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$$;

-- 2. Block booking holds at unverified clinics in create_slot_hold
CREATE OR REPLACE FUNCTION public.create_slot_hold(
  p_slot_id UUID,
  p_patient_id UUID,
  p_duration_minutes INTEGER DEFAULT 5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_patient_id UUID;
  v_duration_mins INTEGER;
  v_slot RECORD;
  v_doc RECORD;
  v_clinic RECORD;
  v_active_holds_count BIGINT;
  v_expires_at TIMESTAMPTZ;
  v_hold_id UUID;
  v_base_fee INTEGER;
  v_priority_surcharge INTEGER;
  v_holiday_surcharge INTEGER;
  v_platform_fee INTEGER;
  v_gst_tax INTEGER;
  v_total_payable INTEGER;
  v_fee_rule RECORD;
BEGIN
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL THEN
    IF p_patient_id IS NOT NULL AND p_patient_id <> v_auth_uid AND NOT public.is_admin_or_super() THEN
      RAISE EXCEPTION 'Security violation: Cannot create appointment holds for other patients';
    END IF;
    v_patient_id := v_auth_uid;
  ELSE
    IF p_patient_id IS NULL THEN
      RAISE EXCEPTION 'Authentication required: User is not authenticated';
    END IF;
    v_patient_id := p_patient_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_patient_id) THEN
    RAISE EXCEPTION 'Patient profile does not exist (ID: %)', v_patient_id;
  END IF;

  v_duration_mins := LEAST(GREATEST(COALESCE(p_duration_minutes, 5), 1), 10);

  SELECT * INTO v_slot
  FROM public.appointment_slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment slot not found (ID: %)', p_slot_id;
  END IF;

  IF v_slot.slot_start_utc <= timezone('utc', now()) THEN
    RAISE EXCEPTION 'Cannot book past appointment slots. Slot start was % UTC', v_slot.slot_start_utc;
  END IF;

  IF v_slot.status = 'blocked' THEN
    RAISE EXCEPTION 'This slot is currently blocked by the clinic reception';
  END IF;

  SELECT doc.*, p.first_name, p.last_name, doc.title INTO v_doc
  FROM public.practitioners doc
  JOIN public.profiles p ON p.id = doc.user_id
  WHERE doc.id = v_slot.practitioner_id;

  IF NOT FOUND OR v_doc.is_verified = false THEN
    RAISE EXCEPTION 'Practitioner is not verified or active';
  END IF;

  SELECT * INTO v_clinic
  FROM public.clinics
  WHERE id = v_slot.clinic_id;

  IF NOT FOUND OR v_clinic.is_verified = false THEN
    RAISE EXCEPTION 'This clinic is awaiting Admin verification and cannot accept bookings yet.';
  END IF;

  UPDATE public.slot_holds
  SET status = 'expired'
  WHERE slot_id = p_slot_id
    AND status = 'active'
    AND expires_at_utc <= timezone('utc', now());

  UPDATE public.slot_holds
  SET status = 'released'
  WHERE slot_id = p_slot_id
    AND user_id = v_patient_id
    AND status = 'active';

  SELECT COUNT(*) INTO v_active_holds_count
  FROM public.slot_holds
  WHERE slot_id = p_slot_id
    AND status = 'active'
    AND expires_at_utc > timezone('utc', now());

  IF (v_slot.booked_count + v_active_holds_count) >= v_slot.capacity THEN
    RAISE EXCEPTION 'Slot is no longer available. All % capacity slots are currently held or booked.', v_slot.capacity;
  END IF;

  v_base_fee := v_doc.regular_fee_paise;
  v_priority_surcharge := 0;
  v_holiday_surcharge := 0;

  IF v_slot.tier = 'priority_reserved' THEN
    v_priority_surcharge := GREATEST(0, v_doc.priority_fee_paise - v_doc.regular_fee_paise);
  ELSIF v_slot.tier = 'sunday_holiday' THEN
    v_holiday_surcharge := 20000;
  ELSIF v_slot.tier = 'after_hours' THEN
    v_priority_surcharge := 30000;
  END IF;

  SELECT * INTO v_fee_rule
  FROM public.platform_fee_rules
  WHERE tier = v_slot.tier AND is_active = true
  ORDER BY created_at DESC LIMIT 1;

  IF FOUND THEN
    IF v_fee_rule.fee_type = 'percentage' THEN
      v_platform_fee := ROUND(((v_base_fee + v_priority_surcharge + v_holiday_surcharge) * v_fee_rule.fee_percentage) / 100.0);
      v_platform_fee := LEAST(GREATEST(v_platform_fee, v_fee_rule.min_fee_paise), v_fee_rule.max_fee_paise);
    ELSE
      v_platform_fee := COALESCE(v_fee_rule.flat_fee_paise, 5000);
    END IF;
  ELSE
    v_platform_fee := 5000;
  END IF;

  v_gst_tax := 0;
  v_total_payable := v_base_fee + v_priority_surcharge + v_holiday_surcharge + v_platform_fee + v_gst_tax;
  v_expires_at := timezone('utc', now()) + (v_duration_mins || ' minutes')::INTERVAL;

  INSERT INTO public.slot_holds (
    slot_id,
    user_id,
    expires_at_utc,
    status
  ) VALUES (
    p_slot_id,
    v_patient_id,
    v_expires_at,
    'active'
  ) RETURNING id INTO v_hold_id;

  RETURN jsonb_build_object(
    'success', true,
    'hold_id', v_hold_id,
    'slot_id', v_slot.id,
    'patient_id', v_patient_id,
    'doctor_name', v_doc.title || ' ' || v_doc.first_name || ' ' || v_doc.last_name,
    'clinic_name', v_clinic.name,
    'clinic_locality', v_clinic.locality,
    'slot_start_utc', v_slot.slot_start_utc,
    'slot_end_utc', v_slot.slot_end_utc,
    'tier', v_slot.tier,
    'expires_at_utc', v_expires_at,
    'duration_minutes', v_duration_mins,
    'pricing', jsonb_build_object(
      'base_fee_paise', v_base_fee,
      'priority_surcharge_paise', v_priority_surcharge,
      'holiday_surcharge_paise', v_holiday_surcharge,
      'platform_fee_paise', v_platform_fee,
      'gst_tax_paise', v_gst_tax,
      'total_payable_paise', v_total_payable,
      'currency', 'INR'
    )
  );
END;
$$;

-- 3. Block generating bookable slots for unverified clinics in generate_slots_from_rules
CREATE OR REPLACE FUNCTION public.generate_slots_from_rules(
  p_practitioner_id UUID,
  p_clinic_id UUID,
  p_start_date DATE,
  p_end_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_jwt_role TEXT;
  v_doc RECORD;
  v_clinic RECORD;
  v_curr_date DATE;
  v_dow SMALLINT;
  v_rule RECORD;
  v_curr_time TIME;
  v_slot_end TIME;
  v_start_utc TIMESTAMPTZ;
  v_end_utc TIMESTAMPTZ;
  v_is_leave BOOLEAN;
  v_is_holiday BOOLEAN;
  v_has_holiday_opt_in BOOLEAN;
  v_created_count INTEGER := 0;
BEGIN
  v_auth_uid := auth.uid();
  v_jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');

  IF v_auth_uid IS NULL AND v_jwt_role <> 'service_role' THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_auth_uid IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.practitioners WHERE id = p_practitioner_id AND user_id = v_auth_uid
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinics WHERE id = p_clinic_id AND owner_id = v_auth_uid
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinic_members WHERE clinic_id = p_clinic_id AND user_id = v_auth_uid AND is_active = true
    ) AND NOT public.is_admin_or_super() THEN
      RAISE EXCEPTION 'Unauthorized: You do not manage this practitioner or clinic';
    END IF;
  END IF;

  SELECT * INTO v_doc FROM public.practitioners WHERE id = p_practitioner_id;
  IF NOT FOUND OR v_doc.is_verified = false THEN
    RAISE EXCEPTION 'Practitioner must be verified before generating slots';
  END IF;

  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id;
  IF NOT FOUND OR v_clinic.is_verified = false THEN
    RAISE EXCEPTION 'This clinic is awaiting Admin verification before slots can be generated.';
  END IF;

  IF p_end_date < p_start_date OR (p_end_date - p_start_date) > 30 THEN
    RAISE EXCEPTION 'Date range must be between 1 and 31 days';
  END IF;

  v_curr_date := p_start_date;
  WHILE v_curr_date <= p_end_date LOOP
    v_dow := EXTRACT(DOW FROM v_curr_date)::SMALLINT;

    SELECT EXISTS (
      SELECT 1 FROM public.availability_exceptions
      WHERE practitioner_id = p_practitioner_id
        AND (clinic_id IS NULL OR clinic_id = p_clinic_id)
        AND exception_date = v_curr_date
        AND is_available = false
        AND start_time IS NULL
    ) INTO v_is_leave;

    SELECT EXISTS (
      SELECT 1 FROM public.public_holidays
      WHERE holiday_date = v_curr_date AND is_active = true
    ) INTO v_is_holiday;

    SELECT EXISTS (
      SELECT 1 FROM public.availability_exceptions
      WHERE practitioner_id = p_practitioner_id
        AND (clinic_id IS NULL OR clinic_id = p_clinic_id)
        AND exception_date = v_curr_date
        AND is_available = true
    ) INTO v_has_holiday_opt_in;

    IF NOT v_is_leave THEN
      FOR v_rule IN
        SELECT * FROM public.availability_rules
        WHERE practitioner_id = p_practitioner_id
          AND clinic_id = p_clinic_id
          AND day_of_week = v_dow
          AND is_active = true
      LOOP
        IF v_dow = 0 AND NOT v_doc.offers_sunday AND v_rule.tier <> 'sunday_holiday' THEN
          CONTINUE;
        END IF;
        IF v_rule.tier = 'after_hours' AND NOT v_doc.offers_after_hours THEN
          CONTINUE;
        END IF;
        IF v_is_holiday AND NOT v_has_holiday_opt_in AND v_rule.tier <> 'sunday_holiday' THEN
          CONTINUE;
        END IF;

        v_curr_time := v_rule.start_time;
        WHILE (v_curr_time + (v_rule.slot_duration_minutes || ' minutes')::INTERVAL) <= v_rule.end_time LOOP
          v_slot_end := (v_curr_time + (v_rule.slot_duration_minutes || ' minutes')::INTERVAL)::TIME;

          IF v_rule.break_start_time IS NOT NULL AND v_rule.break_end_time IS NOT NULL THEN
            IF v_curr_time < v_rule.break_end_time AND v_slot_end > v_rule.break_start_time THEN
              v_curr_time := v_slot_end;
              CONTINUE;
            END IF;
          END IF;

          v_start_utc := ((v_curr_date::TEXT || ' ' || v_curr_time::TEXT)::TIMESTAMP AT TIME ZONE 'Asia/Kolkata');
          v_end_utc := ((v_curr_date::TEXT || ' ' || v_slot_end::TEXT)::TIMESTAMP AT TIME ZONE 'Asia/Kolkata');

          IF v_start_utc > timezone('utc', now()) THEN
            IF NOT EXISTS (
              SELECT 1 FROM public.appointment_slots
              WHERE practitioner_id = p_practitioner_id
                AND clinic_id = p_clinic_id
                AND slot_start_utc = v_start_utc
                AND tier = v_rule.tier
            ) THEN
              INSERT INTO public.appointment_slots (
                practitioner_id, clinic_id, slot_start_utc, slot_end_utc, tier, status, capacity, booked_count
              ) VALUES (
                p_practitioner_id, p_clinic_id, v_start_utc, v_end_utc, v_rule.tier, 'available', GREATEST(1, v_rule.max_capacity), 0
              );
              v_created_count := v_created_count + 1;
            END IF;
          END IF;

          v_curr_time := v_slot_end;
        END LOOP;
      END LOOP;
    END IF;

    v_curr_date := v_curr_date + 1;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'created_slots_count', v_created_count);
END;
$$;

-- 4. Delete a weekly rule AND clean up its future unbooked/unheld slots safely
CREATE OR REPLACE FUNCTION public.delete_availability_rule_and_unbooked_slots(
  p_rule_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_rule RECORD;
  v_deleted_slots INTEGER := 0;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_rule FROM public.availability_rules WHERE id = p_rule_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Availability rule not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.practitioners WHERE id = v_rule.practitioner_id AND user_id = v_auth_uid
  ) AND NOT EXISTS (
    SELECT 1 FROM public.clinics WHERE id = v_rule.clinic_id AND owner_id = v_auth_uid
  ) AND NOT EXISTS (
    SELECT 1 FROM public.clinic_members WHERE clinic_id = v_rule.clinic_id AND user_id = v_auth_uid AND is_active = true
  ) AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You do not manage this rule';
  END IF;

  WITH deleted AS (
    DELETE FROM public.appointment_slots sl
    WHERE sl.practitioner_id = v_rule.practitioner_id
      AND sl.clinic_id = v_rule.clinic_id
      AND sl.tier = v_rule.tier
      AND sl.status = 'available'
      AND sl.booked_count = 0
      AND sl.slot_start_utc >= timezone('utc', now())
      AND EXTRACT(DOW FROM (sl.slot_start_utc AT TIME ZONE 'Asia/Kolkata'))::SMALLINT = v_rule.day_of_week
      AND (sl.slot_start_utc AT TIME ZONE 'Asia/Kolkata')::TIME >= v_rule.start_time
      AND (sl.slot_start_utc AT TIME ZONE 'Asia/Kolkata')::TIME < v_rule.end_time
      AND NOT EXISTS (
        SELECT 1 FROM public.slot_holds sh
        WHERE sh.slot_id = sl.id AND sh.status = 'active' AND sh.expires_at_utc > timezone('utc', now())
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.appointments a WHERE a.slot_id = sl.id
      )
    RETURNING sl.id
  )
  SELECT COUNT(*) INTO v_deleted_slots FROM deleted;

  DELETE FROM public.availability_rules WHERE id = p_rule_id;

  RETURN jsonb_build_object('success', true, 'deleted_slots_count', v_deleted_slots);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_availability_rule_and_unbooked_slots(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_availability_rule_and_unbooked_slots(UUID) TO authenticated, service_role;
