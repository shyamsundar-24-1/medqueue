import { supabase } from '../lib/supabaseClient';

export interface DoctorSearchResult {
  doctor_id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  title: string;
  avatar_url: string;
  registration_number: string;
  experience_years: number;
  bio: string;
  consultation_duration_minutes: number;
  regular_fee_paise: number;
  priority_fee_paise: number;
  offers_sunday: boolean;
  offers_after_hours: boolean;
  is_verified: boolean;
  specialties: {
    id: string;
    name: string;
    slug: string;
    is_primary: boolean;
  }[];
  qualifications: {
    id: string;
    degree_name: string;
    institution: string;
    passing_year: number;
  }[];
  clinics: {
    id: string;
    name: string;
    slug: string;
    locality: string;
    address_line1: string;
    city: string;
    phone: string;
    open_sunday: boolean;
    open_after_hours: boolean;
    regular_capacity: number;
    priority_capacity: number;
  }[];
  available_regular_slots_count: number;
  available_priority_slots_count: number;
  next_available_slot_utc: string | null;
  total_count: number;
}

export interface DoctorSearchParams {
  searchQuery?: string;
  specialtySlug?: string;
  locality?: string;
  availableSunday?: boolean;
  availableAfterHours?: boolean;
  minExperience?: number;
  maxFeePaise?: number;
  category?: 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours';
  page?: number;
  pageSize?: number;
}

export interface DoctorDetailData {
  doctor: DoctorSearchResult;
  availabilityRules: {
    id: string;
    day_of_week: number;
    start_time: string;
    end_time: string;
    tier: string;
    slot_duration_minutes: number;
    max_capacity: number;
  }[];
  upcomingSlots: {
    id: string;
    slot_start_utc: string;
    slot_end_utc: string;
    tier: 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours';
    status: 'available' | 'held' | 'booked';
    clinic_id: string;
    clinic_name?: string;
  }[];
}

export interface ClinicDetailData {
  id: string;
  name: string;
  slug: string;
  locality: string;
  address_line1: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email: string | null;
  open_sunday: boolean;
  open_after_hours: boolean;
  is_verified: boolean;
  doctors: DoctorSearchResult[];
}

export interface SpecialtyItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon_name: string | null;
}

export async function searchDoctorsFromDatabase(params: DoctorSearchParams): Promise<{ data: DoctorSearchResult[]; total: number; error?: string }> {
  const page = params.page || 1;
  const pageSize = params.pageSize || 10;
  const offset = (page - 1) * pageSize;

  try {
    // Call the server RPC function
    const { data, error } = await supabase.rpc('search_verified_doctors', {
      p_search_query: params.searchQuery || null,
      p_specialty_slug: params.specialtySlug && params.specialtySlug !== 'all' ? params.specialtySlug : null,
      p_locality: params.locality && params.locality !== 'all' ? params.locality : null,
      p_available_sunday: params.availableSunday || null,
      p_available_after_hours: params.availableAfterHours || null,
      p_min_experience: params.minExperience || null,
      p_max_fee_paise: params.maxFeePaise || null,
      p_category: params.category || null,
      p_limit: pageSize,
      p_offset: offset,
    });

    if (error) {
      return { data: [], total: 0, error: error.message };
    }

    if (!data || data.length === 0) {
      return { data: [], total: 0 };
    }

    const total = data[0]?.total_count || data.length;
    return { data, total: Number(total) };
  } catch (err: any) {
    return { data: [], total: 0, error: err?.message || 'Failed to search doctors' };
  }
}

export async function fetchDoctorDetailById(doctorId: string): Promise<DoctorDetailData | null> {
  try {
    // 1. Fetch Doctor with Profile
    const { data: doc, error: docError } = await supabase
      .from('practitioners')
      .select(`
        id,
        user_id,
        title,
        registration_number,
        registration_council,
        registration_year,
        experience_years,
        bio,
        consultation_duration_minutes,
        regular_fee_paise,
        priority_fee_paise,
        offers_sunday,
        offers_after_hours,
        is_verified,
        profiles (
          first_name,
          last_name,
          avatar_url,
          city,
          state
        )
      `)
      .eq('id', doctorId)
      .eq('is_verified', true)
      .single();

    if (docError || !doc) {
      return null;
    }

    // 2. Fetch specialties
    const { data: specData } = await supabase
      .from('practitioner_specialties')
      .select('is_primary, specialties(id, name, slug)')
      .eq('practitioner_id', doctorId);

    // 3. Fetch qualifications
    const { data: qualData } = await supabase
      .from('qualifications')
      .select('id, degree_name, institution, passing_year')
      .eq('practitioner_id', doctorId);

    // 4. Fetch associated clinics
    const { data: clinicData } = await supabase
      .from('practitioner_clinics')
      .select(`
        regular_capacity_per_day,
        priority_capacity_per_day,
        clinics (
          id,
          name,
          slug,
          locality,
          address_line1,
          city,
          phone,
          open_sunday,
          open_after_hours,
          is_verified
        )
      `)
      .eq('practitioner_id', doctorId)
      .eq('is_active', true)
      .eq('invitation_status', 'accepted');

    // 5. Fetch rules and slots
    const { data: rules } = await supabase
      .from('availability_rules')
      .select('*')
      .eq('practitioner_id', doctorId)
      .eq('is_active', true);

    const { data: slots } = await supabase
      .from('appointment_slots')
      .select('*')
      .eq('practitioner_id', doctorId)
      .eq('status', 'available')
      .gte('slot_start_utc', new Date().toISOString())
      .order('slot_start_utc', { ascending: true })
      .limit(40);

    const profile: any = doc.profiles;
    const verifiedClinics = (clinicData || []).filter(
      (c: any) => Boolean(c.clinics) && c.clinics.is_verified === true
    );
    const verifiedClinicIds = new Set(verifiedClinics.map((c: any) => c.clinics.id));
    const verifiedSlots = (slots || []).filter((s) => verifiedClinicIds.has(s.clinic_id));
    const verifiedRules = (rules || []).filter((r) => verifiedClinicIds.has(r.clinic_id));

    const formattedDoctor: DoctorSearchResult = {
      doctor_id: doc.id,
      user_id: doc.user_id,
      first_name: profile?.first_name || '',
      last_name: profile?.last_name || '',
      title: doc.title,
      avatar_url: profile?.avatar_url || 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?w=300',
      registration_number: doc.registration_number,
      experience_years: doc.experience_years,
      bio: doc.bio || 'Verified Consultant Specialist.',
      consultation_duration_minutes: doc.consultation_duration_minutes,
      regular_fee_paise: doc.regular_fee_paise,
      priority_fee_paise: doc.priority_fee_paise,
      offers_sunday: doc.offers_sunday,
      offers_after_hours: doc.offers_after_hours,
      is_verified: doc.is_verified,
      specialties: (specData || [])
        .filter((s: any) => Boolean(s.specialties))
        .map((s: any) => ({
          id: s.specialties.id,
          name: s.specialties.name,
          slug: s.specialties.slug,
          is_primary: s.is_primary,
        }))
        .sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary))),
      qualifications: qualData || [],
      clinics: verifiedClinics.map((c: any) => ({
        id: c.clinics.id,
        name: c.clinics.name,
        slug: c.clinics.slug,
        locality: c.clinics.locality,
        address_line1: c.clinics.address_line1,
        city: c.clinics.city,
        phone: c.clinics.phone,
        open_sunday: c.clinics.open_sunday,
        open_after_hours: c.clinics.open_after_hours,
        regular_capacity: c.regular_capacity_per_day,
        priority_capacity: c.priority_capacity_per_day,
      })),
      available_regular_slots_count: verifiedSlots.filter(s => s.tier === 'regular').length,
      available_priority_slots_count: verifiedSlots.filter(s => s.tier === 'priority_reserved').length,
      next_available_slot_utc: verifiedSlots[0] ? verifiedSlots[0].slot_start_utc : null,
      total_count: 1,
    };

    return {
      doctor: formattedDoctor,
      availabilityRules: verifiedRules,
      upcomingSlots: verifiedSlots.map(s => ({
        id: s.id,
        slot_start_utc: s.slot_start_utc,
        slot_end_utc: s.slot_end_utc,
        tier: s.tier,
        status: s.status,
        clinic_id: s.clinic_id,
      })),
    };
  } catch (err) {
    console.error('Error fetching doctor details:', err);
    return null;
  }
}

export async function fetchClinicDetailById(clinicId: string): Promise<ClinicDetailData | null> {
  try {
    const { data: clinic, error } = await supabase
      .from('clinics')
      .select('*')
      .eq('id', clinicId)
      .eq('is_verified', true)
      .single();

    if (error || !clinic) {
      return null;
    }

    // Fetch doctors practicing at this clinic
    const { data: practitionerClinics } = await supabase
      .from('practitioner_clinics')
      .select('practitioner_id')
      .eq('clinic_id', clinicId)
      .eq('is_active', true);

    const docIds = (practitionerClinics || []).map(pc => pc.practitioner_id);
    let doctors: DoctorSearchResult[] = [];

    if (docIds.length > 0) {
      const searchRes = await searchDoctorsFromDatabase({ pageSize: 50 });
      doctors = searchRes.data.filter(d => docIds.includes(d.doctor_id));
    }

    return {
      id: clinic.id,
      name: clinic.name,
      slug: clinic.slug,
      locality: clinic.locality,
      address_line1: clinic.address_line1,
      city: clinic.city,
      state: clinic.state,
      pincode: clinic.pincode,
      phone: clinic.phone,
      email: clinic.email,
      open_sunday: clinic.open_sunday,
      open_after_hours: clinic.open_after_hours,
      is_verified: clinic.is_verified,
      doctors,
    };
  } catch (err) {
    console.error('Error fetching clinic detail:', err);
    return null;
  }
}

export async function fetchAllSpecialties(): Promise<SpecialtyItem[]> {
  try {
    const { data, error } = await supabase
      .from('specialties')
      .select('*')
      .eq('is_active', true)
      .order('name');

    if (error || !data) {
      return [];
    }
    return data;
  } catch {
    return [];
  }
}

export type ClinicRushLevel = 'light' | 'busy' | 'heavy';

export interface ClinicLiveQueueStatus {
  currently_serving_token: string | null;
  waiting_checked_in_count: number;
  upcoming_confirmed_count: number;
  completed_today_count: number;
  rush_level: ClinicRushLevel | null;
  external_waiting_count: number | null;
  rush_updated_at: string | null;
  is_rush_fresh: boolean;
  has_opd_today: boolean;
  has_priority_slots_available: boolean;
}

export async function fetchClinicLiveQueueStatus(
  practitionerId: string,
  clinicId: string
): Promise<ClinicLiveQueueStatus | null> {
  try {
    const { data, error } = await supabase.rpc('get_clinic_live_queue_status', {
      p_practitioner_id: practitionerId,
      p_clinic_id: clinicId,
    });
    if (error || !data) return null;
    return {
      currently_serving_token: data.currently_serving_token || null,
      waiting_checked_in_count: Number(data.waiting_checked_in_count || 0),
      upcoming_confirmed_count: Number(data.upcoming_confirmed_count || 0),
      completed_today_count: Number(data.completed_today_count || 0),
      rush_level: (data.rush_level as ClinicRushLevel) || null,
      external_waiting_count:
        data.external_waiting_count === null || data.external_waiting_count === undefined
          ? null
          : Number(data.external_waiting_count),
      rush_updated_at: data.rush_updated_at || null,
      is_rush_fresh: Boolean(data.is_rush_fresh),
      has_opd_today: Boolean(data.has_opd_today),
      has_priority_slots_available: Boolean(data.has_priority_slots_available),
    };
  } catch {
    return null;
  }
}
