-- Migration 29: Stale-Safe 3-State Clinic Rush Status (Option 1 Zero-Overhead Sync)
-- Lets receptionists/doctors optionally tap Light / Busy / Heavy (with optional walk-in count).
-- Automatically expires after 60 minutes or at IST midnight so forgetting never shows a fake "0 waiting".

-- 1. Store per-(practitioner, clinic) rush status on practitioner_clinics
ALTER TABLE public.practitioner_clinics
  ADD COLUMN IF NOT EXISTS rush_level VARCHAR(20) CHECK (rush_level IN ('light', 'busy', 'heavy')),
  ADD COLUMN IF NOT EXISTS external_waiting_count INTEGER CHECK (external_waiting_count IS NULL OR (external_waiting_count >= 0 AND external_waiting_count <= 500)),
  ADD COLUMN IF NOT EXISTS rush_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rush_updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- 2. RPC: update_clinic_rush_status (for Doctor, Clinic Receptionist, or Admin)
CREATE OR REPLACE FUNCTION public.update_clinic_rush_status(
  p_practitioner_id UUID,
  p_clinic_id UUID,
  p_rush_level VARCHAR(20),
  p_external_waiting_count INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_is_admin BOOLEAN := false;
  v_is_doctor BOOLEAN := false;
  v_is_receptionist BOOLEAN := false;
  v_clean_level VARCHAR(20);
  v_updated_at TIMESTAMPTZ;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_auth_uid AND role = 'admin'
  ) INTO v_is_admin;

  SELECT EXISTS (
    SELECT 1 FROM public.practitioners WHERE id = p_practitioner_id AND user_id = v_auth_uid
  ) INTO v_is_doctor;

  SELECT EXISTS (
    SELECT 1 FROM public.clinic_members
    WHERE clinic_id = p_clinic_id
      AND user_id = v_auth_uid
      AND is_active = true
      AND approval_status = 'accepted'
  ) INTO v_is_receptionist;

  IF NOT (v_is_admin OR v_is_doctor OR v_is_receptionist) THEN
    RAISE EXCEPTION 'Not authorized to update rush status for this clinic and doctor';
  END IF;

  IF p_rush_level IS NOT NULL AND p_rush_level NOT IN ('light', 'busy', 'heavy') THEN
    RAISE EXCEPTION 'Invalid rush_level. Expected light, busy, heavy, or null.';
  END IF;

  IF p_external_waiting_count IS NOT NULL AND (p_external_waiting_count < 0 OR p_external_waiting_count > 500) THEN
    RAISE EXCEPTION 'Waiting count must be between 0 and 500.';
  END IF;

  v_clean_level := p_rush_level;
  v_updated_at := CASE WHEN v_clean_level IS NULL THEN NULL ELSE timezone('utc', now()) END;

  UPDATE public.practitioner_clinics
  SET
    rush_level = v_clean_level,
    external_waiting_count = CASE WHEN v_clean_level IS NULL THEN NULL ELSE p_external_waiting_count END,
    rush_updated_at = v_updated_at,
    rush_updated_by = CASE WHEN v_clean_level IS NULL THEN NULL ELSE v_auth_uid END
  WHERE practitioner_id = p_practitioner_id
    AND clinic_id = p_clinic_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Doctor is not linked to this clinic';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'rush_level', v_clean_level,
    'external_waiting_count', CASE WHEN v_clean_level IS NULL THEN NULL ELSE p_external_waiting_count END,
    'rush_updated_at', v_updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_clinic_rush_status(UUID, UUID, VARCHAR, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_clinic_rush_status(UUID, UUID, VARCHAR, INTEGER) TO authenticated, service_role;

-- 3. Upgrade get_clinic_live_queue_status with stale-safe rush status (60-min + same-IST-day expiry)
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
  v_today_dow INTEGER := EXTRACT(DOW FROM timezone('Asia/Kolkata', now()))::INTEGER;
  v_serving_token VARCHAR(20);
  v_checked_in_count INTEGER := 0;
  v_confirmed_count INTEGER := 0;
  v_completed_count INTEGER := 0;
  v_rush_level VARCHAR(20);
  v_ext_waiting INTEGER;
  v_rush_updated_at TIMESTAMPTZ;
  v_is_rush_fresh BOOLEAN := false;
  v_has_opd_today BOOLEAN := false;
  v_has_priority_slots BOOLEAN := false;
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

  -- Fetch rush status only if updated within last 60 minutes AND on today's IST date
  SELECT cp.rush_level, cp.external_waiting_count, cp.rush_updated_at
  INTO v_rush_level, v_ext_waiting, v_rush_updated_at
  FROM public.practitioner_clinics cp
  WHERE cp.practitioner_id = p_practitioner_id
    AND cp.clinic_id = p_clinic_id
  LIMIT 1;

  IF v_rush_level IS NOT NULL
     AND v_rush_updated_at IS NOT NULL
     AND v_rush_updated_at >= (timezone('utc', now()) - INTERVAL '60 minutes')
     AND (v_rush_updated_at AT TIME ZONE 'Asia/Kolkata')::DATE = v_today_ist THEN
    v_is_rush_fresh := true;
  ELSE
    v_is_rush_fresh := false;
    v_rush_level := NULL;
    v_ext_waiting := NULL;
  END IF;

  -- Check if doctor has OPD rules or slots today (zero-tap fallback signal)
  SELECT EXISTS (
    SELECT 1 FROM public.availability_rules ar
    WHERE ar.practitioner_id = p_practitioner_id
      AND ar.clinic_id = p_clinic_id
      AND ar.day_of_week = v_today_dow
      AND ar.is_active = true
  ) OR EXISTS (
    SELECT 1 FROM public.appointment_slots s
    WHERE s.practitioner_id = p_practitioner_id
      AND s.clinic_id = p_clinic_id
      AND (s.slot_start_utc AT TIME ZONE 'Asia/Kolkata')::DATE = v_today_ist
      AND s.status IN ('available', 'booked')
  ) INTO v_has_opd_today;

  SELECT EXISTS (
    SELECT 1 FROM public.appointment_slots s
    WHERE s.practitioner_id = p_practitioner_id
      AND s.clinic_id = p_clinic_id
      AND s.tier = 'priority_reserved'
      AND s.status = 'available'
      AND s.booked_count < s.capacity
      AND s.slot_start_utc > timezone('utc', now())
  ) INTO v_has_priority_slots;

  RETURN jsonb_build_object(
    'currently_serving_token', v_serving_token,
    'waiting_checked_in_count', COALESCE(v_checked_in_count, 0),
    'upcoming_confirmed_count', COALESCE(v_confirmed_count, 0),
    'completed_today_count', COALESCE(v_completed_count, 0),
    'rush_level', v_rush_level,
    'external_waiting_count', v_ext_waiting,
    'rush_updated_at', CASE WHEN v_is_rush_fresh THEN v_rush_updated_at ELSE NULL END,
    'is_rush_fresh', v_is_rush_fresh,
    'has_opd_today', COALESCE(v_has_opd_today, false),
    'has_priority_slots_available', COALESCE(v_has_priority_slots, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_clinic_live_queue_status(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_clinic_live_queue_status(UUID, UUID) TO anon, authenticated, service_role;
