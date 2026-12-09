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
  patient_id: string | null;
  patient_name: string;
  patient_phone?: string | null;
  booking_source?: 'app' | 'phone' | 'walk_in';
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
        clinics (id, owner_id, name, locality, address_line1, phone, is_verified, staff_invite_code)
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
  offersSunday?: boolean;
  offersAfterHours?: boolean;
  avatarUrl?: string;
  specialtyIds?: string[];
  qualifications?: { degreeName: string; institution: string; passingYear: number }[];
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
      offers_sunday: Boolean(params.offersSunday),
      offers_after_hours: Boolean(params.offersAfterHours),
      is_verified: false,
      verification_status: 'submitted',
    })
    .select('*')
    .single();

  if (error || !data) {
    return { data, error: error?.message || 'Could not create practitioner profile.' };
  }

  if (params.avatarUrl && params.avatarUrl.trim()) {
    const { error: avatarErr } = await supabase
      .from('profiles')
      .update({
        avatar_url: params.avatarUrl.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.userId);
    if (avatarErr) {
      return { data, error: avatarErr.message };
    }
  }

  const uniqueSpecIds = Array.from(new Set((params.specialtyIds || []).filter(Boolean)));
  if (uniqueSpecIds.length > 0) {
    const { error: specErr } = await supabase
      .from('practitioner_specialties')
      .upsert(
        uniqueSpecIds.map((specialtyId, index) => ({
          practitioner_id: data.id,
          specialty_id: specialtyId,
          is_primary: index === 0,
        }))
      );
    if (specErr) {
      return { data, error: specErr.message };
    }
  }

  const validQuals = (params.qualifications || []).filter(
    (q) => q.degreeName.trim() && q.institution.trim()
  );
  if (validQuals.length > 0) {
    const { error: qualErr } = await supabase
      .from('qualifications')
      .insert(
        validQuals.map((q) => ({
          practitioner_id: data.id,
          degree_name: q.degreeName.trim(),
          institution: q.institution.trim(),
          passing_year: Number(q.passingYear) || new Date().getFullYear(),
        }))
      );
    if (qualErr) {
      return { data, error: qualErr.message };
    }
  }

  return { data, error: null };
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
  if (
    updates.first_name !== undefined ||
    updates.last_name !== undefined ||
    updates.phone !== undefined ||
    updates.avatar_url !== undefined
  ) {
    const { error: profErr } = await supabase
      .from('profiles')
      .update({
        ...(updates.first_name ? { first_name: updates.first_name } : {}),
        ...(updates.last_name ? { last_name: updates.last_name } : {}),
        ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
        ...(updates.avatar_url !== undefined
          ? { avatar_url: updates.avatar_url.trim() || null }
          : {}),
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
  const { error: rpcErr } = await supabase.rpc('delete_availability_rule_and_unbooked_slots', {
    p_rule_id: ruleId,
  });
  if (!rpcErr) {
    return { error: null };
  }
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

export async function blockFullDayLeave(
  practitionerId: string,
  clinicId: string | null,
  exceptionDate: string,
  reason?: string
): Promise<{
  data: { blocked_slots_count: number; existing_booked_count: number } | null;
  error: string | null;
}> {
  const { data, error } = await supabase.rpc('block_full_day_leave', {
    p_practitioner_id: practitionerId,
    p_clinic_id: clinicId,
    p_exception_date: exceptionDate,
    p_reason: reason || 'Personal Leave / Holiday',
  });

  if (!error) {
    return {
      data: {
        blocked_slots_count: Number(data?.blocked_slots_count || 0),
        existing_booked_count: Number(data?.existing_booked_count || 0),
      },
      error: null,
    };
  }

  // Fallback if migration 27 has not been run yet
  const fallback = await createAvailabilityException({
    practitioner_id: practitionerId,
    clinic_id: clinicId,
    exception_date: exceptionDate,
    start_time: null,
    end_time: null,
    is_available: false,
    reason: reason || 'Personal Leave / Holiday',
  });
  return {
    data: fallback.error ? null : { blocked_slots_count: 0, existing_booked_count: 0 },
    error: fallback.error,
  };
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

export async function clearUnbookedSlots(practitionerId: string, clinicId?: string | null) {
  const { data, error } = await supabase.rpc('clear_unbooked_slots', {
    p_practitioner_id: practitionerId,
    p_clinic_id: clinicId || null,
  });
  return {
    data: data as { success: boolean; deleted_slots_count: number } | null,
    error: error?.message || null,
  };
}

export async function fetchDoctorSlots(practitionerId: string): Promise<DoctorSlotItem[]> {
  const { data } = await supabase
    .from('appointment_slots')
    .select('*')
    .eq('practitioner_id', practitionerId)
    .gte('slot_start_utc', new Date(Date.now() - 15 * 60 * 1000).toISOString())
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
  try {
    if (filter.practitionerId || filter.clinicId) {
      await supabase.rpc('expire_past_appointments', {
        p_practitioner_id: filter.practitionerId || null,
        p_clinic_id: filter.clinicId || null,
        p_patient_id: null,
      });
    }
  } catch {
    // Non-fatal fallback if migration 31 has not been applied yet
  }

  let query = supabase
    .from('appointments')
    .select(`
      id, appointment_reference, token_number, patient_id, practitioner_id, clinic_id,
      scheduled_start_utc, scheduled_end_utc, appointment_status, payment_status, tier,
      booking_source, walkin_patient_name, walkin_patient_phone,
      chief_complaint, cancellation_reason,
      profiles:patient_id (first_name, last_name, phone),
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
    patient_id: row.patient_id || null,
    patient_name:
      (row.walkin_patient_name && String(row.walkin_patient_name).trim()) ||
      (row.profiles ? `${row.profiles.first_name} ${row.profiles.last_name}`.trim() : 'Patient'),
    patient_phone:
      (row.walkin_patient_phone && String(row.walkin_patient_phone).trim()) ||
      row.profiles?.phone ||
      null,
    booking_source: (row.booking_source || 'app') as 'app' | 'phone' | 'walk_in',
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

export async function createClinicDeskBooking(params: {
  slotId: string;
  patientName: string;
  patientPhone: string;
  bookingSource: 'phone' | 'walk_in';
  checkInNow?: boolean;
}) {
  const { data, error } = await supabase.rpc('create_clinic_desk_booking', {
    p_slot_id: params.slotId,
    p_patient_name: params.patientName.trim(),
    p_patient_phone: params.patientPhone.trim(),
    p_booking_source: params.bookingSource,
    p_check_in_now: Boolean(params.checkInNow),
  });
  return {
    data: data as {
      success: boolean;
      appointment_id: string;
      appointment_reference: string;
      token_number: string;
      booking_source: 'phone' | 'walk_in';
    } | null,
    error: error?.message || null,
  };
}

export async function updateClinicRushStatus(params: {
  practitionerId: string;
  clinicId: string;
  rushLevel: 'light' | 'busy' | 'heavy' | null;
  externalWaitingCount?: number | null;
}) {
  const { data, error } = await supabase.rpc('update_clinic_rush_status', {
    p_practitioner_id: params.practitionerId,
    p_clinic_id: params.clinicId,
    p_rush_level: params.rushLevel,
    p_external_waiting_count:
      params.externalWaitingCount === undefined ? null : params.externalWaitingCount,
  });
  return {
    data: data as {
      success: boolean;
      rush_level: 'light' | 'busy' | 'heavy' | null;
      external_waiting_count: number | null;
      rush_updated_at: string | null;
    } | null,
    error: error?.message || null,
  };
}

/**
 * 4. Doctor Practice Clinic Setup & Invitations
 */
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

export interface SystemClinicItem {
  id: string;
  owner_id: string | null;
  name: string;
  locality: string;
  address_line1: string;
  phone: string | null;
}

export interface ClinicJoinRequestItem {
  id: string;
  clinic_id: string;
  clinic_name: string;
  clinic_locality: string;
  practitioner_id: string;
  doctor_name: string;
  registration_number: string;
  registration_council: string;
  doctor_email: string;
  created_at: string;
}

export async function fetchAllSystemClinics(): Promise<SystemClinicItem[]> {
  const { data: rpcData, error: rpcErr } = await supabase.rpc('list_clinics_for_doctor_linking');
  if (!rpcErr && Array.isArray(rpcData)) {
    return rpcData as SystemClinicItem[];
  }
  const { data } = await supabase
    .from('clinics')
    .select('id, owner_id, name, locality, address_line1, phone')
    .order('name', { ascending: true });
  return (data || []) as SystemClinicItem[];
}

export async function linkExistingClinicToDoctor(
  practitionerId: string,
  clinicId: string
): Promise<{ data: SystemClinicItem | null; status?: 'accepted' | 'pending'; error: string | null }> {
  const { data: rpcRes, error: rpcErr } = await supabase.rpc('request_or_link_clinic', {
    p_practitioner_id: practitionerId,
    p_clinic_id: clinicId,
  });

  if (rpcErr) {
    return { data: null, error: rpcErr.message };
  }

  const { data: clinic } = await supabase
    .from('clinics')
    .select('id, owner_id, name, locality, address_line1, phone')
    .eq('id', clinicId)
    .single();

  return {
    data: (clinic || { id: clinicId, name: rpcRes?.clinic_name || 'Clinic' }) as SystemClinicItem,
    status: rpcRes?.status === 'accepted' ? 'accepted' : 'pending',
    error: null,
  };
}

export async function fetchOwnedClinicJoinRequests(
  ownerUserId: string
): Promise<ClinicJoinRequestItem[]> {
  const { data: ownedClinics } = await supabase
    .from('clinics')
    .select('id, name, locality')
    .eq('owner_id', ownerUserId);

  if (!ownedClinics || ownedClinics.length === 0) return [];
  const clinicIds = ownedClinics.map((c: any) => c.id);
  const clinicMap = new Map<string, any>(ownedClinics.map((c: any) => [c.id, c]));

  const { data } = await supabase
    .from('practitioner_clinics')
    .select(
      `
      id, clinic_id, practitioner_id, created_at,
      practitioners:practitioner_id (
        title, registration_number, registration_council,
        profiles:user_id (first_name, last_name, email)
      )
    `
    )
    .in('clinic_id', clinicIds)
    .eq('invitation_status', 'pending')
    .order('created_at', { ascending: false });

  return (data || []).map((row: any) => {
    const clinic = clinicMap.get(row.clinic_id);
    const doc = row.practitioners;
    const prof = doc?.profiles;
    return {
      id: row.id,
      clinic_id: row.clinic_id,
      clinic_name: clinic?.name || 'Clinic',
      clinic_locality: clinic?.locality || '',
      practitioner_id: row.practitioner_id,
      doctor_name: `${doc?.title || 'Dr.'} ${prof?.first_name || ''} ${prof?.last_name || ''}`.trim(),
      registration_number: doc?.registration_number || '',
      registration_council: doc?.registration_council || '',
      doctor_email: prof?.email || '',
      created_at: row.created_at,
    };
  });
}

export async function reviewClinicJoinRequest(
  associationId: string,
  decision: 'accepted' | 'rejected'
) {
  const { data, error } = await supabase.rpc('review_clinic_join_request', {
    p_association_id: associationId,
    p_decision: decision,
  });
  return { data, error: error?.message || null };
}

export interface OwnedClinicDoctorItem {
  association_id: string;
  practitioner_id: string;
  user_id: string;
  doctor_name: string;
  registration_number: string;
  registration_council: string;
  email: string;
  phone: string | null;
  invitation_status: 'pending' | 'accepted' | 'rejected' | 'removed';
  is_owner: boolean;
}

export interface OwnedClinicStaffItem {
  member_id: string;
  user_id: string;
  name: string;
  email: string;
  phone: string | null;
  clinic_role: string;
  approval_status: 'pending' | 'accepted' | 'rejected' | 'removed';
  is_active: boolean;
}

export interface OwnedClinicManagementItem {
  id: string;
  name: string;
  locality: string;
  address_line1: string;
  phone: string | null;
  staff_invite_code: string | null;
  is_verified: boolean;
  verification_status: string;
  doctors: OwnedClinicDoctorItem[];
  staff: OwnedClinicStaffItem[];
}

export async function fetchOwnedClinicsManagement(
  ownerUserId: string
): Promise<{ data: OwnedClinicManagementItem[]; error: string | null }> {
  const { data: clinics, error: clinicsErr } = await supabase
    .from('clinics')
    .select('id, name, locality, address_line1, phone, staff_invite_code, is_verified, verification_status')
    .eq('owner_id', ownerUserId)
    .order('name', { ascending: true });

  if (clinicsErr) {
    return { data: [], error: clinicsErr.message };
  }
  if (!clinics || clinics.length === 0) {
    return { data: [], error: null };
  }

  const clinicIds = clinics.map((c: any) => c.id);
  const [assocsRes, staffRes] = await Promise.all([
    supabase
      .from('practitioner_clinics')
      .select(
        `
        id, clinic_id, practitioner_id, invitation_status,
        practitioners:practitioner_id (
          user_id, title, registration_number, registration_council,
          profiles:user_id (first_name, last_name, email, phone)
        )
      `
      )
      .in('clinic_id', clinicIds)
      .in('invitation_status', ['pending', 'accepted'])
      .order('created_at', { ascending: true }),
    supabase
      .from('clinic_members')
      .select(
        `
        id, clinic_id, user_id, clinic_role, is_active, approval_status,
        profiles:user_id (first_name, last_name, email, phone)
      `
      )
      .in('clinic_id', clinicIds)
      .eq('clinic_role', 'receptionist')
      .in('approval_status', ['pending', 'accepted'])
      .order('created_at', { ascending: true }),
  ]);

  if (assocsRes.error) {
    return { data: [], error: assocsRes.error.message };
  }
  const assocs = assocsRes.data;
  const staffRows = staffRes.data || [];

  const docsByClinic = new Map<string, OwnedClinicDoctorItem[]>();
  (assocs || []).forEach((row: any) => {
    const doc = row.practitioners;
    const prof = doc?.profiles;
    const list = docsByClinic.get(row.clinic_id) || [];
    list.push({
      association_id: row.id,
      practitioner_id: row.practitioner_id,
      user_id: doc?.user_id || '',
      doctor_name: `${doc?.title || 'Dr.'} ${prof?.first_name || ''} ${prof?.last_name || ''}`.trim(),
      registration_number: doc?.registration_number || '',
      registration_council: doc?.registration_council || '',
      email: prof?.email || '',
      phone: prof?.phone || null,
      invitation_status: row.invitation_status,
      is_owner: doc?.user_id === ownerUserId,
    });
    docsByClinic.set(row.clinic_id, list);
  });

  const staffByClinic = new Map<string, OwnedClinicStaffItem[]>();
  staffRows.forEach((row: any) => {
    const prof = row.profiles;
    const list = staffByClinic.get(row.clinic_id) || [];
    list.push({
      member_id: row.id,
      user_id: row.user_id,
      name: `${prof?.first_name || ''} ${prof?.last_name || ''}`.trim() || prof?.email || 'Receptionist',
      email: prof?.email || '',
      phone: prof?.phone || null,
      clinic_role: row.clinic_role,
      approval_status: row.approval_status || (row.is_active ? 'accepted' : 'pending'),
      is_active: Boolean(row.is_active),
    });
    staffByClinic.set(row.clinic_id, list);
  });

  const result: OwnedClinicManagementItem[] = clinics.map((c: any) => ({
    id: c.id,
    name: c.name,
    locality: c.locality,
    address_line1: c.address_line1,
    phone: c.phone,
    staff_invite_code: c.staff_invite_code,
    is_verified: Boolean(c.is_verified),
    verification_status: c.verification_status,
    doctors: docsByClinic.get(c.id) || [],
    staff: staffByClinic.get(c.id) || [],
  }));

  return { data: result, error: null };
}

export async function reviewClinicStaffRequest(
  memberId: string,
  decision: 'accepted' | 'rejected' | 'removed'
) {
  const { data, error } = await supabase.rpc('review_clinic_staff_request', {
    p_member_id: memberId,
    p_decision: decision,
  });
  return { data, error: error?.message || null };
}

export async function removeDoctorFromOwnedClinic(associationId: string) {
  const { error } = await supabase
    .from('practitioner_clinics')
    .update({
      invitation_status: 'removed',
      is_active: false,
    })
    .eq('id', associationId);
  return { error: error?.message || null };
}

export interface VisitingClinicItem {
  association_id: string;
  clinic_id: string;
  name: string;
  locality: string;
  address_line1: string;
  phone: string | null;
  invitation_status: 'pending' | 'accepted' | 'rejected' | 'removed';
  is_verified: boolean;
}

export async function fetchDoctorVisitingClinics(
  practitionerId: string,
  userId: string
): Promise<VisitingClinicItem[]> {
  const { data } = await supabase
    .from('practitioner_clinics')
    .select(
      `
      id, clinic_id, invitation_status,
      clinics (id, owner_id, name, locality, address_line1, phone, is_verified)
    `
    )
    .eq('practitioner_id', practitionerId)
    .in('invitation_status', ['pending', 'accepted'])
    .order('created_at', { ascending: false });

  return (data || [])
    .filter((row: any) => row.clinics && row.clinics.owner_id !== userId)
    .map((row: any) => ({
      association_id: row.id,
      clinic_id: row.clinic_id,
      name: row.clinics.name,
      locality: row.clinics.locality,
      address_line1: row.clinics.address_line1,
      phone: row.clinics.phone,
      invitation_status: row.invitation_status,
      is_verified: Boolean(row.clinics.is_verified),
    }));
}

export async function leaveVisitingClinic(associationId: string) {
  return removeDoctorFromOwnedClinic(associationId);
}

export async function createAndLinkClinicForDoctor(params: {
  userId: string;
  practitionerId: string;
  name: string;
  locality: string;
  addressLine1: string;
  phone: string;
  openSunday?: boolean;
  openAfterHours?: boolean;
}) {
  const trimmedName = params.name.trim();
  const trimmedLocality = params.locality.trim() || 'Vijay Nagar';

  const { data: isDupRpc, error: dupErr } = await supabase.rpc('check_clinic_duplicate', {
    p_name: trimmedName,
    p_locality: trimmedLocality,
  });

  if (!dupErr && isDupRpc === true) {
    return {
      data: null,
      error: `A clinic named "${trimmedName}" already exists in "${trimmedLocality}". Select a different locality or link the existing clinic once verified.`,
    };
  }

  if (dupErr) {
    const existingClinics = await fetchAllSystemClinics();
    const duplicate = existingClinics.find(
      (c) =>
        (c.name || '').trim().toLowerCase() === trimmedName.toLowerCase() &&
        (c.locality || '').trim().toLowerCase() === trimmedLocality.toLowerCase()
    );
    if (duplicate) {
      return {
        data: null,
        error: `A clinic named "${duplicate.name}" already exists in "${duplicate.locality}". Select it from the existing clinic dropdown or enter a different locality.`,
      };
    }
  }

  const slug = `${trimmedName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`;
  const { data: clinic, error: clinicErr } = await supabase
    .from('clinics')
    .insert({
      owner_id: params.userId,
      name: trimmedName,
      slug,
      locality: trimmedLocality,
      address_line1: params.addressLine1.trim(),
      phone: params.phone.trim(),
      open_sunday: Boolean(params.openSunday),
      open_after_hours: Boolean(params.openAfterHours),
      is_verified: false,
      verification_status: 'submitted',
    })
    .select('*')
    .single();

  if (clinicErr || !clinic) {
    return { data: null, error: clinicErr?.message || 'Failed to create clinic location.' };
  }

  const { error: linkErr } = await supabase.from('practitioner_clinics').insert({
    practitioner_id: params.practitionerId,
    clinic_id: clinic.id,
    regular_capacity_per_day: 20,
    priority_capacity_per_day: 5,
    invitation_status: 'accepted',
    is_active: true,
  });

  if (linkErr) {
    return { data: null, error: linkErr.message };
  }
  return { data: clinic, error: null };
}

/**
 * 5. Receptionist / Clinic Staff Linking & Workspace
 */
export async function joinClinicWithInviteCode(inviteCode: string) {
  const { data, error } = await supabase.rpc('join_clinic_with_invite_code', {
    p_invite_code: inviteCode.trim().toUpperCase(),
  });
  return {
    data: data as { success: boolean; status?: 'pending' | 'accepted'; clinic_id: string; clinic_name: string } | null,
    error: error?.message || null,
  };
}

export async function fetchReceptionistWorkspace(userId: string, preferredClinicId?: string) {
  const { data: memberships, error: memErr } = await supabase
    .from('clinic_members')
    .select(`
      id,
      clinic_id,
      clinic_role,
      is_active,
      approval_status,
      clinics (id, name, locality, address_line1, city, phone, staff_invite_code, is_verified)
    `)
    .eq('user_id', userId)
    .in('approval_status', ['pending', 'accepted'])
    .order('created_at', { ascending: true });

  if (memErr) {
    return { data: null, pendingClinicName: null, pendingClinicNames: [] as string[], error: memErr.message };
  }

  const allRows = (memberships || []) as any[];
  const activeRows = allRows.filter(
    (m) => m.approval_status === 'accepted' && m.is_active && m.clinics
  );
  const pendingRows = allRows.filter((m) => m.approval_status === 'pending');
  const pendingClinicNames = pendingRows.map((p) => p.clinics?.name || 'Pending Clinic');

  if (activeRows.length === 0) {
    return {
      data: null,
      pendingClinicName: pendingClinicNames[0] || null,
      pendingClinicNames,
      error: null,
    };
  }

  const membership =
    (preferredClinicId && activeRows.find((m) => m.clinic_id === preferredClinicId)) ||
    activeRows[0];
  const clinicId = membership.clinic_id;

  // Fetch all doctors practicing at this clinic ONLY
  const { data: docLinks, error: docErr } = await supabase
    .from('practitioner_clinics')
    .select(`
      practitioner_id,
      regular_capacity_per_day,
      priority_capacity_per_day,
      practitioners:practitioner_id (
        id, user_id, title, registration_number, experience_years,
        regular_fee_paise, priority_fee_paise, offers_sunday, offers_after_hours,
        is_verified, verification_status,
        profiles:user_id (first_name, last_name, email, phone),
        practitioner_specialties (is_primary, specialties (name))
      )
    `)
    .eq('clinic_id', clinicId)
    .eq('is_active', true)
    .eq('invitation_status', 'accepted');

  if (docErr) {
    return { data: null, error: docErr.message };
  }

  const doctors = (docLinks || [])
    .map((row: any) => row.practitioners)
    .filter(Boolean);
  const doctorIds = doctors.map((d: any) => d.id);

  let rules: AvailabilityRuleItem[] = [];
  let exceptions: AvailabilityExceptionItem[] = [];
  let slots: DoctorSlotItem[] = [];

  if (doctorIds.length > 0) {
    const [rulesRes, excRes, slotsRes] = await Promise.all([
      supabase
        .from('availability_rules')
        .select('*')
        .eq('clinic_id', clinicId)
        .in('practitioner_id', doctorIds)
        .order('day_of_week', { ascending: true }),
      supabase
        .from('availability_exceptions')
        .select('*')
        .in('practitioner_id', doctorIds)
        .or(`clinic_id.eq.${clinicId},clinic_id.is.null`)
        .order('exception_date', { ascending: true }),
      supabase
        .from('appointment_slots')
        .select('*')
        .eq('clinic_id', clinicId)
        .in('practitioner_id', doctorIds)
        .gte('slot_start_utc', new Date(Date.now() - 15 * 60 * 1000).toISOString())
        .order('slot_start_utc', { ascending: true })
        .limit(200),
    ]);

    rules = (rulesRes.data || []) as AvailabilityRuleItem[];
    exceptions = (excRes.data || []) as AvailabilityExceptionItem[];
    slots = (slotsRes.data || []) as DoctorSlotItem[];
  }

  return {
    data: {
      clinic: membership.clinics,
      activeClinics: activeRows.map((m) => m.clinics),
      clinicRole: membership.clinic_role,
      doctors,
      rules,
      exceptions,
      slots,
    },
    pendingClinicName: pendingClinicNames[0] || null,
    pendingClinicNames,
    error: null,
  };
}
