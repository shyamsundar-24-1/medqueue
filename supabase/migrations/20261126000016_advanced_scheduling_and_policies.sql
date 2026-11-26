-- ==============================================================================
-- MIGRATION 16: CareConnect Phase 9 — Advanced Scheduling, Holidays & Policies
-- Target: Development Supabase PostgreSQL (syuqjwowzhcrifmcsjaq)
-- ==============================================================================

-- 1. Public Holidays table (Indore / MP & National Holidays)
-- Holidays are NEVER assumed to be working days unless provider explicitly opts in.
CREATE TABLE IF NOT EXISTS public.public_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  holiday_date DATE NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  region VARCHAR(100) NOT NULL DEFAULT 'Indore, MP',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.public_holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_holidays_read" ON public.public_holidays;
CREATE POLICY "public_holidays_read" ON public.public_holidays FOR SELECT USING (true);

DROP POLICY IF EXISTS "public_holidays_admin_manage" ON public.public_holidays;
CREATE POLICY "public_holidays_admin_manage" ON public.public_holidays
  FOR ALL
  USING (public.is_admin_or_super())
  WITH CHECK (public.is_admin_or_super());

-- Seed upcoming Indore/MP pilot holidays
INSERT INTO public.public_holidays (holiday_date, name, region, is_active)
VALUES
  ('2026-12-25', 'Christmas Day', 'India / MP', true),
  ('2027-01-26', 'Republic Day', 'India / MP', true),
  ('2027-03-22', 'Holi / Rangpanchami (Indore Special)', 'Indore, MP', true)
ON CONFLICT (holiday_date) DO NOTHING;

-- 2. Provider-approved Sunday & After-Hours pricing + Booking/Cancellation Policies
ALTER TABLE public.practitioners
  ADD COLUMN IF NOT EXISTS sunday_fee_paise INTEGER,
  ADD COLUMN IF NOT EXISTS after_hours_fee_paise INTEGER;

ALTER TABLE public.practitioner_clinics
  ADD COLUMN IF NOT EXISTS sunday_fee_override_paise INTEGER,
  ADD COLUMN IF NOT EXISTS after_hours_fee_override_paise INTEGER,
  ADD COLUMN IF NOT EXISTS min_advance_booking_minutes INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS cancellation_cutoff_minutes INTEGER NOT NULL DEFAULT 60;

-- 3. Update generate_slots_from_rules to enforce Sunday/After-Hours flags & Public Holiday opt-in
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
    ) AND NOT public.is_admin_or_super() THEN
      RAISE EXCEPTION 'Unauthorized: You do not manage this practitioner or clinic';
    END IF;
  END IF;

  SELECT * INTO v_doc FROM public.practitioners WHERE id = p_practitioner_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Practitioner not found';
  END IF;

  IF p_end_date < p_start_date OR (p_end_date - p_start_date) > 30 THEN
    RAISE EXCEPTION 'Date range must be between 1 and 31 days';
  END IF;

  v_curr_date := p_start_date;
  WHILE v_curr_date <= p_end_date LOOP
    v_dow := EXTRACT(DOW FROM v_curr_date)::SMALLINT;

    -- Check leave / closure
    SELECT EXISTS (
      SELECT 1 FROM public.availability_exceptions
      WHERE practitioner_id = p_practitioner_id
        AND (clinic_id IS NULL OR clinic_id = p_clinic_id)
        AND exception_date = v_curr_date
        AND is_available = false
        AND start_time IS NULL
    ) INTO v_is_leave;

    -- Check public holiday
    SELECT EXISTS (
      SELECT 1 FROM public.public_holidays
      WHERE holiday_date = v_curr_date AND is_active = true
    ) INTO v_is_holiday;

    -- Provider explicit holiday opt-in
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
        -- Enforce Sunday / After-Hours explicit opt-in
        IF v_dow = 0 AND NOT v_doc.offers_sunday AND v_rule.tier <> 'sunday_holiday' THEN
          CONTINUE;
        END IF;
        IF v_rule.tier = 'after_hours' AND NOT v_doc.offers_after_hours THEN
          CONTINUE;
        END IF;
        -- Public holiday guard: only generate if provider explicitly opted in OR rule is sunday_holiday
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

-- 4. Update cancel_appointment to enforce clinic/doctor cancellation cutoff policy
CREATE OR REPLACE FUNCTION public.cancel_appointment(
  p_appointment_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_apt RECORD;
  v_cutoff_mins INTEGER := 60;
BEGIN
  SELECT * INTO v_apt
  FROM public.appointments
  WHERE id = p_appointment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found (ID: %)', p_appointment_id;
  END IF;

  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND v_auth_uid <> v_apt.patient_id AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You can only cancel your own appointments';
  END IF;

  IF v_apt.appointment_status IN ('cancelled_by_patient', 'cancelled_by_doctor') THEN
    RAISE EXCEPTION 'Appointment is already cancelled';
  END IF;

  IF v_apt.appointment_status IN ('checked_in', 'in_consultation', 'completed') THEN
    RAISE EXCEPTION 'Cannot cancel an appointment that is already checked in, in consultation, or completed';
  END IF;

  -- Check cancellation cutoff policy (admins can override; patients must respect cutoff)
  SELECT COALESCE(pc.cancellation_cutoff_minutes, 60) INTO v_cutoff_mins
  FROM public.practitioner_clinics pc
  WHERE pc.practitioner_id = v_apt.practitioner_id AND pc.clinic_id = v_apt.clinic_id
  LIMIT 1;

  IF v_auth_uid IS NOT NULL AND NOT public.is_admin_or_super() THEN
    IF v_apt.scheduled_start_utc <= (timezone('utc', now()) + (COALESCE(v_cutoff_mins, 60) || ' minutes')::INTERVAL) THEN
      RAISE EXCEPTION 'Cancellation cutoff reached: appointments cannot be cancelled online within % minutes of start time. Please contact clinic reception.', COALESCE(v_cutoff_mins, 60);
    END IF;
  END IF;

  UPDATE public.appointments
  SET 
    appointment_status = 'cancelled_by_patient',
    cancellation_reason = COALESCE(p_reason, 'Cancelled by patient'),
    cancelled_at_utc = timezone('utc', now()),
    updated_at = timezone('utc', now())
  WHERE id = p_appointment_id;

  IF v_apt.slot_id IS NOT NULL THEN
    UPDATE public.appointment_slots
    SET 
      booked_count = GREATEST(0, booked_count - 1),
      status = 'available'
    WHERE id = v_apt.slot_id;
  END IF;

  INSERT INTO public.appointment_status_history (
    appointment_id, previous_status, new_status, changed_by, change_reason
  ) VALUES (
    p_appointment_id,
    v_apt.appointment_status,
    'cancelled_by_patient',
    COALESCE(v_auth_uid, v_apt.patient_id),
    COALESCE(p_reason, 'Cancelled by patient')
  );

  RETURN jsonb_build_object(
    'success', true,
    'appointment_id', p_appointment_id,
    'appointment_status', 'cancelled_by_patient',
    'slot_id', v_apt.slot_id,
    'cancelled_at_utc', timezone('utc', now())
  );
END;
$$;
