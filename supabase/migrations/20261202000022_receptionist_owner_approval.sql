-- ==============================================================================
-- MIGRATION 22: Clinic Owner Approval & Removal for Receptionists / Staff
-- ==============================================================================

-- 1. Add approval_status to clinic_members (existing members stay 'accepted')
ALTER TABLE public.clinic_members
  ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'accepted';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clinic_members_approval_status_check'
  ) THEN
    ALTER TABLE public.clinic_members
      ADD CONSTRAINT clinic_members_approval_status_check
      CHECK (approval_status IN ('pending', 'accepted', 'rejected', 'removed'));
  END IF;
END $$;

-- 2. Non-recursive helper so clinic owners can read profiles of staff in their clinics
CREATE OR REPLACE FUNCTION public.is_staff_of_owned_clinic(p_user_id UUID, p_owner_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinic_members cm
    JOIN public.clinics c ON c.id = cm.clinic_id
    WHERE cm.user_id = p_user_id
      AND c.owner_id = p_owner_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_staff_of_owned_clinic(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_staff_of_owned_clinic(UUID, UUID) TO authenticated, service_role;

DROP POLICY IF EXISTS "profiles_clinic_owner_staff_read" ON public.profiles;
CREATE POLICY "profiles_clinic_owner_staff_read" ON public.profiles
  FOR SELECT
  USING (
    public.is_staff_of_owned_clinic(id, auth.uid())
  );

-- 2b. Allow clinic members (pending or accepted) to SELECT their assigned clinic even before admin clinic verification
CREATE OR REPLACE FUNCTION public.is_clinic_member(p_clinic_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clinic_members
    WHERE clinic_id = p_clinic_id
      AND user_id = p_user_id
      AND approval_status IN ('pending', 'accepted')
  );
$$;

REVOKE ALL ON FUNCTION public.is_clinic_member(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_clinic_member(UUID, UUID) TO authenticated, service_role;

DROP POLICY IF EXISTS "clinics_public_read" ON public.clinics;
CREATE POLICY "clinics_public_read" ON public.clinics
  FOR SELECT
  USING (
    is_verified = true
    OR owner_id = auth.uid()
    OR public.is_admin_or_super()
    OR public.is_linked_to_clinic(id, auth.uid())
    OR public.is_clinic_member(id, auth.uid())
  );

-- 3. Update join_clinic_with_invite_code: new receptionists start as 'pending' (is_active = false)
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
  v_existing RECORD;
  v_prof RECORD;
  v_staff_name TEXT;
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

  SELECT * INTO v_existing
  FROM public.clinic_members
  WHERE clinic_id = v_clinic.id AND user_id = v_auth_uid;

  IF FOUND AND v_existing.approval_status = 'accepted' AND v_existing.is_active = true THEN
    RETURN jsonb_build_object(
      'success', true,
      'status', 'accepted',
      'clinic_id', v_clinic.id,
      'clinic_name', v_clinic.name
    );
  END IF;

  INSERT INTO public.clinic_members (clinic_id, user_id, clinic_role, is_active, approval_status)
  VALUES (v_clinic.id, v_auth_uid, 'receptionist', false, 'pending')
  ON CONFLICT (clinic_id, user_id)
  DO UPDATE SET clinic_role = 'receptionist', is_active = false, approval_status = 'pending';

  UPDATE public.user_roles
  SET is_primary = false
  WHERE user_id = v_auth_uid;

  INSERT INTO public.user_roles (user_id, role, is_primary)
  VALUES (v_auth_uid, 'receptionist', true)
  ON CONFLICT (user_id, role)
  DO UPDATE SET is_primary = true;

  SELECT first_name, last_name, email INTO v_prof FROM public.profiles WHERE id = v_auth_uid;
  v_staff_name := NULLIF(TRIM(COALESCE(v_prof.first_name, '') || ' ' || COALESCE(v_prof.last_name, '')), '');
  IF v_staff_name IS NULL THEN
    v_staff_name := COALESCE(v_prof.email, 'A receptionist');
  END IF;

  IF v_clinic.owner_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, message, channel, type, metadata)
    VALUES (
      v_clinic.owner_id,
      'Receptionist Join Request',
      v_staff_name || ' requested to join ' || v_clinic.name || ' (' || v_clinic.locality || ') as Receptionist. Approve under My Clinic.',
      'in_app',
      'staff_join_request',
      jsonb_build_object('clinic_id', v_clinic.id, 'staff_user_id', v_auth_uid)
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'status', 'pending',
    'clinic_id', v_clinic.id,
    'clinic_name', v_clinic.name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.join_clinic_with_invite_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_clinic_with_invite_code(TEXT) TO authenticated, service_role;

-- 4. RPC: review_clinic_staff_request (approve, decline, or remove a receptionist)
CREATE OR REPLACE FUNCTION public.review_clinic_staff_request(
  p_member_id UUID,
  p_decision VARCHAR(20)
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auth_uid UUID := auth.uid();
  v_member RECORD;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_decision NOT IN ('accepted', 'rejected', 'removed') THEN
    RAISE EXCEPTION 'Invalid decision. Must be accepted, rejected, or removed.';
  END IF;

  SELECT cm.id, cm.clinic_id, cm.user_id, c.name AS clinic_name, c.locality AS clinic_locality, c.owner_id
  INTO v_member
  FROM public.clinic_members cm
  JOIN public.clinics c ON c.id = cm.clinic_id
  WHERE cm.id = p_member_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff membership record not found';
  END IF;

  IF v_member.owner_id <> v_auth_uid AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Forbidden: Only the clinic owner or platform admin can manage clinic staff';
  END IF;

  UPDATE public.clinic_members
  SET approval_status = p_decision,
      is_active = (p_decision = 'accepted')
  WHERE id = p_member_id;

  INSERT INTO public.notifications (user_id, title, message, channel, type, metadata)
  VALUES (
    v_member.user_id,
    CASE
      WHEN p_decision = 'accepted' THEN 'Receptionist Access Approved'
      WHEN p_decision = 'rejected' THEN 'Receptionist Request Declined'
      ELSE 'Receptionist Access Removed'
    END,
    CASE
      WHEN p_decision = 'accepted'
        THEN 'Your receptionist request for ' || v_member.clinic_name || ' (' || v_member.clinic_locality || ') has been approved. You can now manage appointments and slots.'
      WHEN p_decision = 'rejected'
        THEN 'Your receptionist request for ' || v_member.clinic_name || ' was declined by the clinic owner.'
      ELSE 'Your receptionist access for ' || v_member.clinic_name || ' was removed by the clinic owner.'
    END,
    'in_app',
    'staff_approval_update',
    jsonb_build_object('clinic_id', v_member.clinic_id, 'decision', p_decision)
  );

  RETURN jsonb_build_object('success', true, 'member_id', p_member_id, 'decision', p_decision);
END;
$$;

REVOKE ALL ON FUNCTION public.review_clinic_staff_request(UUID, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_clinic_staff_request(UUID, VARCHAR) TO authenticated, service_role;
