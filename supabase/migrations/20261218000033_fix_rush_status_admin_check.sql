-- Migration 33: Fix admin check in update_clinic_rush_status (use is_admin_or_super instead of profiles.role)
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

  v_is_admin := public.is_admin_or_super();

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
