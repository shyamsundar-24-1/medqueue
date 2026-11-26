-- ==============================================================================
-- MIGRATION 12: CareConnect Phase 6 — Doctor & Clinic Management
-- Target: Development Supabase PostgreSQL (syuqjwowzhcrifmcsjaq)
-- ==============================================================================

-- 1. Enhance clinics for Profile Management (Module F)
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS operating_hours JSONB NOT NULL DEFAULT '{
    "monday": {"open": "09:00", "close": "20:00", "closed": false},
    "tuesday": {"open": "09:00", "close": "20:00", "closed": false},
    "wednesday": {"open": "09:00", "close": "20:00", "closed": false},
    "thursday": {"open": "09:00", "close": "20:00", "closed": false},
    "friday": {"open": "09:00", "close": "20:00", "closed": false},
    "saturday": {"open": "09:00", "close": "18:00", "closed": false},
    "sunday": {"open": "10:00", "close": "14:00", "closed": true}
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS photos TEXT[] DEFAULT '{}'::TEXT[];

-- 2. Enhance availability_rules for Break Time & Capacity Configuration (Module C & D)
ALTER TABLE public.availability_rules
  ADD COLUMN IF NOT EXISTS break_start_time TIME,
  ADD COLUMN IF NOT EXISTS break_end_time TIME;

-- 3. Enhance practitioner_clinics for Doctor-Clinic Associations & Invitations (Module G)
ALTER TABLE public.practitioner_clinics
  ADD COLUMN IF NOT EXISTS invitation_status VARCHAR(20) NOT NULL DEFAULT 'accepted',
  ADD COLUMN IF NOT EXISTS invited_by UUID REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{"can_manage_slots": true, "can_view_appointments": true}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'practitioner_clinics_invitation_status_check'
  ) THEN
    ALTER TABLE public.practitioner_clinics
      ADD CONSTRAINT practitioner_clinics_invitation_status_check
      CHECK (invitation_status IN ('pending', 'accepted', 'rejected', 'removed'));
  END IF;
END $$;

-- 4. Guardrail Triggers: Prevent non-admins from self-verifying practitioners or clinics
CREATE OR REPLACE FUNCTION public.guard_verification_status_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.is_verified IS DISTINCT FROM OLD.is_verified OR NEW.verification_status IS DISTINCT FROM OLD.verification_status) THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin_or_super() THEN
      -- Allow submitting for review ('submitted'), block self-approval ('verified' / is_verified = true)
      IF NEW.is_verified = true OR NEW.verification_status = 'verified' THEN
        RAISE EXCEPTION 'Security violation: Only platform administrators can verify provider accounts';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_practitioner_verification ON public.practitioners;
CREATE TRIGGER trg_guard_practitioner_verification
  BEFORE UPDATE ON public.practitioners
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_verification_status_update();

DROP TRIGGER IF EXISTS trg_guard_clinic_verification ON public.clinics;
CREATE TRIGGER trg_guard_clinic_verification
  BEFORE UPDATE ON public.clinics
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_verification_status_update();

-- 5. RLS Policies for Doctor & Clinic Operations
-- practitioner_specialties
DROP POLICY IF EXISTS "practitioner_specialties_manage_own" ON public.practitioner_specialties;
CREATE POLICY "practitioner_specialties_manage_own" ON public.practitioner_specialties
  FOR ALL
  USING (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR public.is_admin_or_super()
  )
  WITH CHECK (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR public.is_admin_or_super()
  );

-- qualifications
DROP POLICY IF EXISTS "qualifications_manage_own" ON public.qualifications;
CREATE POLICY "qualifications_manage_own" ON public.qualifications
  FOR ALL
  USING (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR public.is_admin_or_super()
  )
  WITH CHECK (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR public.is_admin_or_super()
  );

-- availability_rules
DROP POLICY IF EXISTS "availability_rules_manage_provider" ON public.availability_rules;
CREATE POLICY "availability_rules_manage_provider" ON public.availability_rules
  FOR ALL
  USING (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  )
  WITH CHECK (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  );

-- availability_exceptions
DROP POLICY IF EXISTS "availability_exceptions_read" ON public.availability_exceptions;
CREATE POLICY "availability_exceptions_read" ON public.availability_exceptions
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "availability_exceptions_manage_provider" ON public.availability_exceptions;
CREATE POLICY "availability_exceptions_manage_provider" ON public.availability_exceptions
  FOR ALL
  USING (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  )
  WITH CHECK (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  );

-- practitioner_clinics
DROP POLICY IF EXISTS "practitioner_clinics_manage_authorized" ON public.practitioner_clinics;
CREATE POLICY "practitioner_clinics_manage_authorized" ON public.practitioner_clinics
  FOR ALL
  USING (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  )
  WITH CHECK (
    practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  );

-- clinic_members
DROP POLICY IF EXISTS "clinic_members_select_authorized" ON public.clinic_members;
CREATE POLICY "clinic_members_select_authorized" ON public.clinic_members
  FOR SELECT
  USING (
    user_id = auth.uid()
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  );

DROP POLICY IF EXISTS "clinic_members_owner_manage" ON public.clinic_members;
CREATE POLICY "clinic_members_owner_manage" ON public.clinic_members
  FOR ALL
  USING (
    clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  )
  WITH CHECK (
    clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  );

-- 6. RPC: generate_slots_from_rules (Module C)
-- Generates non-overlapping future slots in UTC from Asia/Kolkata availability rules, respecting breaks & leaves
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
  v_curr_date DATE;
  v_dow SMALLINT;
  v_rule RECORD;
  v_curr_time TIME;
  v_slot_end TIME;
  v_start_utc TIMESTAMPTZ;
  v_end_utc TIMESTAMPTZ;
  v_is_leave BOOLEAN;
  v_created_count INTEGER := 0;
BEGIN
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.practitioners WHERE id = p_practitioner_id AND user_id = v_auth_uid
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinics WHERE id = p_clinic_id AND owner_id = v_auth_uid
    ) AND NOT public.is_admin_or_super() THEN
      RAISE EXCEPTION 'Unauthorized: You do not manage this practitioner or clinic';
    END IF;
  END IF;

  IF p_end_date < p_start_date OR (p_end_date - p_start_date) > 30 THEN
    RAISE EXCEPTION 'Date range must be between 1 and 31 days';
  END IF;

  v_curr_date := p_start_date;
  WHILE v_curr_date <= p_end_date LOOP
    v_dow := EXTRACT(DOW FROM v_curr_date)::SMALLINT;

    -- Check full-day leave/holiday exception
    SELECT EXISTS (
      SELECT 1 FROM public.availability_exceptions
      WHERE practitioner_id = p_practitioner_id
        AND (clinic_id IS NULL OR clinic_id = p_clinic_id)
        AND exception_date = v_curr_date
        AND is_available = false
        AND start_time IS NULL
    ) INTO v_is_leave;

    IF NOT v_is_leave THEN
      FOR v_rule IN
        SELECT * FROM public.availability_rules
        WHERE practitioner_id = p_practitioner_id
          AND clinic_id = p_clinic_id
          AND day_of_week = v_dow
          AND is_active = true
      LOOP
        v_curr_time := v_rule.start_time;
        WHILE (v_curr_time + (v_rule.slot_duration_minutes || ' minutes')::INTERVAL) <= v_rule.end_time LOOP
          v_slot_end := (v_curr_time + (v_rule.slot_duration_minutes || ' minutes')::INTERVAL)::TIME;

          -- Skip break window if configured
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

-- 7. RPC: update_slot_capacity_or_status (Module D)
-- Safely updates capacity or blocks/unblocks a slot without corrupting committed bookings or active holds
CREATE OR REPLACE FUNCTION public.update_slot_capacity_or_status(
  p_slot_id UUID,
  p_new_capacity INTEGER DEFAULT NULL,
  p_new_status slot_status_type DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_slot RECORD;
  v_active_holds BIGINT;
  v_committed INTEGER;
BEGIN
  SELECT * INTO v_slot
  FROM public.appointment_slots
  WHERE id = p_slot_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment slot not found';
  END IF;

  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.practitioners WHERE id = v_slot.practitioner_id AND user_id = v_auth_uid
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinics WHERE id = v_slot.clinic_id AND owner_id = v_auth_uid
    ) AND NOT public.is_admin_or_super() THEN
      RAISE EXCEPTION 'Unauthorized: Cannot modify this slot';
    END IF;
  END IF;

  SELECT COUNT(*) INTO v_active_holds
  FROM public.slot_holds
  WHERE slot_id = p_slot_id
    AND status = 'active'
    AND expires_at_utc > timezone('utc', now());

  v_committed := v_slot.booked_count + v_active_holds::INTEGER;

  IF p_new_capacity IS NOT NULL THEN
    IF p_new_capacity < 1 THEN
      RAISE EXCEPTION 'Slot capacity must be at least 1';
    END IF;
    IF p_new_capacity < v_committed THEN
      RAISE EXCEPTION 'Cannot reduce capacity to % below committed bookings and active holds (%)', p_new_capacity, v_committed;
    END IF;
  END IF;

  IF p_new_status = 'blocked' AND v_committed > 0 THEN
    RAISE EXCEPTION 'Cannot block slot with % existing booking(s) or active hold(s). Cancel appointments first.', v_committed;
  END IF;

  UPDATE public.appointment_slots
  SET
    capacity = COALESCE(p_new_capacity, capacity),
    status = COALESCE(
      p_new_status,
      CASE
        WHEN COALESCE(p_new_capacity, capacity) <= booked_count THEN 'booked'::slot_status_type
        WHEN status = 'booked' AND COALESCE(p_new_capacity, capacity) > booked_count THEN 'available'::slot_status_type
        ELSE status
      END
    )
  WHERE id = p_slot_id
  RETURNING * INTO v_slot;

  RETURN jsonb_build_object(
    'success', true,
    'slot_id', v_slot.id,
    'capacity', v_slot.capacity,
    'booked_count', v_slot.booked_count,
    'status', v_slot.status
  );
END;
$$;

-- 8. RPC: update_appointment_progress (Module H)
-- Allows authorized doctor, clinic owner, receptionist, or admin to advance or cancel appointment safely
CREATE OR REPLACE FUNCTION public.update_appointment_progress(
  p_appointment_id UUID,
  p_new_status appointment_status_type,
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
  SELECT * INTO v_apt
  FROM public.appointments
  WHERE id = p_appointment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appointment not found';
  END IF;

  v_auth_uid := auth.uid();
  IF v_auth_uid IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.practitioners WHERE id = v_apt.practitioner_id AND user_id = v_auth_uid
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinics WHERE id = v_apt.clinic_id AND owner_id = v_auth_uid
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinic_members WHERE clinic_id = v_apt.clinic_id AND user_id = v_auth_uid AND is_active = true
    ) AND NOT public.is_admin_or_super() THEN
      RAISE EXCEPTION 'Unauthorized: You cannot update this appointment';
    END IF;
  END IF;

  IF v_apt.appointment_status IN ('completed', 'cancelled_by_patient', 'cancelled_by_doctor') THEN
    RAISE EXCEPTION 'Appointment is already finalized (%)', v_apt.appointment_status;
  END IF;

  UPDATE public.appointments
  SET
    appointment_status = p_new_status,
    check_in_time_utc = CASE WHEN p_new_status = 'checked_in' AND check_in_time_utc IS NULL THEN timezone('utc', now()) ELSE check_in_time_utc END,
    consultation_start_utc = CASE WHEN p_new_status = 'in_consultation' AND consultation_start_utc IS NULL THEN timezone('utc', now()) ELSE consultation_start_utc END,
    consultation_end_utc = CASE WHEN p_new_status = 'completed' AND consultation_end_utc IS NULL THEN timezone('utc', now()) ELSE consultation_end_utc END,
    cancellation_reason = CASE WHEN p_new_status = 'cancelled_by_doctor' THEN COALESCE(p_reason, 'Cancelled by provider') ELSE cancellation_reason END,
    cancelled_at_utc = CASE WHEN p_new_status = 'cancelled_by_doctor' THEN timezone('utc', now()) ELSE cancelled_at_utc END,
    updated_at = timezone('utc', now())
  WHERE id = p_appointment_id;

  IF p_new_status = 'cancelled_by_doctor' AND v_apt.slot_id IS NOT NULL THEN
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
    p_new_status,
    COALESCE(v_auth_uid, v_apt.patient_id),
    COALESCE(p_reason, 'Updated by provider')
  );

  RETURN jsonb_build_object(
    'success', true,
    'appointment_id', p_appointment_id,
    'previous_status', v_apt.appointment_status,
    'new_status', p_new_status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_slots_from_rules(UUID, UUID, DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_slot_capacity_or_status(UUID, INTEGER, slot_status_type) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_appointment_progress(UUID, appointment_status_type, TEXT) TO authenticated, service_role;
