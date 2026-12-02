-- ==============================================================================
-- MIGRATION 20: List all clinics for authenticated doctors (including unverified)
-- ==============================================================================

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
  ORDER BY c.name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_clinics_for_doctor_linking() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_clinics_for_doctor_linking() TO authenticated, service_role;
