-- Migration 30: Clear Unbooked Slots RPC
-- Lets doctors, clinic owners, active clinic receptionists, or admins
-- clear leftover unbooked slots (e.g., after deleting rules or old unbooked slots).

CREATE OR REPLACE FUNCTION public.clear_unbooked_slots(
  p_practitioner_id UUID,
  p_clinic_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_deleted_count INTEGER := 0;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.practitioners WHERE id = p_practitioner_id AND user_id = v_auth_uid
  ) AND NOT EXISTS (
    SELECT 1 FROM public.clinics c
    JOIN public.practitioner_clinics pc ON pc.clinic_id = c.id
    WHERE pc.practitioner_id = p_practitioner_id
      AND c.owner_id = v_auth_uid
      AND (p_clinic_id IS NULL OR c.id = p_clinic_id)
  ) AND NOT EXISTS (
    SELECT 1 FROM public.clinic_members cm
    JOIN public.practitioner_clinics pc ON pc.clinic_id = cm.clinic_id
    WHERE pc.practitioner_id = p_practitioner_id
      AND cm.user_id = v_auth_uid
      AND cm.is_active = true
      AND cm.approval_status = 'accepted'
      AND (p_clinic_id IS NULL OR cm.clinic_id = p_clinic_id)
  ) AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Unauthorized: You do not manage this doctor or clinic';
  END IF;

  DELETE FROM public.appointment_slots s
  WHERE s.practitioner_id = p_practitioner_id
    AND (p_clinic_id IS NULL OR s.clinic_id = p_clinic_id)
    AND s.booked_count = 0
    AND NOT EXISTS (
      SELECT 1 FROM public.appointments a WHERE a.slot_id = s.id
    );

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'success', true,
    'deleted_slots_count', v_deleted_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.clear_unbooked_slots(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_unbooked_slots(UUID, UUID) TO authenticated, service_role;
