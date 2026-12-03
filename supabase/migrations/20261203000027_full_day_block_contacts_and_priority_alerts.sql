-- ============================================================================
-- MIGRATION 27:
-- 1. Full-day leave blocks existing unbooked slots + warns if booked exist
-- 2. Clinic & reception contact helper + returned in booking slip
-- 3. Prevent same-patient overlapping active booking with same doctor
-- 4. Notify doctor + active clinic receptionists on booking (highlight Priority)
-- ============================================================================

-- 1. RPC: block_full_day_leave
CREATE OR REPLACE FUNCTION public.block_full_day_leave(
  p_practitioner_id UUID,
  p_clinic_id UUID,
  p_exception_date DATE,
  p_reason TEXT DEFAULT 'Personal Leave / Holiday'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_exc_id UUID;
  v_blocked_count INTEGER := 0;
  v_booked_count INTEGER := 0;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.practitioners WHERE id = p_practitioner_id AND user_id = v_auth_uid
  ) AND (
    p_clinic_id IS NULL OR (
      NOT EXISTS (SELECT 1 FROM public.clinics WHERE id = p_clinic_id AND owner_id = v_auth_uid)
      AND NOT EXISTS (
        SELECT 1 FROM public.clinic_members
        WHERE clinic_id = p_clinic_id AND user_id = v_auth_uid AND is_active = true AND approval_status = 'accepted'
      )
    )
  ) AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You cannot manage leave for this schedule';
  END IF;

  INSERT INTO public.availability_exceptions (
    practitioner_id,
    clinic_id,
    exception_date,
    start_time,
    end_time,
    is_available,
    reason
  ) VALUES (
    p_practitioner_id,
    p_clinic_id,
    p_exception_date,
    NULL,
    NULL,
    false,
    COALESCE(NULLIF(TRIM(p_reason), ''), 'Personal Leave / Holiday')
  )
  RETURNING id INTO v_exc_id;

  -- Block all already-generated UNBOOKED slots on that IST date
  WITH updated_slots AS (
    UPDATE public.appointment_slots
    SET status = 'blocked'::slot_status_type,
        updated_at = timezone('utc', now())
    WHERE practitioner_id = p_practitioner_id
      AND (p_clinic_id IS NULL OR clinic_id = p_clinic_id)
      AND (slot_start_utc AT TIME ZONE 'Asia/Kolkata')::DATE = p_exception_date
      AND booked_count = 0
      AND status = 'available'
    RETURNING id
  )
  SELECT COUNT(*) INTO v_blocked_count FROM updated_slots;

  -- Check if any confirmed/active appointments already exist on that date
  SELECT COUNT(*) INTO v_booked_count
  FROM public.appointments
  WHERE practitioner_id = p_practitioner_id
    AND (p_clinic_id IS NULL OR clinic_id = p_clinic_id)
    AND (scheduled_start_utc AT TIME ZONE 'Asia/Kolkata')::DATE = p_exception_date
    AND appointment_status IN ('pending_payment', 'confirmed', 'checked_in', 'in_consultation');

  RETURN jsonb_build_object(
    'success', true,
    'exception_id', v_exc_id,
    'blocked_slots_count', v_blocked_count,
    'existing_booked_count', v_booked_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.block_full_day_leave(UUID, UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_full_day_leave(UUID, UUID, DATE, TEXT) TO authenticated, service_role;

-- 2. RPC: get_clinic_reception_contact (safe contact lookup for booked patients)
CREATE OR REPLACE FUNCTION public.get_clinic_reception_contact(
  p_clinic_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clinic RECORD;
  v_rec RECORD;
BEGIN
  SELECT id, phone INTO v_clinic
  FROM public.clinics
  WHERE id = p_clinic_id;

  SELECT
    TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')) AS full_name,
    NULLIF(TRIM(COALESCE(p.phone, '')), '') AS phone
  INTO v_rec
  FROM public.clinic_members cm
  JOIN public.profiles p ON p.id = cm.user_id
  WHERE cm.clinic_id = p_clinic_id
    AND cm.is_active = true
    AND cm.approval_status = 'accepted'
    AND cm.clinic_role = 'receptionist'
    AND NULLIF(TRIM(COALESCE(p.phone, '')), '') IS NOT NULL
  ORDER BY cm.created_at ASC
  LIMIT 1;

  RETURN jsonb_build_object(
    'clinic_phone', v_clinic.phone,
    'reception_phone', v_rec.phone,
    'reception_name', NULLIF(v_rec.full_name, '')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_clinic_reception_contact(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_clinic_reception_contact(UUID) TO authenticated, service_role;

-- 3. Update create_slot_hold: prevent overlapping active booking by same patient + include contact numbers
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
  v_reception_phone TEXT;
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

  -- Prevent duplicate/overlapping booking by the same patient with the same doctor
  IF EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.patient_id = v_patient_id
      AND a.practitioner_id = v_slot.practitioner_id
      AND a.appointment_status IN ('pending_payment', 'confirmed', 'checked_in', 'in_consultation')
      AND a.scheduled_start_utc < v_slot.slot_end_utc
      AND a.scheduled_end_utc > v_slot.slot_start_utc
  ) THEN
    RAISE EXCEPTION 'You already have an active appointment with this doctor at this time.';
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

  SELECT NULLIF(TRIM(COALESCE(p.phone, '')), '') INTO v_reception_phone
  FROM public.clinic_members cm
  JOIN public.profiles p ON p.id = cm.user_id
  WHERE cm.clinic_id = v_slot.clinic_id
    AND cm.is_active = true
    AND cm.approval_status = 'accepted'
    AND cm.clinic_role = 'receptionist'
    AND NULLIF(TRIM(COALESCE(p.phone, '')), '') IS NOT NULL
  ORDER BY cm.created_at ASC
  LIMIT 1;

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
    'clinic_phone', v_clinic.phone,
    'reception_phone', COALESCE(v_reception_phone, v_clinic.phone),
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

-- 4. Update confirm_appointment_from_hold: return clinic/reception phone + alert doctor & receptionists
CREATE OR REPLACE FUNCTION public.confirm_appointment_from_hold(
  p_hold_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_hold RECORD;
  v_slot RECORD;
  v_doc RECORD;
  v_clinic RECORD;
  v_patient_prof RECORD;
  v_patient_name TEXT;
  v_reception_phone TEXT;
  v_rec RECORD;
  v_existing_apt RECORD;
  v_appointment_id UUID;
  v_ref VARCHAR(30);
  v_token_prefix VARCHAR(10);
  v_daily_seq INTEGER;
  v_token VARCHAR(20);
  v_base_fee INTEGER;
  v_priority_surcharge INTEGER;
  v_holiday_surcharge INTEGER;
  v_platform_fee INTEGER;
  v_gst_tax INTEGER;
  v_total_payable INTEGER;
  v_fee_rule RECORD;
  v_ist_label TEXT;
  v_notif_title TEXT;
  v_notif_msg TEXT;
BEGIN
  SELECT * INTO v_hold
  FROM public.slot_holds
  WHERE id = p_hold_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Slot hold record not found (ID: %)', p_hold_id;
  END IF;

  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND v_auth_uid <> v_hold.user_id AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You can only confirm appointments for your own holds';
  END IF;

  IF v_hold.status = 'confirmed' THEN
    SELECT a.*, aps.total_patient_payable_paise INTO v_existing_apt
    FROM public.appointments a
    LEFT JOIN public.appointment_price_snapshots aps ON aps.appointment_id = a.id
    WHERE a.slot_id = v_hold.slot_id AND a.patient_id = v_hold.user_id
    ORDER BY a.created_at DESC LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true,
        'is_idempotent', true,
        'appointment_id', v_existing_apt.id,
        'appointment_reference', v_existing_apt.appointment_reference,
        'token_number', v_existing_apt.token_number,
        'appointment_status', v_existing_apt.appointment_status,
        'payment_status', v_existing_apt.payment_status,
        'total_payable_paise', v_existing_apt.total_patient_payable_paise,
        'message', 'Appointment was already confirmed previously.'
      );
    END IF;
  END IF;

  IF v_hold.status <> 'active' THEN
    RAISE EXCEPTION 'Slot hold is no longer active (Current status: %)', v_hold.status;
  END IF;

  IF v_hold.expires_at_utc <= timezone('utc', now()) THEN
    UPDATE public.slot_holds SET status = 'expired' WHERE id = p_hold_id;
    RAISE EXCEPTION 'Slot hold has expired. Please select a fresh slot.';
  END IF;

  SELECT * INTO v_slot
  FROM public.appointment_slots
  WHERE id = v_hold.slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associated slot not found';
  END IF;

  IF v_slot.booked_count >= v_slot.capacity THEN
    RAISE EXCEPTION 'Slot capacity has already been filled (% / % booked)', v_slot.booked_count, v_slot.capacity;
  END IF;

  SELECT doc.*, p.first_name, p.last_name, doc.title INTO v_doc
  FROM public.practitioners doc
  JOIN public.profiles p ON p.id = doc.user_id
  WHERE doc.id = v_slot.practitioner_id;

  SELECT * INTO v_clinic
  FROM public.clinics
  WHERE id = v_slot.clinic_id;

  SELECT first_name, last_name, email INTO v_patient_prof
  FROM public.profiles
  WHERE id = v_hold.user_id;

  v_patient_name := NULLIF(TRIM(COALESCE(v_patient_prof.first_name, '') || ' ' || COALESCE(v_patient_prof.last_name, '')), '');
  IF v_patient_name IS NULL THEN
    v_patient_name := COALESCE(v_patient_prof.email, 'Patient');
  END IF;

  SELECT NULLIF(TRIM(COALESCE(p.phone, '')), '') INTO v_reception_phone
  FROM public.clinic_members cm
  JOIN public.profiles p ON p.id = cm.user_id
  WHERE cm.clinic_id = v_slot.clinic_id
    AND cm.is_active = true
    AND cm.approval_status = 'accepted'
    AND cm.clinic_role = 'receptionist'
    AND NULLIF(TRIM(COALESCE(p.phone, '')), '') IS NOT NULL
  ORDER BY cm.created_at ASC
  LIMIT 1;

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

  v_ref := 'MQ-IND-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMM') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6));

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
    token_number
  ) VALUES (
    v_ref,
    v_hold.user_id,
    v_slot.practitioner_id,
    v_slot.clinic_id,
    v_slot.id,
    v_slot.slot_start_utc,
    v_slot.slot_end_utc,
    'confirmed',
    'unpaid',
    v_slot.tier,
    v_token
  ) RETURNING id INTO v_appointment_id;

  INSERT INTO public.appointment_price_snapshots (
    appointment_id,
    base_consultation_fee_paise,
    priority_tier_surcharge_paise,
    holiday_surcharge_paise,
    platform_fee_paise,
    gst_tax_paise,
    total_patient_payable_paise,
    currency
  ) VALUES (
    v_appointment_id,
    v_base_fee,
    v_priority_surcharge,
    v_holiday_surcharge,
    v_platform_fee,
    v_gst_tax,
    v_total_payable,
    'INR'
  );

  INSERT INTO public.appointment_status_history (
    appointment_id,
    previous_status,
    new_status,
    changed_by,
    change_reason
  ) VALUES (
    v_appointment_id,
    NULL,
    'confirmed',
    v_hold.user_id,
    'Appointment confirmed from active slot hold'
  );

  UPDATE public.appointment_slots
  SET
    booked_count = booked_count + 1,
    status = CASE WHEN booked_count + 1 >= capacity THEN 'booked'::slot_status_type ELSE status END
  WHERE id = v_slot.id;

  UPDATE public.slot_holds
  SET status = 'confirmed'
  WHERE id = p_hold_id;

  -- Alert doctor & active clinic receptionists about the new app booking
  v_ist_label := to_char(v_slot.slot_start_utc AT TIME ZONE 'Asia/Kolkata', 'DD Mon, HH12:MI AM');
  IF v_slot.tier = 'priority_reserved' THEN
    v_notif_title := '⚡ Priority Booking (#' || v_token || ')';
    v_notif_msg := v_patient_name || ' booked a PAID Priority slot at ' || v_clinic.name || ' for ' || v_ist_label || '. Handle on priority ahead of regular/walk-in queue.';
  ELSE
    v_notif_title := 'New App Booking (#' || v_token || ')';
    v_notif_msg := v_patient_name || ' booked ' || replace(v_slot.tier::TEXT, '_', ' ') || ' at ' || v_clinic.name || ' for ' || v_ist_label || '.';
  END IF;

  INSERT INTO public.notifications (user_id, title, message, channel, type, metadata)
  VALUES (
    v_doc.user_id,
    v_notif_title,
    v_notif_msg,
    'in_app',
    CASE WHEN v_slot.tier = 'priority_reserved' THEN 'priority_booking_alert' ELSE 'new_booking_alert' END,
    jsonb_build_object('appointment_id', v_appointment_id, 'clinic_id', v_slot.clinic_id, 'tier', v_slot.tier)
  );

  FOR v_rec IN
    SELECT cm.user_id
    FROM public.clinic_members cm
    WHERE cm.clinic_id = v_slot.clinic_id
      AND cm.is_active = true
      AND cm.approval_status = 'accepted'
      AND cm.user_id <> v_doc.user_id
  LOOP
    INSERT INTO public.notifications (user_id, title, message, channel, type, metadata)
    VALUES (
      v_rec.user_id,
      v_notif_title,
      v_notif_msg,
      'in_app',
      CASE WHEN v_slot.tier = 'priority_reserved' THEN 'priority_booking_alert' ELSE 'new_booking_alert' END,
      jsonb_build_object('appointment_id', v_appointment_id, 'clinic_id', v_slot.clinic_id, 'tier', v_slot.tier)
    );
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'appointment_id', v_appointment_id,
    'appointment_reference', v_ref,
    'token_number', v_token,
    'appointment_status', 'confirmed',
    'payment_status', 'unpaid',
    'doctor_name', v_doc.title || ' ' || v_doc.first_name || ' ' || v_doc.last_name,
    'clinic_name', v_clinic.name,
    'clinic_locality', v_clinic.locality,
    'clinic_phone', v_clinic.phone,
    'reception_phone', COALESCE(v_reception_phone, v_clinic.phone),
    'slot_start_utc', v_slot.slot_start_utc,
    'slot_end_utc', v_slot.slot_end_utc,
    'tier', v_slot.tier,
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
