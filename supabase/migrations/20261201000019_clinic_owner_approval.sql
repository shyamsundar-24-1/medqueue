-- ==============================================================================
-- MIGRATION 19: Clinic Owner Approval Workflow for Practitioner-Clinic Linking
-- ==============================================================================

-- 1. RPC: request_or_link_clinic
-- If caller owns the clinic (owner_id = auth.uid()), links immediately ('accepted').
-- Otherwise creates a 'pending' request and notifies the clinic owner.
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
      v_doc_name || ' requested to join ' || v_clinic.name || ' (' || v_clinic.locality || '). Review under Availability & Priority Slots.',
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

-- 2. RPC: review_clinic_join_request
-- Allows clinic owner (clinics.owner_id = auth.uid()) or admin/super_admin to approve/reject.
CREATE OR REPLACE FUNCTION public.review_clinic_join_request(
  p_association_id UUID,
  p_decision VARCHAR(20)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_assoc RECORD;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_decision NOT IN ('accepted', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision. Must be accepted or rejected.';
  END IF;

  SELECT
    pc.id, pc.practitioner_id, pc.clinic_id, pc.invitation_status,
    c.name AS clinic_name, c.locality AS clinic_locality, c.owner_id AS clinic_owner_id,
    p.user_id AS doctor_user_id
  INTO v_assoc
  FROM public.practitioner_clinics pc
  JOIN public.clinics c ON c.id = pc.clinic_id
  JOIN public.practitioners p ON p.id = pc.practitioner_id
  WHERE pc.id = p_association_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clinic join request not found';
  END IF;

  IF v_assoc.clinic_owner_id <> v_auth_uid AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Forbidden: Only the clinic owner or platform admin can review this request';
  END IF;

  UPDATE public.practitioner_clinics
  SET invitation_status = p_decision,
      is_active = (p_decision = 'accepted')
  WHERE id = p_association_id;

  INSERT INTO public.notifications (
    user_id, title, message, channel, type, metadata
  ) VALUES (
    v_assoc.doctor_user_id,
    CASE WHEN p_decision = 'accepted' THEN 'Clinic Join Request Approved' ELSE 'Clinic Join Request Declined' END,
    CASE
      WHEN p_decision = 'accepted'
        THEN 'Your request to practice at ' || v_assoc.clinic_name || ' (' || v_assoc.clinic_locality || ') has been approved. You can now add schedule rules and slots.'
      ELSE 'Your request to join ' || v_assoc.clinic_name || ' (' || v_assoc.clinic_locality || ') was declined by the clinic owner.'
    END,
    'in_app',
    CASE WHEN p_decision = 'accepted' THEN 'clinic_join_approved' ELSE 'clinic_join_rejected' END,
    jsonb_build_object('clinic_id', v_assoc.clinic_id, 'association_id', p_association_id)
  );

  RETURN jsonb_build_object(
    'success', true,
    'association_id', p_association_id,
    'decision', p_decision
  );
END;
$$;

REVOKE ALL ON FUNCTION public.review_clinic_join_request(UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_clinic_join_request(UUID, VARCHAR) TO authenticated, service_role;
