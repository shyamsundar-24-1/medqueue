-- ==============================================================================
-- MIGRATION 10: CareConnect Phase 4 — High-Concurrency Appointment Booking Engine
-- Target: Development Supabase PostgreSQL (syuqjwowzhcrifmcsjaq)
-- ==============================================================================

-- 1. Ensure Demo Data Notice on Synthetic Records (From Migration 09)
UPDATE public.practitioners
SET 
  bio = bio || ' [NOTICE: DEMO / TEST DATA - For Development Platform Testing Only]',
  registration_council = 'DEMO - Madhya Pradesh Medical Council'
WHERE bio NOT LIKE '%[NOTICE: DEMO%';

UPDATE public.clinics
SET 
  name = name || ' [DEMO CLINIC]'
WHERE name NOT LIKE '%[DEMO CLINIC]%';

-- 2. Enhance slot_holds with status tracking
ALTER TABLE public.slot_holds
  ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'slot_holds_status_check'
  ) THEN
    ALTER TABLE public.slot_holds 
      ADD CONSTRAINT slot_holds_status_check 
      CHECK (status IN ('active', 'confirmed', 'released', 'expired'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_slot_holds_slot_status ON public.slot_holds(slot_id, status, expires_at_utc);
CREATE INDEX IF NOT EXISTS idx_slot_holds_user ON public.slot_holds(user_id);

-- 3. Seed Default Platform Fee Rules for Indore Pilot
INSERT INTO public.platform_fee_rules (tier, fee_type, fee_percentage, flat_fee_paise, min_fee_paise, max_fee_paise, is_active)
VALUES
  ('regular', 'percentage', 10.00, 0, 5000, 30000, true),
  ('priority_reserved', 'percentage', 10.00, 0, 10000, 50000, true),
  ('sunday_holiday', 'percentage', 10.00, 0, 7500, 40000, true),
  ('after_hours', 'percentage', 10.00, 0, 7500, 40000, true)
ON CONFLICT DO NOTHING;

-- 4. RLS Policies on slot_holds, appointment_status_history & appointment_price_snapshots
ALTER TABLE public.slot_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_price_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "slot_holds_select_own_or_admin" ON public.slot_holds;
CREATE POLICY "slot_holds_select_own_or_admin" ON public.slot_holds
  FOR SELECT
  USING (
    user_id = auth.uid() OR
    public.is_admin_or_super()
  );

DROP POLICY IF EXISTS "slot_holds_admin_all" ON public.slot_holds;
CREATE POLICY "slot_holds_admin_all" ON public.slot_holds
  FOR ALL
  USING (public.is_admin_or_super());

DROP POLICY IF EXISTS "status_history_select_authorized" ON public.appointment_status_history;
CREATE POLICY "status_history_select_authorized" ON public.appointment_status_history
  FOR SELECT
  USING (
    appointment_id IN (
      SELECT id FROM public.appointments WHERE patient_id = auth.uid()
    ) OR
    appointment_id IN (
      SELECT a.id FROM public.appointments a
      JOIN public.practitioners p ON p.id = a.practitioner_id
      WHERE p.user_id = auth.uid()
    ) OR
    appointment_id IN (
      SELECT a.id FROM public.appointments a
      JOIN public.clinic_members cm ON cm.clinic_id = a.clinic_id
      WHERE cm.user_id = auth.uid()
    ) OR
    public.is_admin_or_super()
  );

DROP POLICY IF EXISTS "price_snapshots_read_authorized" ON public.appointment_price_snapshots;
CREATE POLICY "price_snapshots_read_authorized" ON public.appointment_price_snapshots
  FOR SELECT
  USING (
    appointment_id IN (
      SELECT id FROM public.appointments WHERE patient_id = auth.uid()
    ) OR
    appointment_id IN (
      SELECT a.id FROM public.appointments a
      JOIN public.practitioners p ON p.id = a.practitioner_id
      WHERE p.user_id = auth.uid()
    ) OR
    public.is_admin_or_super()
  );

-- 5. RPC: create_slot_hold
-- Atomically locks slot row with SELECT ... FOR UPDATE, expires stale holds, and creates hold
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
  -- 1. Validate caller identity
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL THEN
    -- Patient cannot hold on behalf of someone else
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

  -- 2. Validate patient profile exists
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_patient_id) THEN
    RAISE EXCEPTION 'Patient profile does not exist (ID: %)', v_patient_id;
  END IF;

  -- 3. Clamp hold duration safely (1 to 10 minutes, default 5)
  v_duration_mins := LEAST(GREATEST(COALESCE(p_duration_minutes, 5), 1), 10);

  -- 4. Lock slot row with SELECT ... FOR UPDATE (Concurrency safety)
  SELECT * INTO v_slot
  FROM public.appointment_slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment slot not found (ID: %)', p_slot_id;
  END IF;

  -- 5. Validate slot is in future
  IF v_slot.slot_start_utc <= timezone('utc', now()) THEN
    RAISE EXCEPTION 'Cannot book past appointment slots. Slot start was % UTC', v_slot.slot_start_utc;
  END IF;

  -- 6. Validate slot is not blocked
  IF v_slot.status = 'blocked' THEN
    RAISE EXCEPTION 'This slot is currently blocked by the clinic reception';
  END IF;

  -- 7. Validate practitioner & clinic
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

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clinic not found';
  END IF;

  -- 8. Transactionally clean expired holds on this slot
  UPDATE public.slot_holds
  SET status = 'expired'
  WHERE slot_id = p_slot_id
    AND status = 'active'
    AND expires_at_utc <= timezone('utc', now());

  -- 9. Release any previous active hold by this same patient for this slot
  UPDATE public.slot_holds
  SET status = 'released'
  WHERE slot_id = p_slot_id
    AND user_id = v_patient_id
    AND status = 'active';

  -- 10. Check remaining capacity (booked_count + active_holds < capacity)
  SELECT COUNT(*) INTO v_active_holds_count
  FROM public.slot_holds
  WHERE slot_id = p_slot_id
    AND status = 'active'
    AND expires_at_utc > timezone('utc', now());

  IF (v_slot.booked_count + v_active_holds_count) >= v_slot.capacity THEN
    RAISE EXCEPTION 'Slot is no longer available. All % capacity slots are currently held or booked.', v_slot.capacity;
  END IF;

  -- 11. Calculate server-side price breakdown in integer paise
  v_base_fee := v_doc.regular_fee_paise;
  v_priority_surcharge := 0;
  v_holiday_surcharge := 0;

  IF v_slot.tier = 'priority_reserved' THEN
    v_priority_surcharge := GREATEST(0, v_doc.priority_fee_paise - v_doc.regular_fee_paise);
  ELSIF v_slot.tier = 'sunday_holiday' THEN
    v_holiday_surcharge := 20000; -- ₹200 Sunday service surcharge
  ELSIF v_slot.tier = 'after_hours' THEN
    v_priority_surcharge := 30000; -- ₹300 evening / after hours premium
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
    v_platform_fee := 5000; -- ₹50 standard convenience fee
  END IF;

  v_gst_tax := 0; -- Healthcare services exempt in India
  v_total_payable := v_base_fee + v_priority_surcharge + v_holiday_surcharge + v_platform_fee + v_gst_tax;

  -- 12. Create slot hold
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

-- 6. RPC: confirm_appointment_from_hold
-- Atomically converts active hold to confirmed appointment with price snapshot & status history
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

  -- 8. Generate unique reference and fair queue token
  v_ref := 'MQ-IND-' || to_char(timezone('Asia/Kolkata', now()), 'YYYYMM') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  v_token_prefix := CASE 
    WHEN v_slot.tier = 'priority_reserved' THEN 'PRIO'
    WHEN v_slot.tier = 'sunday_holiday' THEN 'SUN'
    WHEN v_slot.tier = 'after_hours' THEN 'AFT'
    ELSE 'REG'
  END;
  v_token := v_token_prefix || '-' || lpad((v_slot.booked_count + 1)::text, 3, '0');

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

-- 7. RPC: cancel_appointment
-- Patient appointment cancellation with status history and slot capacity release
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
BEGIN
  -- 1. Lock appointment row
  SELECT * INTO v_apt
  FROM public.appointments
  WHERE id = p_appointment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found (ID: %)', p_appointment_id;
  END IF;

  -- 2. Verify patient ownership
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND v_auth_uid <> v_apt.patient_id AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You can only cancel your own appointments';
  END IF;

  -- 3. Check cancellation eligibility
  IF v_apt.appointment_status IN ('cancelled_by_patient', 'cancelled_by_doctor') THEN
    RAISE EXCEPTION 'Appointment is already cancelled';
  END IF;

  IF v_apt.appointment_status IN ('checked_in', 'in_consultation', 'completed') THEN
    RAISE EXCEPTION 'Cannot cancel an appointment that is already checked in, in consultation, or completed';
  END IF;

  -- 4. Update appointment status
  UPDATE public.appointments
  SET 
    appointment_status = 'cancelled_by_patient',
    cancellation_reason = COALESCE(p_reason, 'Cancelled by patient'),
    cancelled_at_utc = timezone('utc', now()),
    updated_at = timezone('utc', now())
  WHERE id = p_appointment_id;

  -- 5. Release capacity on slot if attached
  IF v_apt.slot_id IS NOT NULL THEN
    UPDATE public.appointment_slots
    SET 
      booked_count = GREATEST(0, booked_count - 1),
      status = 'available'
    WHERE id = v_apt.slot_id;
  END IF;

  -- 6. Record status history audit
  INSERT INTO public.appointment_status_history (
    appointment_id,
    previous_status,
    new_status,
    changed_by,
    change_reason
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

-- 8. RPC: release_slot_hold
-- Voluntary hold release by patient if they navigate away or cancel review
CREATE OR REPLACE FUNCTION public.release_slot_hold(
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
BEGIN
  SELECT * INTO v_hold
  FROM public.slot_holds
  WHERE id = p_hold_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'message', 'Hold not found');
  END IF;

  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL AND v_auth_uid <> v_hold.user_id AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You can only release your own holds';
  END IF;

  IF v_hold.status = 'active' THEN
    UPDATE public.slot_holds
    SET status = 'released'
    WHERE id = p_hold_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'hold_id', p_hold_id, 'status', 'released');
END;
$$;

-- Grant EXECUTE permissions to authenticated and service_role
GRANT EXECUTE ON FUNCTION public.create_slot_hold(UUID, UUID, INTEGER) TO authenticated, service_role, anon;
GRANT EXECUTE ON FUNCTION public.confirm_appointment_from_hold(UUID) TO authenticated, service_role, anon;
GRANT EXECUTE ON FUNCTION public.cancel_appointment(UUID, TEXT) TO authenticated, service_role, anon;
GRANT EXECUTE ON FUNCTION public.release_slot_hold(UUID) TO authenticated, service_role, anon;
