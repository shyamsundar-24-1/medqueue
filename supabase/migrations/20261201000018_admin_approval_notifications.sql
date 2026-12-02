-- ==============================================================================
-- MIGRATION 18: Doctor Approval Notification & Notifications RLS
-- ==============================================================================

-- 1. Allow users to read and mark their own notifications as read
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin_or_super());

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- 2. Update admin_review_practitioner to send an in-app notification on approval/rejection
CREATE OR REPLACE FUNCTION public.admin_review_practitioner(
  p_practitioner_id UUID,
  p_decision VARCHAR(30), -- 'verified', 'rejected', 'request_docs', 'suspended'
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_doc RECORD;
  v_new_ver_status verification_status_type;
  v_new_is_verified BOOLEAN;
BEGIN
  IF v_jwt_role <> 'service_role' AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT * INTO v_doc FROM public.practitioners WHERE id = p_practitioner_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Practitioner not found';
  END IF;

  v_new_is_verified := (p_decision = 'verified');
  v_new_ver_status := CASE
    WHEN p_decision = 'verified' THEN 'verified'::verification_status_type
    WHEN p_decision = 'rejected' THEN 'rejected'::verification_status_type
    WHEN p_decision = 'request_docs' THEN 'in_review'::verification_status_type
    ELSE 'rejected'::verification_status_type
  END;

  UPDATE public.practitioners
  SET
    is_verified = v_new_is_verified,
    verification_status = v_new_ver_status,
    updated_at = timezone('utc', now())
  WHERE id = p_practitioner_id;

  IF p_decision = 'suspended' THEN
    UPDATE public.profiles SET is_active = false, updated_at = timezone('utc', now()) WHERE id = v_doc.user_id;
  ELSIF p_decision = 'verified' THEN
    UPDATE public.profiles SET is_active = true, updated_at = timezone('utc', now()) WHERE id = v_doc.user_id;
  END IF;

  UPDATE public.verification_documents
  SET
    verification_status = v_new_ver_status,
    reviewed_by = auth.uid(),
    reviewer_notes = p_notes,
    reviewed_at = timezone('utc', now())
  WHERE practitioner_id = p_practitioner_id;

  IF p_decision = 'verified' THEN
    INSERT INTO public.notifications (user_id, title, message, channel, type, metadata)
    VALUES (
      v_doc.user_id,
      'Profile Approved — You Can Now Serve Patients',
      'Your doctor registration has been verified and approved by the CareConnect team. You can now configure your weekly schedule, generate slots, and accept patient bookings.',
      'in_app',
      'practitioner_verified',
      jsonb_build_object('practitioner_id', p_practitioner_id)
    );
  ELSIF p_decision = 'rejected' THEN
    INSERT INTO public.notifications (user_id, title, message, channel, type, metadata)
    VALUES (
      v_doc.user_id,
      'Verification Update',
      COALESCE(p_notes, 'Your doctor registration could not be verified at this time. Please contact support or update your details.'),
      'in_app',
      'practitioner_rejected',
      jsonb_build_object('practitioner_id', p_practitioner_id)
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, old_data, new_data)
  VALUES (
    auth.uid(),
    'practitioner_' || p_decision,
    'practitioners',
    p_practitioner_id,
    jsonb_build_object('is_verified', v_doc.is_verified, 'verification_status', v_doc.verification_status),
    jsonb_build_object('is_verified', v_new_is_verified, 'verification_status', v_new_ver_status, 'notes', p_notes)
  );

  RETURN jsonb_build_object('success', true, 'practitioner_id', p_practitioner_id, 'decision', p_decision);
END;
$$;
