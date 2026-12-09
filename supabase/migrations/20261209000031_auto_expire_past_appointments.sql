-- Migration 31: Auto-expire past-day untouched appointments
-- Marks strictly previous IST-day untouched appointments as no_show (or cancelled_by_patient for unpaid holds)
-- so they never stay stuck in Upcoming or vanish from Doctor/Receptionist dashboards.

CREATE OR REPLACE FUNCTION public.expire_past_appointments(
  p_practitioner_id UUID DEFAULT NULL,
  p_clinic_id UUID DEFAULT NULL,
  p_patient_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_today_ist DATE := (timezone('Asia/Kolkata', now()))::DATE;
  v_row RECORD;
  v_expired_count INTEGER := 0;
  v_new_status appointment_status_type;
BEGIN
  IF v_auth_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'expired_count', 0);
  END IF;

  -- Require at least one scope filter matching the caller
  IF p_practitioner_id IS NULL AND p_clinic_id IS NULL AND p_patient_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'expired_count', 0);
  END IF;

  FOR v_row IN
    SELECT a.id, a.appointment_status
    FROM public.appointments a
    WHERE (a.scheduled_start_utc AT TIME ZONE 'Asia/Kolkata')::DATE < v_today_ist
      AND a.appointment_status IN ('pending_payment', 'confirmed', 'checked_in')
      AND (p_practitioner_id IS NULL OR a.practitioner_id = p_practitioner_id)
      AND (p_clinic_id IS NULL OR a.clinic_id = p_clinic_id)
      AND (p_patient_id IS NULL OR a.patient_id = p_patient_id)
      AND (
        a.patient_id = v_auth_uid
        OR EXISTS (SELECT 1 FROM public.practitioners pr WHERE pr.id = a.practitioner_id AND pr.user_id = v_auth_uid)
        OR EXISTS (SELECT 1 FROM public.clinics c WHERE c.id = a.clinic_id AND c.owner_id = v_auth_uid)
        OR EXISTS (
          SELECT 1 FROM public.clinic_members cm
          WHERE cm.clinic_id = a.clinic_id AND cm.user_id = v_auth_uid AND cm.is_active = true AND cm.approval_status = 'accepted'
        )
        OR public.is_admin_or_super()
      )
  LOOP
    v_new_status := CASE
      WHEN v_row.appointment_status = 'pending_payment' THEN 'cancelled_by_patient'::appointment_status_type
      ELSE 'no_show'::appointment_status_type
    END;

    UPDATE public.appointments
    SET appointment_status = v_new_status
    WHERE id = v_row.id;

    INSERT INTO public.appointment_status_history (
      appointment_id,
      previous_status,
      new_status,
      changed_by,
      change_reason
    ) VALUES (
      v_row.id,
      v_row.appointment_status,
      v_new_status,
      v_auth_uid,
      'Automatically closed after appointment date passed'
    );

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'expired_count', v_expired_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.expire_past_appointments(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expire_past_appointments(UUID, UUID, UUID) TO authenticated, service_role;
