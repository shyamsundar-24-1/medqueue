-- ============================================================================
-- MIGRATION 25: Cross-Clinic Rule Conflict Trigger + Parallel Regular/Priority + Daily Sequential Tokens
-- ============================================================================

-- 1. Trigger: Prevent a practitioner from having overlapping active availability_rules
--    across different clinics on the same day_of_week.
--    Within the SAME clinic on the same day, allow 'regular' and 'priority_reserved'
--    to share a parallel time window, while blocking same-tier overlaps or overlaps
--    with sunday_holiday / after_hours.
CREATE OR REPLACE FUNCTION public.check_availability_rule_conflicts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conflict RECORD;
  v_conflict_clinic_name TEXT;
BEGIN
  IF NEW.is_active IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  -- A) Cross-clinic overlap check (same doctor, same day, DIFFERENT clinic -> always blocked)
  SELECT r.*, c.name AS clinic_name
  INTO v_conflict
  FROM public.availability_rules r
  JOIN public.clinics c ON c.id = r.clinic_id
  WHERE r.practitioner_id = NEW.practitioner_id
    AND r.day_of_week = NEW.day_of_week
    AND r.is_active = true
    AND r.clinic_id <> NEW.clinic_id
    AND r.id IS DISTINCT FROM NEW.id
    AND NEW.start_time < r.end_time
    AND NEW.end_time > r.start_time
  LIMIT 1;

  IF FOUND THEN
    v_conflict_clinic_name := COALESCE(v_conflict.clinic_name, 'another clinic');
    RAISE EXCEPTION 'Time conflict: overlaps with your existing % rule at % (% – %)',
      replace(v_conflict.tier::TEXT, '_', ' '),
      v_conflict_clinic_name,
      to_char(v_conflict.start_time, 'HH24:MI'),
      to_char(v_conflict.end_time, 'HH24:MI');
  END IF;

  -- B) Same-clinic overlap check: allow parallel 'regular' + 'priority_reserved', block others
  SELECT r.*
  INTO v_conflict
  FROM public.availability_rules r
  WHERE r.practitioner_id = NEW.practitioner_id
    AND r.clinic_id = NEW.clinic_id
    AND r.day_of_week = NEW.day_of_week
    AND r.is_active = true
    AND r.id IS DISTINCT FROM NEW.id
    AND NEW.start_time < r.end_time
    AND NEW.end_time > r.start_time
    AND NOT (
      (NEW.tier = 'regular' AND r.tier = 'priority_reserved') OR
      (NEW.tier = 'priority_reserved' AND r.tier = 'regular')
    )
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Time conflict: overlaps with your existing % rule at this clinic (% – %)',
      replace(v_conflict.tier::TEXT, '_', ' '),
      to_char(v_conflict.start_time, 'HH24:MI'),
      to_char(v_conflict.end_time, 'HH24:MI');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_check_availability_rule_conflicts ON public.availability_rules;
CREATE TRIGGER trg_check_availability_rule_conflicts
  BEFORE INSERT OR UPDATE ON public.availability_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.check_availability_rule_conflicts();

-- 2. Update confirm_appointment_from_hold to generate daily sequential tokens
--    per (practitioner_id, clinic_id, IST date, tier), e.g., REG-001, REG-002, PRIO-001...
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
BEGIN
  -- 1. Lock hold row
  SELECT * INTO v_hold
  FROM public.slot_holds
  WHERE id = p_hold_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Slot hold record not found (ID: %)', p_hold_id;
  END IF;

  -- 2. Verify patient ownership
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND v_auth_uid <> v_hold.user_id AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You can only confirm appointments for your own holds';
  END IF;

  -- 3. Idempotent check: if hold is already confirmed, return existing appointment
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

  -- 4. Verify hold is active and not expired
  IF v_hold.status <> 'active' THEN
    RAISE EXCEPTION 'Slot hold is no longer active (Current status: %)', v_hold.status;
  END IF;

  IF v_hold.expires_at_utc <= timezone('utc', now()) THEN
    UPDATE public.slot_holds SET status = 'expired' WHERE id = p_hold_id;
    RAISE EXCEPTION 'Slot hold has expired. Please select a fresh slot.';
  END IF;

  -- 5. Lock slot row and verify capacity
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

  -- 6. Fetch doctor & clinic for price calculation & metadata
  SELECT doc.*, p.first_name, p.last_name, doc.title INTO v_doc
  FROM public.practitioners doc
  JOIN public.profiles p ON p.id = doc.user_id
  WHERE doc.id = v_slot.practitioner_id;

  SELECT * INTO v_clinic
  FROM public.clinics
  WHERE id = v_slot.clinic_id;

  -- 7. Calculate server-side immutable price snapshot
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

  -- 8. Generate unique reference and daily sequential token per (practitioner, clinic, IST date, tier)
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

  -- 9. Insert appointment (appointment_status='confirmed', payment_status='unpaid' until gateway confirmation)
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

  -- 10. Store immutable price snapshot in integer paise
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

  -- 11. Record appointment status history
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

  -- 12. Increment booked_count safely on slot
  UPDATE public.appointment_slots
  SET
    booked_count = booked_count + 1,
    status = CASE WHEN booked_count + 1 >= capacity THEN 'booked'::slot_status_type ELSE status END
  WHERE id = v_slot.id;

  -- 13. Mark hold as confirmed
  UPDATE public.slot_holds
  SET status = 'confirmed'
  WHERE id = p_hold_id;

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
