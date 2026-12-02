-- ============================================================================
-- MIGRATION 26: Strictly block unapproved/pending receptionists from clinic data & actions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_accepted_clinic_member(p_clinic_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinic_members
    WHERE clinic_id = p_clinic_id
      AND user_id = p_user_id
      AND is_active = true
      AND approval_status = 'accepted'
  );
$$;

REVOKE ALL ON FUNCTION public.is_accepted_clinic_member(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_accepted_clinic_member(UUID, UUID) TO authenticated, service_role;

-- Harden appointments RLS so pending/rejected/removed clinic_members cannot view or modify clinic appointments
DROP POLICY IF EXISTS "appointments_select_authorized" ON public.appointments;
CREATE POLICY "appointments_select_authorized" ON public.appointments
  FOR SELECT
  USING (
    patient_id = auth.uid()
    OR practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR public.is_accepted_clinic_member(clinic_id, auth.uid())
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  );

DROP POLICY IF EXISTS "appointments_update_authorized" ON public.appointments;
CREATE POLICY "appointments_update_authorized" ON public.appointments
  FOR UPDATE
  USING (
    patient_id = auth.uid()
    OR practitioner_id IN (SELECT id FROM public.practitioners WHERE user_id = auth.uid())
    OR public.is_accepted_clinic_member(clinic_id, auth.uid())
    OR clinic_id IN (SELECT id FROM public.clinics WHERE owner_id = auth.uid())
    OR public.is_admin_or_super()
  );
