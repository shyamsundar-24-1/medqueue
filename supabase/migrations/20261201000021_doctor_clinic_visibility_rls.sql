-- ==============================================================================
-- MIGRATION 21: Non-recursive RLS for linked clinics & practitioner profiles
-- ==============================================================================

-- Helper 1: Check if a user_id belongs to a registered practitioner (bypasses RLS to avoid recursion)
CREATE OR REPLACE FUNCTION public.is_practitioner_user(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER                                                          
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.practitioners WHERE user_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_practitioner_user(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_practitioner_user(UUID) TO anon, authenticated, service_role;

-- Helper 2: Check if a user_id is linked (pending or accepted) to a clinic (bypasses RLS to avoid recursion)
CREATE OR REPLACE FUNCTION public.is_linked_to_clinic(p_clinic_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.practitioner_clinics pc
    JOIN public.practitioners p ON p.id = pc.practitioner_id
    WHERE pc.clinic_id = p_clinic_id
      AND p.user_id = p_user_id
      AND pc.invitation_status IN ('pending', 'accepted')
  );
$$;

REVOKE ALL ON FUNCTION public.is_linked_to_clinic(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_linked_to_clinic(UUID, UUID) TO authenticated, service_role;

-- 1. Allow linked doctors (pending or accepted) to SELECT their linked clinic details even before admin clinic verification
DROP POLICY IF EXISTS "clinics_public_read" ON public.clinics;
CREATE POLICY "clinics_public_read" ON public.clinics
  FOR SELECT
  USING (
    is_verified = true
    OR owner_id = auth.uid()
    OR public.is_admin_or_super()
    OR public.is_linked_to_clinic(id, auth.uid())
  );

-- 2. Allow reading profiles belonging to registered practitioners (patient profiles stay strictly private)
DROP POLICY IF EXISTS "profiles_practitioner_public_read" ON public.profiles;
CREATE POLICY "profiles_practitioner_public_read" ON public.profiles
  FOR SELECT
  USING (
    public.is_practitioner_user(id)
  );
