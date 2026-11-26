import { supabase } from '../lib/supabaseClient';

export interface AvailabilityRuleItem {
  id: string;
  practitioner_id: string;
  clinic_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  break_start_time?: string | null;
  break_end_time?: string | null;
  tier: 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours';
  slot_duration_minutes: number;
  max_capacity: number;
  is_active: boolean;
}

export interface AvailabilityExceptionItem {
  id: string;
  practitioner_id: string;
  clinic_id: string | null;
  exception_date: string;
  start_time: string | null;
  end_time: string | null;
  is_available: boolean;
  reason: string | null;
}

export interface DoctorSlotItem {
  id: string;
  practitioner_id: string;
  clinic_id: string;
  slot_start_utc: string;
  slot_end_utc: string;
  tier: 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours';
  status: 'available' | 'held' | 'booked' | 'blocked';
  capacity: number;
  booked_count: number;
}

export interface ProviderAppointmentItem {
  id: string;
  appointment_reference: string;
  token_number: string;
  patient_id: string;
  patient_name: string;
  practitioner_id: string;
  doctor_name?: string;
  clinic_id: string;
  clinic_name: string;
  scheduled_start_utc: string;
  scheduled_end_utc: string;
  appointment_status: string;
  payment_status: string;
  tier: string;
  chief_complaint?: string | null;
  cancellation_reason?: string | null;
}

export interface ClinicOperatingHours {
  [day: string]: { open: string; close: string; closed: boolean };
}

/**
 * 1. Fetch full Doctor Workspace (practitioner, profile, specialties, qualifications, clinics)
 */
export async function fetchDoctorWorkspace(userId: string) {
  const { data: doc, error } = await supabase
    .from('practitioners')
    .select(`
      *,
      profiles:user_id (id, first_name, last_name, email, phone, avatar_url, city, state),
      practitioner_specialties (specialty_id, is_primary, specialties (id, name, slug)),
      qualifications (id, degree_name, institution, passing_year),
      practitioner_clinics (
        id, clinic_id, regular_capacity_per_day, priority_capacity_per_day,
        regular_fee_override_paise, priority_fee_override_paise,
        is_active, invitation_status, permissions,
        clinics (id, name, locality, address_line1, phone, is_verified)
      )
    `)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    return { data: null, error: error.message };
  }
  return { data: doc, error: null };
}

export async function createPractitionerProfile(params: {
  userId: string;
  title: string;
  registrationNumber: string;
  registrationCouncil: string;
  registrationYear: number;
  experienceYears: number;
  bio: string;
  regularFeePaise: number;
  priorityFeePaise: number;
}) {
  const { data, error } = await supabase
    .from('practitioners')
    .insert({
      user_id: params.userId,
      title: params.title,
      registration_number: params.registrationNumber,
      registration_council: params.registrationCouncil,
      registration_year: params.registrationYear,
      experience_years: params.experienceYears,
      bio: params.bio,
      regular_fee_paise: params.regularFeePaise,
      priority_fee_paise: params.priorityFeePaise,
      is_verified: false,
      verification_status: 'submitted',
    })
    .select('*')
    .single();

  return { data, error: error?.message || null };
}

export async function updateDoctorProfile(
  practitionerId: string,
  userId: string,
  updates: {
    first_name?: string;
    last_name?: string;
    phone?: string;
    avatar_url?: string;
    title?: string;
    bio?: string;
    experience_years?: number;
    consultation_duration_minutes?: number;
    regular_fee_paise?: number;
    priority_fee_paise?: number;
    offers_sunday?: boolean;
    offers_after_hours?: boolean;
    submitForReview?: boolean;
  }
) {
  if (updates.first_name || updates.last_name || updates.phone || updates.avatar_url) {
    const { error: profErr } = await supabase
      .from('profiles')
      .update({
        ...(updates.first_name ? { first_name: updates.first_name } : {}),
        ...(updates.last_name ? { last_name: updates.last_name } : {}),
        ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
        ...(updates.avatar_url !== undefined ? { avatar_url: updates.avatar_url } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);
    if (profErr) return { error: profErr.message };
  }

  const docPayload: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };
  if (updates.title !== undefined) docPayload.title = updates.title;
  if (updates.bio !== undefined) docPayload.bio = updates.bio;
  if (updates.experience_years !== undefined) docPayload.experience_years = updates.experience_years;
  if (updates.consultation_duration_minutes !== undefined) docPayload.consultation_duration_minutes = updates.consultation_duration_minutes;
  if (updates.regular_fee_paise !== undefined) docPayload.regular_fee_paise = updates.regular_fee_paise;
  if (updates.priority_fee_paise !== undefined) docPayload.priority_fee_paise = updates.priority_fee_paise;
  if (updates.offers_sunday !== undefined) docPayload.offers_sunday = updates.offers_sunday;
  if (updates.offers_after_hours !== undefined) docPayload.offers_after_hours = updates.offers_after_hours;
  if (updates.submitForReview) docPayload.verification_status = 'submitted';

  const { error: docErr } = await supabase
    .from('practitioners')
    .update(docPayload)
    .eq('id', practitionerId);

  return { error: docErr?.message || null };
}

export async function addDoctorQualification(
  practitionerId: string,
  degreeName: string,
  institution: string,
  passingYear: number
) {
  const { data, error } = await supabase
    .from('qualifications')
    .insert({
      practitioner_id: practitionerId,
      degree_name: degreeName,
      institution,
      passing_year: passingYear,
    })
    .select('*')
    .single();
  return { data, error: error?.message || null };
}

export async function removeDoctorQualification(qualificationId: string) {
  const { error } = await supabase.from('qualifications').delete().eq('id', qualificationId);
  return { error: error?.message || null };
}

export async function setDoctorSpecialty(practitionerId: string, specialtyId: string, isPrimary = true) {
  const { error } = await supabase
    .from('practitioner_specialties')
    .upsert({ practitioner_id: practitionerId, specialty_id: specialtyId, is_primary: isPrimary });
  return { error: error?.message || null };
}

export async function removeDoctorSpecialty(practitionerId: string, specialtyId: string) {
  const { error } = await supabase
    .from('practitioner_specialties')
    .delete()
    .eq('practitioner_id', practitionerId)
    .eq('specialty_id', specialtyId);
  return { error: error?.message || null };
}

/**
 * 2. Doctor Availability & Slot Management
 */
export async function fetchDoctorAvailabilityRules(practitionerId: string): Promise<AvailabilityRuleItem[]> {
  const { data } = await supabase
    .from('availability_rules')
    .select('*')
    .eq('practitioner_id', practitionerId)
    .order('day_of_week', { ascending: true })
    .order('start_time', { ascending: true });
  return (data || []) as AvailabilityRuleItem[];
}

export async function createAvailabilityRule(rule: Omit<AvailabilityRuleItem, 'id'>) {
  const { data, error } = await supabase
    .from('availability_rules')
    .insert(rule)
    .select('*')
    .single();
  return { data, error: error?.message || null };
}

export async function deleteAvailabilityRule(ruleId: string) {
  const { error } = await supabase.from('availability_rules').delete().eq('id', ruleId);
  return { error: error?.message || null };
}

export async function fetchAvailabilityExceptions(practitionerId: string): Promise<AvailabilityExceptionItem[]> {
  const { data } = await supabase
    .from('availability_exceptions')
    .select('*')
    .eq('practitioner_id', practitionerId)
    .order('exception_date', { ascending: true });
  return (data || []) as AvailabilityExceptionItem[];
}

export async function createAvailabilityException(exc: Omit<AvailabilityExceptionItem, 'id'>) {
  const { data, error } = await supabase
    .from('availability_exceptions')
    .insert(exc)
    .select('*')
    .single();
  return { data, error: error?.message || null };
}

export async function deleteAvailabilityException(exceptionId: string) {
  const { error } = await supabase.from('availability_exceptions').delete().eq('id', exceptionId);
  return { error: error?.message || null };
}

export async function generateSlotsFromRules(
  practitionerId: string,
  clinicId: string,
  startDate: string,
  endDate: string
) {
  const { data, error } = await supabase.rpc('generate_slots_from_rules', {
    p_practitioner_id: practitionerId,
    p_clinic_id: clinicId,
    p_start_date: startDate,
    p_end_date: endDate,
  });
  return { data, error: error?.message || null };
}

export async function fetchDoctorSlots(practitionerId: string): Promise<DoctorSlotItem[]> {
  const { data } = await supabase
    .from('appointment_slots')
    .select('*')
    .eq('practitioner_id', practitionerId)
    .gte('slot_start_utc', new Date(Date.now() - 86400000).toISOString())
    .order('slot_start_utc', { ascending: true })
    .limit(100);
  return (data || []) as DoctorSlotItem[];
}

export async function updateSlotCapacityOrStatus(
  slotId: string,
  newCapacity?: number,
  newStatus?: 'available' | 'blocked'
) {
  const { data, error } = await supabase.rpc('update_slot_capacity_or_status', {
    p_slot_id: slotId,
    p_new_capacity: newCapacity ?? null,
    p_new_status: newStatus ?? null,
  });
  return { data, error: error?.message || null };
}

/**
 * 3. Doctor & Clinic Appointments
 */
export async function fetchProviderAppointments(filter: {
  practitionerId?: string;
  clinicId?: string;
}): Promise<ProviderAppointmentItem[]> {
  let query = supabase
    .from('appointments')
    .select(`
      id, appointment_reference, token_number, patient_id, practitioner_id, clinic_id,
      scheduled_start_utc, scheduled_end_utc, appointment_status, payment_status, tier,
      chief_complaint, cancellation_reason,
      profiles:patient_id (first_name, last_name),
      clinics:clinic_id (name),
      practitioners:practitioner_id (title, profiles:user_id (first_name, last_name))
    `)
    .order('scheduled_start_utc', { ascending: true })
    .limit(100);

  if (filter.practitionerId) query = query.eq('practitioner_id', filter.practitionerId);
  if (filter.clinicId) query = query.eq('clinic_id', filter.clinicId);

  const { data, error } = await query;
  if (error || !data) return [];

  return data.map((row: any) => ({
    id: row.id,
    appointment_reference: row.appointment_reference,
    token_number: row.token_number,
    patient_id: row.patient_id,
    patient_name: row.profiles ? `${row.profiles.first_name} ${row.profiles.last_name}`.trim() : 'Patient',
    practitioner_id: row.practitioner_id,
    doctor_name: row.practitioners
      ? `${row.practitioners.title || 'Dr.'} ${row.practitioners.profiles?.first_name || ''} ${row.practitioners.profiles?.last_name || ''}`.trim()
      : 'Doctor',
    clinic_id: row.clinic_id,
    clinic_name: row.clinics?.name || 'Clinic',
    scheduled_start_utc: row.scheduled_start_utc,
    scheduled_end_utc: row.scheduled_end_utc,
    appointment_status: row.appointment_status,
    payment_status: row.payment_status,
    tier: row.tier,
    chief_complaint: row.chief_complaint,
    cancellation_reason: row.cancellation_reason,
  }));
}

export async function updateAppointmentProgress(
  appointmentId: string,
  newStatus: 'checked_in' | 'in_consultation' | 'completed' | 'cancelled_by_doctor' | 'no_show',
  reason?: string
) {
  const { data, error } = await supabase.rpc('update_appointment_progress', {
    p_appointment_id: appointmentId,
    p_new_status: newStatus,
    p_reason: reason ?? null,
  });
  return { data, error: error?.message || null };
}

/**
 * 4. Clinic Workspace, Profile, Associations & Staff
 */
export async function fetchClinicWorkspace(ownerUserId: string) {
  const { data: clinics, error } = await supabase
    .from('clinics')
    .select(`
      *,
      practitioner_clinics (
        id, practitioner_id, regular_capacity_per_day, priority_capacity_per_day,
        is_active, invitation_status, permissions,
        practitioners (
          id, title, registration_number, experience_years, regular_fee_paise, priority_fee_paise, is_verified,
          profiles:user_id (first_name, last_name, avatar_url)
        )
      ),
      clinic_members (
        id, user_id, clinic_role, is_active, created_at,
        profiles:user_id (first_name, last_name, email, phone)
      )
    `)
    .eq('owner_id', ownerUserId);

  if (error) return { data: [], error: error.message };
  return { data: clinics || [], error: null };
}

export async function createClinicProfile(params: {
  ownerId: string;
  name: string;
  locality: string;
  addressLine1: string;
  phone: string;
  email?: string;
  description?: string;
}) {
  const slug = `${params.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;
  const { data, error } = await supabase
    .from('clinics')
    .insert({
      owner_id: params.ownerId,
      name: params.name,
      slug,
      locality: params.locality,
      address_line1: params.addressLine1,
      phone: params.phone,
      email: params.email || null,
      description: params.description || null,
      is_verified: false,
      verification_status: 'submitted',
    })
    .select('*')
    .single();
  return { data, error: error?.message || null };
}

export async function updateClinicProfile(
  clinicId: string,
  updates: {
    name?: string;
    description?: string;
    address_line1?: string;
    locality?: string;
    pincode?: string;
    phone?: string;
    email?: string;
    open_sunday?: boolean;
    open_after_hours?: boolean;
    operating_hours?: ClinicOperatingHours;
  }
) {
  const { error } = await supabase
    .from('clinics')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', clinicId);
  return { error: error?.message || null };
}

export async function searchAvailablePractitionersForClinic() {
  const { data } = await supabase
    .from('practitioners')
    .select('id, title, registration_number, experience_years, profiles:user_id (first_name, last_name)')
    .eq('is_verified', true)
    .limit(50);
  return data || [];
}

export async function inviteDoctorToClinic(params: {
  clinicId: string;
  practitionerId: string;
  invitedBy: string;
  regularCapacity: number;
  priorityCapacity: number;
}) {
  const { data, error } = await supabase
    .from('practitioner_clinics')
    .upsert(
      {
        clinic_id: params.clinicId,
        practitioner_id: params.practitionerId,
        invited_by: params.invitedBy,
        regular_capacity_per_day: params.regularCapacity,
        priority_capacity_per_day: params.priorityCapacity,
        invitation_status: 'pending',
        is_active: true,
      },
      { onConflict: 'practitioner_id,clinic_id' }
    )
    .select('*')
    .single();
  return { data, error: error?.message || null };
}

export async function respondToClinicInvitation(
  associationId: string,
  status: 'accepted' | 'rejected' | 'removed'
) {
  const { error } = await supabase
    .from('practitioner_clinics')
    .update({
      invitation_status: status,
      is_active: status === 'accepted',
    })
    .eq('id', associationId);
  return { error: error?.message || null };
}

export async function updateDoctorClinicCapacity(
  associationId: string,
  regularCapacity: number,
  priorityCapacity: number,
  permissions?: Record<string, boolean>
) {
  const payload: Record<string, any> = {
    regular_capacity_per_day: regularCapacity,
    priority_capacity_per_day: priorityCapacity,
  };
  if (permissions) payload.permissions = permissions;

  const { error } = await supabase
    .from('practitioner_clinics')
    .update(payload)
    .eq('id', associationId);
  return { error: error?.message || null };
}

export async function addClinicStaffByEmail(clinicId: string, email: string, clinicRole: string) {
  const { data: prof, error: profErr } = await supabase
    .from('profiles')
    .select('id')
    .eq('email', email.trim().toLowerCase())
    .maybeSingle();

  if (profErr || !prof) {
    return { error: 'No registered CareConnect user found with that email address.' };
  }

  const { error } = await supabase
    .from('clinic_members')
    .upsert(
      {
        clinic_id: clinicId,
        user_id: prof.id,
        clinic_role: clinicRole,
        is_active: true,
      },
      { onConflict: 'clinic_id,user_id' }
    );
  return { error: error?.message || null };
}

export async function toggleClinicStaffActive(memberId: string, isActive: boolean) {
  const { error } = await supabase
    .from('clinic_members')
    .update({ is_active: isActive })
    .eq('id', memberId);
  return { error: error?.message || null };
}
