-- ==============================================================================
-- MIGRATION 02: Organizations, Clinics, Practitioners & Qualifications
-- Target: Development Supabase PostgreSQL
-- ==============================================================================

-- 1. Provider Organizations (e.g., Hospital Networks, Polyclinic groups)
CREATE TABLE IF NOT EXISTS public.provider_organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(255) UNIQUE NOT NULL,
  registration_number VARCHAR(100),
  gstin VARCHAR(50),
  support_email VARCHAR(255),
  support_phone VARCHAR(20),
  is_verified BOOLEAN NOT NULL DEFAULT false,
  verification_status verification_status_type NOT NULL DEFAULT 'unverified',
  owner_id UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 2. Organization Members
CREATE TABLE IF NOT EXISTS public.organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.provider_organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_role VARCHAR(50) NOT NULL DEFAULT 'manager', -- 'owner', 'manager', 'accountant'
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE(organization_id, user_id)
);

-- 3. Clinics (Physical locations in Indore)
CREATE TABLE IF NOT EXISTS public.clinics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.provider_organizations(id) ON DELETE SET NULL,
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(255) UNIQUE NOT NULL,
  locality VARCHAR(100) NOT NULL DEFAULT 'Vijay Nagar', -- Indore Localities: Vijay Nagar, Palasia, etc.
  address_line1 TEXT NOT NULL,
  address_line2 TEXT,
  city VARCHAR(100) NOT NULL DEFAULT 'Indore',
  state VARCHAR(100) NOT NULL DEFAULT 'Madhya Pradesh',
  pincode VARCHAR(10) NOT NULL DEFAULT '452010',
  latitude NUMERIC(10, 7),
  longitude NUMERIC(10, 7),
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(255),
  open_sunday BOOLEAN NOT NULL DEFAULT false,
  open_after_hours BOOLEAN NOT NULL DEFAULT false,
  max_priority_token_ratio NUMERIC(3, 2) NOT NULL DEFAULT 0.20, -- Platform guardrail: max 20% priority tokens
  is_verified BOOLEAN NOT NULL DEFAULT false,
  verification_status verification_status_type NOT NULL DEFAULT 'unverified',
  owner_id UUID NOT NULL REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 4. Clinic Members (Staff, Receptionists, Clinic Managers)
CREATE TABLE IF NOT EXISTS public.clinic_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  clinic_role VARCHAR(50) NOT NULL DEFAULT 'receptionist', -- 'owner', 'manager', 'receptionist', 'nurse'
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE(clinic_id, user_id)
);

-- 5. Practitioners (Doctors)
CREATE TABLE IF NOT EXISTS public.practitioners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  title VARCHAR(50) NOT NULL DEFAULT 'Dr.',
  registration_number VARCHAR(100) NOT NULL, -- MP Medical Council registration
  registration_council VARCHAR(100) NOT NULL DEFAULT 'Madhya Pradesh Medical Council',
  registration_year INTEGER NOT NULL,
  experience_years INTEGER NOT NULL DEFAULT 5,
  bio TEXT,
  consultation_duration_minutes INTEGER NOT NULL DEFAULT 15,
  regular_fee_paise INTEGER NOT NULL DEFAULT 60000, -- 600 INR in paise
  priority_fee_paise INTEGER NOT NULL DEFAULT 120000, -- 1200 INR in paise
  offers_sunday BOOLEAN NOT NULL DEFAULT false,
  offers_after_hours BOOLEAN NOT NULL DEFAULT false,
  offers_home_visit BOOLEAN NOT NULL DEFAULT false,
  offers_teleconsult BOOLEAN NOT NULL DEFAULT false,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  verification_status verification_status_type NOT NULL DEFAULT 'unverified',
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 6. Specialties
CREATE TABLE IF NOT EXISTS public.specialties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) UNIQUE NOT NULL,
  slug VARCHAR(100) UNIQUE NOT NULL,
  description TEXT,
  icon_name VARCHAR(50) DEFAULT 'stethoscope',
  is_active BOOLEAN NOT NULL DEFAULT true
);

-- 7. Practitioner Specialties (M:N)
CREATE TABLE IF NOT EXISTS public.practitioner_specialties (
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  specialty_id UUID NOT NULL REFERENCES public.specialties(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (practitioner_id, specialty_id)
);

-- 8. Qualifications (Degrees, Fellowships)
CREATE TABLE IF NOT EXISTS public.qualifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  degree_name VARCHAR(100) NOT NULL, -- MBBS, MD, MS, DM, MCh
  institution VARCHAR(255) NOT NULL,
  passing_year INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 9. Practitioner Clinics (M:N with schedule and capacity cap overrides)
CREATE TABLE IF NOT EXISTS public.practitioner_clinics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id UUID NOT NULL REFERENCES public.practitioners(id) ON DELETE CASCADE,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  regular_capacity_per_day INTEGER NOT NULL DEFAULT 20,
  priority_capacity_per_day INTEGER NOT NULL DEFAULT 5, -- Must satisfy priority_cap <= 0.20 * total
  regular_fee_override_paise INTEGER,
  priority_fee_override_paise INTEGER,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE(practitioner_id, clinic_id)
);

-- 10. Verification Documents (STRICT PRIVATE: Medical licenses, certificates, clinic permits)
CREATE TABLE IF NOT EXISTS public.verification_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id UUID NOT NULL REFERENCES public.profiles(id),
  practitioner_id UUID REFERENCES public.practitioners(id) ON DELETE CASCADE,
  clinic_id UUID REFERENCES public.clinics(id) ON DELETE CASCADE,
  document_type VARCHAR(50) NOT NULL, -- 'mci_certificate', 'clinic_establishment_license', 'id_proof'
  storage_path TEXT NOT NULL, -- Private Supabase Storage bucket path
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  verification_status verification_status_type NOT NULL DEFAULT 'submitted',
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewer_notes TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  reviewed_at TIMESTAMPTZ
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_clinics_locality ON public.clinics(locality);
CREATE INDEX IF NOT EXISTS idx_clinics_owner ON public.clinics(owner_id);
CREATE INDEX IF NOT EXISTS idx_practitioners_user ON public.practitioners(user_id);
CREATE INDEX IF NOT EXISTS idx_practitioners_reg ON public.practitioners(registration_number);
CREATE INDEX IF NOT EXISTS idx_practitioners_verified ON public.practitioners(is_verified);
CREATE INDEX IF NOT EXISTS idx_verification_docs_uploader ON public.verification_documents(uploader_id);
CREATE INDEX IF NOT EXISTS idx_verification_docs_practitioner ON public.verification_documents(practitioner_id);

-- Row Level Security (RLS)
ALTER TABLE public.provider_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practitioners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practitioner_specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qualifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practitioner_clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_documents ENABLE ROW LEVEL SECURITY;

-- Public / Verified Directory Read policies:
CREATE POLICY "specialties_public_read" ON public.specialties FOR SELECT USING (true);
CREATE POLICY "practitioners_public_read" ON public.practitioners FOR SELECT USING (is_verified = true OR user_id = auth.uid() OR public.is_admin_or_super());
CREATE POLICY "clinics_public_read" ON public.clinics FOR SELECT USING (is_verified = true OR owner_id = auth.uid() OR public.is_admin_or_super());
CREATE POLICY "practitioner_specialties_read" ON public.practitioner_specialties FOR SELECT USING (true);
CREATE POLICY "qualifications_read" ON public.qualifications FOR SELECT USING (true);
CREATE POLICY "practitioner_clinics_read" ON public.practitioner_clinics FOR SELECT USING (true);

-- Clinic Owner / Doctor update policies:
CREATE POLICY "practitioners_manage_own" ON public.practitioners 
  FOR ALL USING (user_id = auth.uid() OR public.is_admin_or_super())
  WITH CHECK (user_id = auth.uid() OR public.is_admin_or_super());

CREATE POLICY "clinics_manage_own" ON public.clinics
  FOR ALL USING (owner_id = auth.uid() OR public.is_admin_or_super())
  WITH CHECK (owner_id = auth.uid() OR public.is_admin_or_super());

-- STRICT SECURITY FOR VERIFICATION DOCUMENTS (Rule #11):
-- Only document owner or Admin/SuperAdmin can read or write. No public read.
CREATE POLICY "verification_documents_owner_select" ON public.verification_documents
  FOR SELECT
  USING (uploader_id = auth.uid() OR public.is_admin_or_super());

CREATE POLICY "verification_documents_owner_insert" ON public.verification_documents
  FOR INSERT
  WITH CHECK (uploader_id = auth.uid());

CREATE POLICY "verification_documents_admin_update" ON public.verification_documents
  FOR UPDATE
  USING (public.is_admin_or_super())
  WITH CHECK (public.is_admin_or_super());
