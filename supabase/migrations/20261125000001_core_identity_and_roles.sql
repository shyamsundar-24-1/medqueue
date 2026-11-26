-- ==============================================================================
-- MIGRATION 01: Core Identity, Security Functions, User Roles & Profiles
-- Target: Development Supabase PostgreSQL
-- ==============================================================================

-- 1. Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. Enumerations
CREATE TYPE user_role_type AS ENUM (
  'patient',
  'doctor',
  'clinic_owner',
  'receptionist',
  'admin',
  'super_admin'
);

CREATE TYPE verification_status_type AS ENUM (
  'unverified',
  'submitted',
  'in_review',
  'verified',
  'rejected'
);

CREATE TYPE gender_type AS ENUM (
  'male',
  'female',
  'other',
  'prefer_not_to_say'
);

-- 3. Profiles table (mirrors auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone VARCHAR(20) UNIQUE,
  email VARCHAR(255) UNIQUE,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  avatar_url TEXT,
  city VARCHAR(100) DEFAULT 'Indore',
  state VARCHAR(100) DEFAULT 'Madhya Pradesh',
  country VARCHAR(50) DEFAULT 'India',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 4. User Roles table (Privilege Separated: users CANNOT self-assign admin/super_admin)
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role user_role_type NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  assigned_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE(user_id, role)
);

-- 5. Patient Profiles
CREATE TABLE IF NOT EXISTS public.patient_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  date_of_birth DATE,
  gender gender_type,
  blood_group VARCHAR(10),
  emergency_contact_name VARCHAR(100),
  emergency_contact_phone VARCHAR(20),
  locality VARCHAR(100) DEFAULT 'Vijay Nagar',
  address_line TEXT,
  pincode VARCHAR(10),
  allergies TEXT[],
  chronic_conditions TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 6. Indexes
CREATE INDEX IF NOT EXISTS idx_profiles_phone ON public.profiles(phone);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON public.user_roles(role);
CREATE INDEX IF NOT EXISTS idx_patient_profiles_user_id ON public.patient_profiles(user_id);

-- 7. Security Helper Functions (SECURITY DEFINER to avoid RLS recursion)
CREATE OR REPLACE FUNCTION public.has_role(target_user_id UUID, required_role user_role_type)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = target_user_id AND role = required_role
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_super()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = auth.uid() AND role IN ('admin', 'super_admin')
  );
$$;

-- 8. Trigger to handle auth.users -> public.profiles & initial role creation
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role user_role_type;
  v_first_name text;
  v_last_name text;
BEGIN
  -- Extract role from metadata, strictly default to 'patient' if privileged role requested maliciously
  v_role := COALESCE(
    CASE 
      WHEN (new.raw_user_meta_data->>'role') = 'doctor' THEN 'doctor'::user_role_type
      WHEN (new.raw_user_meta_data->>'role') = 'clinic_owner' THEN 'clinic_owner'::user_role_type
      ELSE 'patient'::user_role_type
    END,
    'patient'::user_role_type
  );

  v_first_name := COALESCE(new.raw_user_meta_data->>'first_name', 'Patient');
  v_last_name := COALESCE(new.raw_user_meta_data->>'last_name', 'User');

  -- Insert profile
  INSERT INTO public.profiles (id, phone, email, first_name, last_name)
  VALUES (
    new.id,
    new.phone,
    new.email,
    v_first_name,
    v_last_name
  );

  -- Insert user role
  INSERT INTO public.user_roles (user_id, role, is_primary)
  VALUES (new.id, v_role, true);

  -- If patient, automatically create patient_profiles record
  IF v_role = 'patient' THEN
    INSERT INTO public.patient_profiles (user_id, locality)
    VALUES (new.id, COALESCE(new.raw_user_meta_data->>'locality', 'Vijay Nagar'));
  END IF;

  RETURN new;
END;
$$;

-- Attach trigger to auth.users
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 9. Row Level Security (RLS) Policies
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_profiles ENABLE ROW LEVEL SECURITY;

-- profiles RLS:
-- Users can view their own profile; verified doctors/staff can view basic patient info; admins can view all
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT
  USING (
    auth.uid() = id OR public.is_admin_or_super()
  );

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- user_roles RLS:
-- Users can read their own roles. Only admins or system triggers can insert/update/delete.
CREATE POLICY "user_roles_select_own" ON public.user_roles
  FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin_or_super());

CREATE POLICY "user_roles_admin_manage" ON public.user_roles
  FOR ALL
  USING (public.is_admin_or_super())
  WITH CHECK (public.is_admin_or_super());

-- patient_profiles RLS:
CREATE POLICY "patient_profiles_select_own" ON public.patient_profiles
  FOR SELECT
  USING (
    auth.uid() = user_id OR 
    public.is_admin_or_super() OR
    public.has_role(auth.uid(), 'doctor') OR
    public.has_role(auth.uid(), 'receptionist')
  );

CREATE POLICY "patient_profiles_update_own" ON public.patient_profiles
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "patient_profiles_insert_own" ON public.patient_profiles
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);
