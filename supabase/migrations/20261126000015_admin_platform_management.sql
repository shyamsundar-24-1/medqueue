-- ==============================================================================
-- MIGRATION 15: CareConnect Phase 8 — Administrator & Platform Management
-- Target: Development Supabase PostgreSQL (syuqjwowzhcrifmcsjaq)
-- ==============================================================================

-- 1. Ensure support_tickets exists (idempotent with Migration 06)
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number VARCHAR(20) UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id),
  appointment_id UUID REFERENCES public.appointments(id),
  subject VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'open',
  priority VARCHAR(20) NOT NULL DEFAULT 'medium',
  assigned_to UUID REFERENCES public.profiles(id),
  resolution_notes TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "support_tickets_select" ON public.support_tickets;
CREATE POLICY "support_tickets_select" ON public.support_tickets
  FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin_or_super());

DROP POLICY IF EXISTS "support_tickets_insert" ON public.support_tickets;
CREATE POLICY "support_tickets_insert" ON public.support_tickets
  FOR INSERT
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "support_tickets_update" ON public.support_tickets;
CREATE POLICY "support_tickets_update" ON public.support_tickets
  FOR UPDATE
  USING (user_id = auth.uid() OR public.is_admin_or_super());

-- Ensure admins can read all profiles & user_roles
DROP POLICY IF EXISTS "profiles_admin_select" ON public.profiles;
CREATE POLICY "profiles_admin_select" ON public.profiles
  FOR SELECT
  USING (id = auth.uid() OR public.is_admin_or_super());

DROP POLICY IF EXISTS "user_roles_admin_select" ON public.user_roles;
CREATE POLICY "user_roles_admin_select" ON public.user_roles
  FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin_or_super());

-- 2. RPC: admin_get_platform_overview (Module A)
CREATE OR REPLACE FUNCTION public.admin_get_platform_overview()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_patients BIGINT;
  v_doctors BIGINT;
  v_clinics BIGINT;
  v_pending_docs BIGINT;
  v_pending_clinics BIGINT;
  v_appointments BIGINT;
  v_captured_paise BIGINT;
  v_failed_payments BIGINT;
  v_refunded_paise BIGINT;
  v_platform_fees_paise BIGINT;
BEGIN
  IF v_jwt_role <> 'service_role' AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT COUNT(*) INTO v_patients FROM public.user_roles WHERE role = 'patient';
  SELECT COUNT(*) INTO v_doctors FROM public.practitioners;
  SELECT COUNT(*) INTO v_clinics FROM public.clinics;
  SELECT COUNT(*) INTO v_pending_docs FROM public.practitioners WHERE is_verified = false;
  SELECT COUNT(*) INTO v_pending_clinics FROM public.clinics WHERE is_verified = false;
  SELECT COUNT(*) INTO v_appointments FROM public.appointments;

  SELECT COALESCE(SUM(amount_paise), 0) INTO v_captured_paise FROM public.payments WHERE status = 'captured';
  SELECT COUNT(*) INTO v_failed_payments FROM public.payments WHERE status = 'failed';
  SELECT COALESCE(SUM(amount_paise), 0) INTO v_refunded_paise FROM public.refunds WHERE status IN ('pending', 'processed');
  SELECT COALESCE(SUM(aps.platform_fee_paise), 0)
  INTO v_platform_fees_paise
  FROM public.appointment_price_snapshots aps
  JOIN public.appointments a ON a.id = aps.appointment_id
  WHERE a.payment_status = 'captured';

  RETURN jsonb_build_object(
    'total_patients', v_patients,
    'total_doctors', v_doctors,
    'total_clinics', v_clinics,
    'pending_doctor_verifications', v_pending_docs,
    'pending_clinic_verifications', v_pending_clinics,
    'total_appointments', v_appointments,
    'captured_payments_paise', v_captured_paise,
    'failed_payments_count', v_failed_payments,
    'refunded_paise', v_refunded_paise,
    'platform_fees_paise', v_platform_fees_paise
  );
END;
$$;

-- 3. RPC: admin_review_practitioner (Module B)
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

-- 4. RPC: admin_review_clinic (Module C)
CREATE OR REPLACE FUNCTION public.admin_review_clinic(
  p_clinic_id UUID,
  p_decision VARCHAR(30), -- 'verified', 'rejected', 'request_docs'
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_clinic RECORD;
  v_new_ver_status verification_status_type;
  v_new_is_verified BOOLEAN;
BEGIN
  IF v_jwt_role <> 'service_role' AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  SELECT * INTO v_clinic FROM public.clinics WHERE id = p_clinic_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clinic not found';
  END IF;

  v_new_is_verified := (p_decision = 'verified');
  v_new_ver_status := CASE
    WHEN p_decision = 'verified' THEN 'verified'::verification_status_type
    WHEN p_decision = 'rejected' THEN 'rejected'::verification_status_type
    ELSE 'in_review'::verification_status_type
  END;

  UPDATE public.clinics
  SET
    is_verified = v_new_is_verified,
    verification_status = v_new_ver_status,
    updated_at = timezone('utc', now())
  WHERE id = p_clinic_id;

  UPDATE public.verification_documents
  SET
    verification_status = v_new_ver_status,
    reviewed_by = auth.uid(),
    reviewer_notes = p_notes,
    reviewed_at = timezone('utc', now())
  WHERE clinic_id = p_clinic_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, old_data, new_data)
  VALUES (
    auth.uid(),
    'clinic_' || p_decision,
    'clinics',
    p_clinic_id,
    jsonb_build_object('is_verified', v_clinic.is_verified, 'verification_status', v_clinic.verification_status),
    jsonb_build_object('is_verified', v_new_is_verified, 'verification_status', v_new_ver_status, 'notes', p_notes)
  );

  RETURN jsonb_build_object('success', true, 'clinic_id', p_clinic_id, 'decision', p_decision);
END;
$$;

-- 5. RPC: admin_manage_user_role_and_status (Module D)
CREATE OR REPLACE FUNCTION public.admin_manage_user_role_and_status(
  p_target_user_id UUID,
  p_new_role user_role_type DEFAULT NULL,
  p_is_active BOOLEAN DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_prof RECORD;
BEGIN
  IF v_jwt_role <> 'service_role' AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  IF auth.uid() IS NOT NULL AND auth.uid() = p_target_user_id AND p_is_active = false THEN
    RAISE EXCEPTION 'Administrators cannot suspend their own account';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found';
  END IF;

  IF p_is_active IS NOT NULL THEN
    UPDATE public.profiles SET is_active = p_is_active, updated_at = timezone('utc', now()) WHERE id = p_target_user_id;
  END IF;

  IF p_new_role IS NOT NULL THEN
    UPDATE public.user_roles SET is_primary = false WHERE user_id = p_target_user_id;
    INSERT INTO public.user_roles (user_id, role, is_primary, assigned_by)
    VALUES (p_target_user_id, p_new_role, true, auth.uid())
    ON CONFLICT (user_id, role) DO UPDATE SET is_primary = true, assigned_by = auth.uid();
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, old_data, new_data)
  VALUES (
    auth.uid(),
    'admin_user_updated',
    'profiles',
    p_target_user_id,
    jsonb_build_object('is_active', v_prof.is_active),
    jsonb_build_object('is_active', COALESCE(p_is_active, v_prof.is_active), 'new_role', p_new_role, 'reason', p_reason)
  );

  RETURN jsonb_build_object('success', true, 'user_id', p_target_user_id);
END;
$$;

-- 6. RPC: admin_update_platform_fee_rule (Module E)
CREATE OR REPLACE FUNCTION public.admin_update_platform_fee_rule(
  p_tier appointment_tier_type,
  p_fee_type VARCHAR(20),
  p_fee_percentage NUMERIC,
  p_flat_fee_paise INTEGER,
  p_min_fee_paise INTEGER,
  p_max_fee_paise INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_rule_id UUID;
BEGIN
  IF v_jwt_role <> 'service_role' AND NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Forbidden: Administrator privileges required';
  END IF;

  UPDATE public.platform_fee_rules SET is_active = false WHERE tier = p_tier AND is_active = true;

  INSERT INTO public.platform_fee_rules (
    tier, fee_type, fee_percentage, flat_fee_paise, min_fee_paise, max_fee_paise, is_active
  ) VALUES (
    p_tier, p_fee_type, p_fee_percentage, p_flat_fee_paise, p_min_fee_paise, p_max_fee_paise, true
  ) RETURNING id INTO v_rule_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_data)
  VALUES (
    auth.uid(),
    'platform_fee_rule_updated',
    'platform_fee_rules',
    v_rule_id,
    jsonb_build_object('tier', p_tier, 'fee_type', p_fee_type, 'fee_percentage', p_fee_percentage, 'flat_fee_paise', p_flat_fee_paise)
  );

  RETURN jsonb_build_object('success', true, 'rule_id', v_rule_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_platform_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_platform_overview() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_review_practitioner(UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_practitioner(UUID, VARCHAR, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_review_clinic(UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_clinic(UUID, VARCHAR, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_manage_user_role_and_status(UUID, user_role_type, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_manage_user_role_and_status(UUID, user_role_type, BOOLEAN, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_update_platform_fee_rule(appointment_tier_type, VARCHAR, NUMERIC, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_platform_fee_rule(appointment_tier_type, VARCHAR, NUMERIC, INTEGER, INTEGER, INTEGER) TO authenticated, service_role;
