-- ==============================================================================
-- MIGRATION 09: Corrective Audit Migration — Demo Data Labeling & Category Filter Fix
-- Target: Development Supabase PostgreSQL
-- ==============================================================================

-- 1. Ensure all synthetic / generated seed records are clearly marked as DEMO / TEST DATA
UPDATE public.practitioners
SET 
  bio = bio || ' [NOTICE: DEMO / TEST DATA - For Development Platform Testing Only]',
  registration_council = 'DEMO - Madhya Pradesh Medical Council'
WHERE bio NOT LIKE '%[NOTICE: DEMO%';

UPDATE public.clinics
SET 
  name = name || ' [DEMO CLINIC]'
WHERE name NOT LIKE '%[DEMO CLINIC]%';

-- 2. Update search_verified_doctors to support p_category filter on slot tier
CREATE OR REPLACE FUNCTION public.search_verified_doctors(
  p_search_query TEXT DEFAULT NULL,
  p_specialty_slug TEXT DEFAULT NULL,
  p_locality TEXT DEFAULT NULL,
  p_available_sunday BOOLEAN DEFAULT NULL,
  p_available_after_hours BOOLEAN DEFAULT NULL,
  p_min_experience INTEGER DEFAULT NULL,
  p_max_fee_paise INTEGER DEFAULT NULL,
  p_category appointment_tier_type DEFAULT NULL,
  p_limit INTEGER DEFAULT 20,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  doctor_id UUID,
  user_id UUID,
  first_name VARCHAR,
  last_name VARCHAR,
  title VARCHAR,
  avatar_url TEXT,
  registration_number VARCHAR,
  experience_years INTEGER,
  bio TEXT,
  consultation_duration_minutes INTEGER,
  regular_fee_paise INTEGER,
  priority_fee_paise INTEGER,
  offers_sunday BOOLEAN,
  offers_after_hours BOOLEAN,
  is_verified BOOLEAN,
  specialties JSONB,
  qualifications JSONB,
  clinics JSONB,
  available_regular_slots_count BIGINT,
  available_priority_slots_count BIGINT,
  next_available_slot_utc TIMESTAMPTZ,
  total_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH filtered_docs AS (
    SELECT 
      doc.id AS f_doc_id,
      doc.user_id AS f_user_id,
      p.first_name AS f_first_name,
      p.last_name AS f_last_name,
      doc.title AS f_title,
      p.avatar_url AS f_avatar_url,
      doc.registration_number AS f_reg_num,
      doc.experience_years AS f_exp_years,
      doc.bio AS f_bio,
      doc.consultation_duration_minutes AS f_duration,
      doc.regular_fee_paise AS f_regular_fee,
      doc.priority_fee_paise AS f_priority_fee,
      doc.offers_sunday AS f_sunday,
      doc.offers_after_hours AS f_after_hours,
      doc.is_verified AS f_verified,
      
      -- Specialties aggregate
      (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'slug', s.slug,
          'is_primary', ps.is_primary
        )), '[]'::jsonb)
        FROM public.practitioner_specialties ps
        JOIN public.specialties s ON s.id = ps.specialty_id
        WHERE ps.practitioner_id = doc.id
      ) AS f_specialties,
      
      -- Qualifications aggregate
      (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', q.id,
          'degree_name', q.degree_name,
          'institution', q.institution,
          'passing_year', q.passing_year
        )), '[]'::jsonb)
        FROM public.qualifications q
        WHERE q.practitioner_id = doc.id
      ) AS f_qualifications,
      
      -- Clinics aggregate
      (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'slug', c.slug,
          'locality', c.locality,
          'address_line1', c.address_line1,
          'city', c.city,
          'phone', c.phone,
          'open_sunday', c.open_sunday,
          'open_after_hours', c.open_after_hours,
          'regular_capacity', pc.regular_capacity_per_day,
          'priority_capacity', pc.priority_capacity_per_day
        )), '[]'::jsonb)
        FROM public.practitioner_clinics pc
        JOIN public.clinics c ON c.id = pc.clinic_id
        WHERE pc.practitioner_id = doc.id AND pc.is_active = true
      ) AS f_clinics,
      
      -- Available upcoming slots counts
      (
        SELECT COUNT(*) 
        FROM public.appointment_slots sl
        WHERE sl.practitioner_id = doc.id 
          AND sl.status = 'available'
          AND sl.tier = 'regular'
          AND sl.slot_start_utc >= timezone('utc', now())
      ) AS f_reg_slots,
      
      (
        SELECT COUNT(*) 
        FROM public.appointment_slots sl
        WHERE sl.practitioner_id = doc.id 
          AND sl.status = 'available'
          AND sl.tier = 'priority_reserved'
          AND sl.slot_start_utc >= timezone('utc', now())
      ) AS f_prio_slots,
      
      (
        SELECT MIN(sl.slot_start_utc)
        FROM public.appointment_slots sl
        WHERE sl.practitioner_id = doc.id 
          AND sl.status = 'available'
          AND sl.slot_start_utc >= timezone('utc', now())
      ) AS f_next_slot

    FROM public.practitioners doc
    JOIN public.profiles p ON p.id = doc.user_id
    WHERE doc.is_verified = true
      -- Search query match
      AND (
        p_search_query IS NULL OR btrim(p_search_query) = '' OR
        (p.first_name || ' ' || p.last_name) ILIKE '%' || p_search_query || '%' OR
        doc.title || ' ' || p.first_name || ' ' || p.last_name ILIKE '%' || p_search_query || '%' OR
        EXISTS (
          SELECT 1 FROM public.practitioner_specialties ps2
          JOIN public.specialties s2 ON s2.id = ps2.specialty_id
          WHERE ps2.practitioner_id = doc.id AND s2.name ILIKE '%' || p_search_query || '%'
        ) OR
        EXISTS (
          SELECT 1 FROM public.practitioner_clinics pc2
          JOIN public.clinics c2 ON c2.id = pc2.clinic_id
          WHERE pc2.practitioner_id = doc.id AND (c2.name ILIKE '%' || p_search_query || '%' OR c2.locality ILIKE '%' || p_search_query || '%')
        )
      )
      -- Specialty filter
      AND (
        p_specialty_slug IS NULL OR p_specialty_slug = 'all' OR
        EXISTS (
          SELECT 1 FROM public.practitioner_specialties ps3
          JOIN public.specialties s3 ON s3.id = ps3.specialty_id
          WHERE ps3.practitioner_id = doc.id AND (s3.slug = p_specialty_slug OR s3.name ILIKE p_specialty_slug)
        )
      )
      -- Locality filter
      AND (
        p_locality IS NULL OR p_locality = 'all' OR
        EXISTS (
          SELECT 1 FROM public.practitioner_clinics pc3
          JOIN public.clinics c3 ON c3.id = pc3.clinic_id
          WHERE pc3.practitioner_id = doc.id AND c3.locality ILIKE '%' || p_locality || '%'
        )
      )
      -- Sunday availability
      AND (p_available_sunday IS NULL OR p_available_sunday = false OR doc.offers_sunday = true)
      -- After hours availability
      AND (p_available_after_hours IS NULL OR p_available_after_hours = false OR doc.offers_after_hours = true)
      -- Minimum experience
      AND (p_min_experience IS NULL OR doc.experience_years >= p_min_experience)
      -- Maximum fee filter
      AND (p_max_fee_paise IS NULL OR doc.regular_fee_paise <= p_max_fee_paise)
      -- Tier category filter (Filter doctors who offer available slots of this specific tier)
      AND (
        p_category IS NULL OR
        EXISTS (
          SELECT 1 FROM public.appointment_slots sl_cat
          WHERE sl_cat.practitioner_id = doc.id
            AND sl_cat.status = 'available'
            AND sl_cat.tier = p_category
            AND sl_cat.slot_start_utc >= timezone('utc', now())
        )
      )
  ),
  counted AS (
    SELECT COUNT(*) AS total FROM filtered_docs
  )
  SELECT 
    fd.f_doc_id,
    fd.f_user_id,
    fd.f_first_name,
    fd.f_last_name,
    fd.f_title,
    fd.f_avatar_url,
    fd.f_reg_num,
    fd.f_exp_years,
    fd.f_bio,
    fd.f_duration,
    fd.f_regular_fee,
    fd.f_priority_fee,
    fd.f_sunday,
    fd.f_after_hours,
    fd.f_verified,
    fd.f_specialties,
    fd.f_qualifications,
    fd.f_clinics,
    fd.f_reg_slots,
    fd.f_prio_slots,
    fd.f_next_slot,
    c.total
  FROM filtered_docs fd
  CROSS JOIN counted c
  ORDER BY fd.f_next_slot ASC NULLS LAST, fd.f_exp_years DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$$;
