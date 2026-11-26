-- ==============================================================================
-- MIGRATION 13: Phase 6 RPC Authorization Hardening
-- Target: Development Supabase PostgreSQL (syuqjwowzhcrifmcsjaq)
-- Fixes: Revoke PUBLIC/anon EXECUTE and require authenticated/service_role on Phase 6 RPCs
-- ==============================================================================

-- 1. Revoke default PUBLIC and anon execute grants on Phase 6 RPCs
REVOKE ALL ON FUNCTION public.generate_slots_from_rules(UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_slots_from_rules(UUID, UUID, DATE, DATE) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_slot_capacity_or_status(UUID, INTEGER, slot_status_type) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_slot_capacity_or_status(UUID, INTEGER, slot_status_type) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_appointment_progress(UUID, appointment_status_type, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_appointment_progress(UUID, appointment_status_type, TEXT) TO authenticated, service_role;

-- 2. Enforce non-null auth.uid() (unless service_role) inside generate_slots_from_rules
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
