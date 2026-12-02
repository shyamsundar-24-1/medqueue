-- ==============================================================================
-- MIGRATION 23: Only Admin-Verified Clinics Are Visible/Joinable by Other Doctors
-- ==============================================================================

-- 1. Restrict list_clinics_for_doctor_linking to verified clinics OR caller-owned clinics
CREATE OR REPLACE FUNCTION public.list_clinics_for_doctor_linking()
RETURNS TABLE (
  id UUID,
  owner_id UUID,
  name VARCHAR(255),
  locality VARCHAR(100),
  address_line1 TEXT,
  phone VARCHAR(20),
  is_verified BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  RETURN QUERY
  SELECT c.id, c.owner_id, c.name, c.locality, c.address_line1, c.phone, c.is_verified
  FROM public.clinics c
  WHERE c.is_verified = true OR c.owner_id = auth.uid()
  ORDER BY c.name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_clinics_for_doctor_linking() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_clinics_for_doctor_linking() TO authenticated, service_role;

-- 2. Duplicate check helper across ALL clinics (including unverified) without exposing rows
CREATE OR REPLACE FUNCTION public.check_clinic_duplicate(
  p_name TEXT,
  p_locality TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinics c
    WHERE LOWER(TRIM(c.name)) = LOWER(TRIM(COALESCE(p_name, '')))
      AND LOWER(TRIM(c.locality)) = LOWER(TRIM(COALESCE(p_locality, '')))
  );
$$;

REVOKE ALL ON FUNCTION public.check_clinic_duplicate(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_clinic_duplicate(TEXT, TEXT) TO authenticated, service_role;

-- 3. Block joining another user's clinic until Admin has verified that clinic
CREATE OR REPLACE FUNCTION public.request_or_link_clinic(
  p_practitioner_id UUID,
  p_clinic_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_doc RECORD;
  v_clinic RECORD;
  v_existing RECORD;
  v_doc_name TEXT;
  v_status VARCHAR(20);
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT p.*, pr.first_name, pr.last_name
  INTO v_doc
  FROM public.practitioners p
  LEFT JOIN public.profiles pr ON pr.id = p.user_id
  WHERE p.id = p_practitioner_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Practitioner not found';
  END IF;

  IF v_doc.user_id <> v_auth_uid AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Forbidden: You can only link clinics to your own doctor profile';
  END IF;

  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selected clinic not found';
  END IF;

  IF v_clinic.owner_id <> v_auth_uid AND v_clinic.is_verified = false THEN
    RAISE EXCEPTION 'This clinic is awaiting Admin verification before other doctors can request to join.';
  END IF;

  SELECT * INTO v_existing
  FROM public.practitioner_clinics
  WHERE practitioner_id = p_practitioner_id AND clinic_id = p_clinic_id;

  IF FOUND THEN
    IF v_existing.invitation_status = 'accepted' THEN
      RAISE EXCEPTION '"%" is already linked to your profile.', v_clinic.name;
    ELSIF v_existing.invitation_status = 'pending' THEN
      RAISE EXCEPTION 'Approval request for "%" is already pending with the clinic owner.', v_clinic.name;
    END IF;
  END IF;

  IF v_clinic.owner_id = v_auth_uid THEN
    v_status := 'accepted';
  ELSE
    v_status := 'pending';
  END IF;

  IF FOUND THEN
    UPDATE public.practitioner_clinics
    SET invitation_status = v_status,
        is_active = (v_status = 'accepted'),
        invited_by = v_auth_uid
    WHERE id = v_existing.id;
  ELSE
    INSERT INTO public.practitioner_clinics (
      practitioner_id, clinic_id, regular_capacity_per_day, priority_capacity_per_day,
      invitation_status, invited_by, is_active
    ) VALUES (
      p_practitioner_id, p_clinic_id, 20, 5,
      v_status, v_auth_uid, (v_status = 'accepted')
    );
  END IF;

  IF v_status = 'pending' AND v_clinic.owner_id IS NOT NULL THEN
    v_doc_name := TRIM(COALESCE(v_doc.title, 'Dr.') || ' ' || COALESCE(v_doc.first_name, '') || ' ' || COALESCE(v_doc.last_name, ''));
    INSERT INTO public.notifications (
      user_id, title, message, channel, type, metadata
    ) VALUES (
      v_clinic.owner_id,
      'Doctor Join Request',
      v_doc_name || ' requested to join ' || v_clinic.name || ' (' || v_clinic.locality || '). Review under My Clinic.',
      'in_app',
      'clinic_join_request',
      jsonb_build_object('clinic_id', v_clinic.id, 'practitioner_id', p_practitioner_id)
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'status', v_status,
    'clinic_id', v_clinic.id,
    'clinic_name', v_clinic.name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_or_link_clinic(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_or_link_clinic(UUID, UUID) TO authenticated, service_role;
