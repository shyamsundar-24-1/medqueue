-- ==============================================================================
-- MIGRATION 17: Clinic Invite Code & Receptionist Portal Support
-- ==============================================================================

-- 1. Add staff_invite_code to public.clinics
ALTER TABLE public.clinics
  ADD COLUMN IF NOT EXISTS staff_invite_code VARCHAR(16) UNIQUE;

UPDATE public.clinics
SET staff_invite_code = 'CC-' || UPPER(SUBSTR(REPLACE(id::TEXT, '-', ''), 1, 6))
WHERE staff_invite_code IS NULL;

CREATE OR REPLACE FUNCTION public.set_clinic_staff_invite_code()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.staff_invite_code IS NULL OR TRIM(NEW.staff_invite_code) = '' THEN
    NEW.staff_invite_code := 'CC-' || UPPER(SUBSTR(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 6));
  ELSE
    NEW.staff_invite_code := UPPER(TRIM(NEW.staff_invite_code));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_clinic_staff_invite_code ON public.clinics;
CREATE TRIGGER trg_set_clinic_staff_invite_code
  BEFORE INSERT ON public.clinics
  FOR EACH ROW
  EXECUTE FUNCTION public.set_clinic_staff_invite_code();

-- 2. RPC: join_clinic_with_invite_code
-- Allows an authenticated user to join a clinic as a receptionist using the clinic's invite code
CREATE OR REPLACE FUNCTION public.join_clinic_with_invite_code(
  p_invite_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID;
  v_code TEXT;
  v_clinic RECORD;
BEGIN
  v_auth_uid := auth.uid();
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_code := UPPER(TRIM(COALESCE(p_invite_code, '')));
  IF v_code = '' THEN
    RAISE EXCEPTION 'Clinic invite code is required';
  END IF;

  SELECT * INTO v_clinic
  FROM public.clinics
  WHERE staff_invite_code = v_code
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid clinic invite code. Please check with your doctor or clinic.';
  END IF;

  INSERT INTO public.clinic_members (clinic_id, user_id, clinic_role, is_active)
  VALUES (v_clinic.id, v_auth_uid, 'receptionist', true)
  ON CONFLICT (clinic_id, user_id)
  DO UPDATE SET clinic_role = 'receptionist', is_active = true;

  UPDATE public.user_roles
  SET is_primary = false
  WHERE user_id = v_auth_uid;

  INSERT INTO public.user_roles (user_id, role, is_primary)
  VALUES (v_auth_uid, 'receptionist', true)
  ON CONFLICT (user_id, role)
  DO UPDATE SET is_primary = true;

  RETURN jsonb_build_object(
    'success', true,
    'clinic_id', v_clinic.id,
    'clinic_name', v_clinic.name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.join_clinic_with_invite_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_clinic_with_invite_code(TEXT) TO authenticated, service_role;

-- 3. Allow active clinic_members (receptionists) in generate_slots_from_rules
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
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinic_members WHERE clinic_id = p_clinic_id AND user_id = v_auth_uid AND is_active = true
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

-- 4. Allow active clinic_members (receptionists) in update_slot_capacity_or_status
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
    ) AND NOT EXISTS (
      SELECT 1 FROM public.clinic_members WHERE clinic_id = v_slot.clinic_id AND user_id = v_auth_uid AND is_active = true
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

-- 5. Allow active clinic_members (receptionists) to read profiles of doctors and patients in their clinic
DROP POLICY IF EXISTS "profiles_select_clinic_staff" ON public.profiles;
CREATE POLICY "profiles_select_clinic_staff" ON public.profiles
  FOR SELECT
  USING (
    id IN (
      SELECT p.user_id
      FROM public.practitioners p
      JOIN public.practitioner_clinics pc ON pc.practitioner_id = p.id
      JOIN public.clinic_members cm ON cm.clinic_id = pc.clinic_id
      WHERE cm.user_id = auth.uid() AND cm.is_active = true
    )
    OR id IN (
      SELECT a.patient_id
      FROM public.appointments a
      JOIN public.clinic_members cm ON cm.clinic_id = a.clinic_id
      WHERE cm.user_id = auth.uid() AND cm.is_active = true
    )
  );

-- 5. Allow active clinic_members (receptionists) to read profiles of doctors and patients in their clinic
DROP POLICY IF EXISTS "profiles_select_clinic_staff" ON public.profiles;
CREATE POLICY "profiles_select_clinic_staff" ON public.profiles
  FOR SELECT
  USING (
    id IN (
      SELECT p.user_id
      FROM public.practitioners p
      JOIN public.practitioner_clinics pc ON pc.practitioner_id = p.id
      JOIN public.clinic_members cm ON cm.clinic_id = pc.clinic_id
      WHERE cm.user_id = auth.uid() AND cm.is_active = true
    )
    OR id IN (
      SELECT a.patient_id
      FROM public.appointments a
      JOIN public.clinic_members cm ON cm.clinic_id = a.clinic_id
      WHERE cm.user_id = auth.uid() AND cm.is_active = true
    )
  );
