-- ============================================================================
-- MIGRATION 28:
-- 1. Support Clinic Phone / Walk-In bookings in appointments (unified queue & slot sync)
-- 2. RPC create_clinic_desk_booking for Receptionist / Doctor
-- 3. RPC get_clinic_live_queue_status for public website & patient slip
-- ============================================================================

-- 1. Allow walk-in / phone bookings without requiring a patient auth account
ALTER TABLE public.appointments
  ALTER COLUMN patient_id DROP NOT NULL;

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS booking_source VARCHAR(20) NOT NULL DEFAULT 'app',
  ADD COLUMN IF NOT EXISTS walkin_patient_name VARCHAR(150),
  ADD COLUMN IF NOT EXISTS walkin_patient_phone VARCHAR(30);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'appointments_booking_source_check'
  ) THEN
    ALTER TABLE public.appointments
      ADD CONSTRAINT appointments_booking_source_check
      CHECK (booking_source IN ('app', 'phone', 'walk_in'));
  END IF;
END $$;

-- 2. RPC: create_clinic_desk_booking (Phone or Walk-In booking from Receptionist/Doctor desk)
CREATE OR REPLACE FUNCTION public.create_clinic_desk_booking(
  p_slot_id UUID,
  p_patient_name TEXT,
  p_patient_phone TEXT,
  p_booking_source VARCHAR(20) DEFAULT 'phone',
  p_check_in_now BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_slot RECORD;
  v_clinic RECORD;
  v_clean_name TEXT := NULLIF(TRIM(COALESCE(p_patient_name, '')), '');
  v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_patient_phone, '')), '');
  v_source VARCHAR(20) := CASE WHEN p_booking_source IN ('phone', 'walk_in') THEN p_booking_source ELSE 'phone' END;
  v_ref VARCHAR(30);
  v_token_prefix VARCHAR(10);
  v_daily_seq INTEGER;
  v_token VARCHAR(20);
  v_apt_status appointment_status_type;
  v_appointment_id UUID;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_clean_name IS NULL OR v_clean_phone IS NULL THEN
    RAISE EXCEPTION 'Patient name and mobile number are required.';
  END IF;

  SELECT * INTO v_slot
  FROM public.appointment_slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment slot not found';
  END IF;

  SELECT * INTO v_clinic
  FROM public.clinics
  WHERE id = v_slot.clinic_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clinic not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.practitioners WHERE id = v_slot.practitioner_id AND user_id = v_auth_uid
  ) AND NOT EXISTS (
    SELECT 1 FROM public.clinics WHERE id = v_slot.clinic_id AND owner_id = v_auth_uid
  ) AND NOT EXISTS (
    SELECT 1 FROM public.clinic_members
    WHERE clinic_id = v_slot.clinic_id
      AND user_id = v_auth_uid
      AND is_active = true
      AND approval_status = 'accepted'
  ) AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You cannot create bookings for this clinic';
  END IF;

  IF v_slot.status = 'blocked' THEN
    RAISE EXCEPTION 'This slot is currently blocked. Unblock it before booking.';
  END IF;

  IF v_slot.slot_start_utc <= (timezone('utc', now()) - INTERVAL '15 minutes') THEN
    RAISE EXCEPTION 'Cannot book a past slot.';
  END IF;

  IF v_slot.booked_count >= v_slot.capacity THEN
    RAISE EXCEPTION 'Slot capacity is already full (% / % booked).', v_slot.booked_count, v_slot.capacity;
  END IF;

  v_ref := 'MQ-DESK-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMM') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  v_token_prefix := CASE
    WHEN v_slot.tier = 'priority_reserved' THEN 'PRIO'
    WHEN v_slot.tier = 'sunday_holiday' THEN 'SUN'
    WHEN v_slot.tier = 'after_hours' THEN 'AFT'
    ELSE 'REG'
  END;

  PERFORM pg_advisory_xact_lock(
    hashtext(
      v_slot.practitioner_id::text || ':' ||
      v_slot.clinic_id::text || ':' ||
      to_char(v_slot.slot_start_utc AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') || ':' ||
      v_slot.tier::text
    )
  );

  SELECT COALESCE(COUNT(*), 0) + 1 INTO v_daily_seq
  FROM public.appointments
  WHERE practitioner_id = v_slot.practitioner_id
    AND clinic_id = v_slot.clinic_id
    AND tier = v_slot.tier
    AND (scheduled_start_utc AT TIME ZONE 'Asia/Kolkata')::DATE = (v_slot.slot_start_utc AT TIME ZONE 'Asia/Kolkata')::DATE;

  v_token := v_token_prefix || '-' || lpad(v_daily_seq::text, 3, '0');
  v_apt_status := CASE WHEN p_check_in_now THEN 'checked_in'::appointment_status_type ELSE 'confirmed'::appointment_status_type END;

  INSERT INTO public.appointments (
    appointment_reference,
    patient_id,
    practitioner_id,
    clinic_id,
    slot_id,
    scheduled_start_utc,
    scheduled_end_utc,
    appointment_status,
    payment_status,
    tier,
    token_number,
    booking_source,
    walkin_patient_name,
    walkin_patient_phone,
    check_in_time_utc
  ) VALUES (
    v_ref,
    NULL,
    v_slot.practitioner_id,
    v_slot.clinic_id,
    v_slot.id,
    v_slot.slot_start_utc,
    v_slot.slot_end_utc,
    v_apt_status,
    'unpaid',
    v_slot.tier,
    v_token,
    v_source,
    v_clean_name,
    v_clean_phone,
    CASE WHEN p_check_in_now THEN timezone('utc', now()) ELSE NULL END
  ) RETURNING id INTO v_appointment_id;

  INSERT INTO public.appointment_status_history (
    appointment_id,
    previous_status,
    new_status,
    changed_by,
    change_reason
  ) VALUES (
    v_appointment_id,
    NULL,
    v_apt_status,
    v_auth_uid,
    'Clinic ' || v_source || ' booking created from desk'
  );

  UPDATE public.appointment_slots
  SET
    booked_count = booked_count + 1,
    status = CASE WHEN booked_count + 1 >= capacity THEN 'booked'::slot_status_type ELSE status END
  WHERE id = v_slot.id;

  RETURN jsonb_build_object(
    'success', true,
    'appointment_id', v_appointment_id,
    'appointment_reference', v_ref,
    'token_number', v_token,
    'booking_source', v_source,
    'appointment_status', v_apt_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_clinic_desk_booking(UUID, TEXT, TEXT, VARCHAR, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_clinic_desk_booking(UUID, TEXT, TEXT, VARCHAR, BOOLEAN) TO authenticated, service_role;

-- 3. RPC: get_clinic_live_queue_status (public/patient live queue summary without PII)
CREATE OR REPLACE FUNCTION public.get_clinic_live_queue_status(
  p_practitioner_id UUID,
  p_clinic_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today_ist DATE := (timezone('Asia/Kolkata', now()))::DATE;
  v_serving_token VARCHAR(20);
  v_checked_in_count INTEGER := 0;
  v_confirmed_count INTEGER := 0;
  v_completed_count INTEGER := 0;
BEGIN
  SELECT token_number INTO v_serving_token
  FROM public.appointments
  WHERE practitioner_id = p_practitioner_id
    AND clinic_id = p_clinic_id
    AND (scheduled_start_utc AT TIME ZONE 'Asia/Kolkata')::DATE = v_today_ist
    AND appointment_status = 'in_consultation'
  ORDER BY consultation_start_utc DESC NULLS LAST
  LIMIT 1;

  SELECT
    COUNT(*) FILTER (WHERE appointment_status = 'checked_in'),
    COUNT(*) FILTER (WHERE appointment_status = 'confirmed'),
    COUNT(*) FILTER (WHERE appointment_status = 'completed')
  INTO v_checked_in_count, v_confirmed_count, v_completed_count
  FROM public.appointments
  WHERE practitioner_id = p_practitioner_id
    AND clinic_id = p_clinic_id
    AND (scheduled_start_utc AT TIME ZONE 'Asia/Kolkata')::DATE = v_today_ist;

  RETURN jsonb_build_object(
    'currently_serving_token', v_serving_token,
    'waiting_checked_in_count', COALESCE(v_checked_in_count, 0),
    'upcoming_confirmed_count', COALESCE(v_confirmed_count, 0),
    'completed_today_count', COALESCE(v_completed_count, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_clinic_live_queue_status(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_clinic_live_queue_status(UUID, UUID) TO anon, authenticated, service_role;
