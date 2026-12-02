import { supabase } from '../lib/supabaseClient';

export interface AdminPlatformOverview {
  total_patients: number;
  total_doctors: number;
  total_clinics: number;
  pending_doctor_verifications: number;
  pending_clinic_verifications: number;
  total_appointments: number;
  captured_payments_paise: number;
  failed_payments_count: number;
  refunded_paise: number;
  platform_fees_paise: number;
}

export interface AdminUserRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  is_active: boolean;
  created_at: string;
  primary_role: string;
  roles: string[];
  assigned_clinics: Array<{
    clinic_id: string;
    clinic_name: string;
    locality: string;
    doctor_names: string[];
  }>;
}

export interface AdminDoctorDetailRow {
  id: string;
  user_id: string;
  title: string;
  registration_number: string;
  registration_council: string;
  experience_years: number;
  regular_fee_paise: number;
  priority_fee_paise: number;
  is_verified: boolean;
  verification_status: string;
  created_at: string;
  profiles: {
    first_name: string;
    last_name: string;
    email: string;
    phone: string | null;
  } | null;
  specialties: string[];
  qualifications: Array<{
    degree_name: string;
    institution: string;
    completion_year: number | null;
  }>;
  clinics: Array<{
    id: string;
    name: string;
    locality: string;
    phone: string | null;
    staff_invite_code: string | null;
    staff: Array<{
      user_id: string;
      name: string;
      email: string;
      clinic_role: string;
      is_active: boolean;
    }>;
  }>;
  appointment_stats: {
    total: number;
    completed: number;
    confirmed: number;
    cancelled: number;
  };
}

export interface AdminAppointmentReportRow {
  id: string;
  appointment_reference: string;
  practitioner_id: string;
  clinic_id: string;
  scheduled_start_utc: string;
  appointment_status: string;
  payment_status: string;
  tier: string;
  doctor_name: string;
  clinic_name: string;
  clinic_locality: string;
  patient_name: string;
  gross_paise: number;
  doctor_share_paise: number;
  platform_fee_paise: number;
  gst_paise: number;
}

export interface AdminClinicJoinRequestRow {
  id: string;
  clinic_id: string;
  clinic_name: string;
  clinic_locality: string;
  doctor_name: string;
  registration_number: string;
  doctor_email: string;
}

export interface AdminClinicStaffJoinRequestRow {
  id: string;
  clinic_id: string;
  clinic_name: string;
  clinic_locality: string;
  staff_name: string;
  staff_email: string;
  staff_phone: string | null;
  clinic_role: string;
}

export interface AdminClinicApprovalRow {
  id: string;
  name: string;
  locality: string;
  address_line1: string;
  phone: string | null;
  is_verified: boolean;
  verification_status: string;
  owner_name: string;
  owner_email: string;
}

export interface AdminDashboardBundle {
  overview: AdminPlatformOverview;
  users: AdminUserRow[];
  doctors: AdminDoctorDetailRow[];
  appointments: AdminAppointmentReportRow[];
  clinic_join_requests: AdminClinicJoinRequestRow[];
  clinic_staff_requests: AdminClinicStaffJoinRequestRow[];
  clinics: AdminClinicApprovalRow[];
}

export async function fetchAdminDashboardBundle(): Promise<{
  data: AdminDashboardBundle | null;
  error: string | null;
}> {
  const [
    overviewRes,
    profilesRes,
    rolesRes,
    clinicMembersRes,
    practitionerClinicsRes,
    pendingLinksRes,
    allClinicsRes,
    practitionersRes,
    appointmentsRes,
  ] = await Promise.all([
    supabase.rpc('admin_get_platform_overview'),
    supabase
      .from('profiles')
      .select('id, first_name, last_name, email, phone, is_active, created_at')
      .order('created_at', { ascending: false }),
    supabase.from('user_roles').select('user_id, role, is_primary'),
    supabase
      .from('clinic_members')
      .select('id, clinic_id, user_id, clinic_role, is_active, approval_status, clinics (id, name, locality)'),
    supabase
      .from('practitioner_clinics')
      .select(
        'clinic_id, practitioner_id, practitioners (id, title, profiles:user_id (first_name, last_name))'
      ),
    supabase
      .from('practitioner_clinics')
      .select(
        `
        id, clinic_id,
        clinics:clinic_id (name, locality),
        practitioners:practitioner_id (title, registration_number, profiles:user_id (first_name, last_name, email))
      `
      )
      .eq('invitation_status', 'pending')
      .order('created_at', { ascending: false }),
    supabase
      .from('clinics')
      .select('id, owner_id, name, locality, address_line1, phone, is_verified, verification_status')
      .order('created_at', { ascending: false }),
    supabase
      .from('practitioners')
      .select(
        `
        id, user_id, title, registration_number, registration_council,
        experience_years, regular_fee_paise, priority_fee_paise,
        is_verified, verification_status, created_at,
        profiles:user_id (first_name, last_name, email, phone),
        practitioner_specialties (specialties (name)),
        qualifications (degree_name, institution, passing_year),
        practitioner_clinics (
          clinics (
            id, name, locality, phone, staff_invite_code
          )
        )
      `
      )
      .order('created_at', { ascending: false }),
    supabase
      .from('appointments')
      .select(
        `
        id, appointment_reference, practitioner_id, clinic_id, scheduled_start_utc,
        appointment_status, payment_status, tier,
        patient:patient_id (first_name, last_name),
        practitioners:practitioner_id (title, profiles:user_id (first_name, last_name)),
        clinics:clinic_id (name, locality),
        appointment_price_snapshots (
          base_consultation_fee_paise,
          priority_tier_surcharge_paise,
          holiday_surcharge_paise,
          platform_fee_paise,
          gst_tax_paise,
          total_patient_payable_paise
        )
      `
      )
      .order('scheduled_start_utc', { ascending: false })
      .limit(500),
  ]);

  if (overviewRes.error) {
    return { data: null, error: overviewRes.error.message };
  }
  if (profilesRes.error) {
    return { data: null, error: profilesRes.error.message };
  }
  if (practitionersRes.error) {
    return { data: null, error: practitionersRes.error.message };
  }

  const profileMap = new Map<string, any>();
  (profilesRes.data || []).forEach((p: any) => profileMap.set(p.id, p));

  const rolesByUser = new Map<string, { primary: string; all: string[] }>();
  (rolesRes.data || []).forEach((r: any) => {
    const entry: { primary: string; all: string[] } = rolesByUser.get(r.user_id) || {
      primary: String(r.role),
      all: [],
    };
    if (!entry.all.includes(r.role)) entry.all.push(r.role);
    if (r.is_primary) entry.primary = r.role;
    rolesByUser.set(r.user_id, entry);
  });

  // Map clinic_id -> doctor names
  const doctorsByClinic = new Map<string, string[]>();
  (practitionerClinicsRes.data || []).forEach((pc: any) => {
    const doc = pc.practitioners;
    if (!doc) return;
    const docName = `${doc.title || 'Dr.'} ${doc.profiles?.first_name || ''} ${doc.profiles?.last_name || ''}`.trim();
    const list = doctorsByClinic.get(pc.clinic_id) || [];
    if (docName && !list.includes(docName)) list.push(docName);
    doctorsByClinic.set(pc.clinic_id, list);
  });

  // Map clinic_id -> staff members & user_id -> assigned clinics
  const staffByClinic = new Map<string, AdminDoctorDetailRow['clinics'][number]['staff']>();
  const clinicsByUser = new Map<string, AdminUserRow['assigned_clinics']>();
  const clinic_staff_requests: AdminClinicStaffJoinRequestRow[] = [];

  (clinicMembersRes.data || []).forEach((cm: any) => {
    const prof = profileMap.get(cm.user_id);
    const clinicInfo = cm.clinics;
    const staffName = prof
      ? `${prof.first_name || ''} ${prof.last_name || ''}`.trim() || prof.email || 'Staff Member'
      : 'Staff Member';

    if (cm.approval_status === 'pending') {
      clinic_staff_requests.push({
        id: cm.id,
        clinic_id: cm.clinic_id,
        clinic_name: clinicInfo?.name || 'Clinic',
        clinic_locality: clinicInfo?.locality || '',
        staff_name: staffName,
        staff_email: prof?.email || '',
        staff_phone: prof?.phone || null,
        clinic_role: cm.clinic_role || 'receptionist',
      });
      return;
    }

    if (cm.approval_status !== 'accepted' || !cm.is_active) {
      return;
    }

    if (clinicInfo) {
      const userClinics = clinicsByUser.get(cm.user_id) || [];
      userClinics.push({
        clinic_id: cm.clinic_id,
        clinic_name: clinicInfo.name,
        locality: clinicInfo.locality,
        doctor_names: doctorsByClinic.get(cm.clinic_id) || [],
      });
      clinicsByUser.set(cm.user_id, userClinics);
    }

    const clinicStaff = staffByClinic.get(cm.clinic_id) || [];
    clinicStaff.push({
      user_id: cm.user_id,
      name: staffName,
      email: prof?.email || '',
      clinic_role: cm.clinic_role,
      is_active: Boolean(cm.is_active),
    });
    staffByClinic.set(cm.clinic_id, clinicStaff);
  });

  const users: AdminUserRow[] = (profilesRes.data || []).map((p: any) => {
    const roleInfo = rolesByUser.get(p.id) || { primary: 'patient', all: ['patient'] };
    return {
      id: p.id,
      first_name: p.first_name || '',
      last_name: p.last_name || '',
      email: p.email || '',
      phone: p.phone || null,
      is_active: Boolean(p.is_active),
      created_at: p.created_at,
      primary_role: roleInfo.primary,
      roles: roleInfo.all,
      assigned_clinics: clinicsByUser.get(p.id) || [],
    };
  });

  // Appointment stats per practitioner + report rows
  const statsByDoc = new Map<
    string,
    { total: number; completed: number; confirmed: number; cancelled: number }
  >();
  const appointments: AdminAppointmentReportRow[] = (appointmentsRes.data || []).map((a: any) => {
    const docStats = statsByDoc.get(a.practitioner_id) || {
      total: 0,
      completed: 0,
      confirmed: 0,
      cancelled: 0,
    };
    docStats.total += 1;
    if (a.appointment_status === 'completed') docStats.completed += 1;
    else if (a.appointment_status?.startsWith('cancelled')) docStats.cancelled += 1;
    else docStats.confirmed += 1;
    statsByDoc.set(a.practitioner_id, docStats);

    const docProf = a.practitioners?.profiles;
    const doctorName = docProf
      ? `${a.practitioners?.title || 'Dr.'} ${docProf.first_name || ''} ${docProf.last_name || ''}`.trim()
      : 'Doctor';
    const patientName = a.patient
      ? `${a.patient.first_name || ''} ${a.patient.last_name || ''}`.trim()
      : 'Patient';

    const snap = Array.isArray(a.appointment_price_snapshots)
      ? a.appointment_price_snapshots[0]
      : a.appointment_price_snapshots;
    const doctorShare = snap
      ? (snap.base_consultation_fee_paise || 0) +
        (snap.priority_tier_surcharge_paise || 0) +
        (snap.holiday_surcharge_paise || 0)
      : 0;
    const platformFee = snap?.platform_fee_paise || 0;
    const gstPaise = snap?.gst_tax_paise || 0;
    const grossPaise = snap?.total_patient_payable_paise || doctorShare + platformFee + gstPaise;

    return {
      id: a.id,
      appointment_reference: a.appointment_reference,
      practitioner_id: a.practitioner_id,
      clinic_id: a.clinic_id,
      scheduled_start_utc: a.scheduled_start_utc,
      appointment_status: a.appointment_status,
      payment_status: a.payment_status,
      tier: a.tier,
      doctor_name: doctorName,
      clinic_name: a.clinics?.name || 'Clinic',
      clinic_locality: a.clinics?.locality || '',
      patient_name: patientName,
      gross_paise: grossPaise,
      doctor_share_paise: doctorShare,
      platform_fee_paise: platformFee,
      gst_paise: gstPaise,
    };
  });

  const doctors: AdminDoctorDetailRow[] = (practitionersRes.data || []).map((d: any) => ({
    id: d.id,
    user_id: d.user_id,
    title: d.title,
    registration_number: d.registration_number,
    registration_council: d.registration_council,
    experience_years: d.experience_years,
    regular_fee_paise: d.regular_fee_paise,
    priority_fee_paise: d.priority_fee_paise,
    is_verified: Boolean(d.is_verified),
    verification_status: d.verification_status,
    created_at: d.created_at,
    profiles: d.profiles || null,
    specialties: (d.practitioner_specialties || [])
      .map((ps: any) => ps.specialties?.name)
      .filter(Boolean),
    qualifications: (d.qualifications || []).map((q: any) => ({
      degree_name: q.degree_name,
      institution: q.institution,
      completion_year: q.passing_year,
    })),
    clinics: (d.practitioner_clinics || [])
      .map((pc: any) => pc.clinics)
      .filter(Boolean)
      .map((c: any) => ({
        id: c.id,
        name: c.name,
        locality: c.locality,
        phone: c.phone,
        staff_invite_code: c.staff_invite_code,
        staff: staffByClinic.get(c.id) || [],
      })),
    appointment_stats: statsByDoc.get(d.id) || {
      total: 0,
      completed: 0,
      confirmed: 0,
      cancelled: 0,
    },
  }));

  const clinic_join_requests: AdminClinicJoinRequestRow[] = (pendingLinksRes.data || []).map((row: any) => {
    const doc = row.practitioners;
    const prof = doc?.profiles;
    return {
      id: row.id,
      clinic_id: row.clinic_id,
      clinic_name: row.clinics?.name || 'Clinic',
      clinic_locality: row.clinics?.locality || '',
      doctor_name: `${doc?.title || 'Dr.'} ${prof?.first_name || ''} ${prof?.last_name || ''}`.trim(),
      registration_number: doc?.registration_number || '',
      doctor_email: prof?.email || '',
    };
  });

  const clinics: AdminClinicApprovalRow[] = (allClinicsRes.data || []).map((c: any) => {
    const ownerProf = c.owner_id ? profileMap.get(c.owner_id) : null;
    return {
      id: c.id,
      name: c.name,
      locality: c.locality,
      address_line1: c.address_line1,
      phone: c.phone || null,
      is_verified: Boolean(c.is_verified),
      verification_status: c.verification_status || 'submitted',
      owner_name: ownerProf
        ? `${ownerProf.first_name || ''} ${ownerProf.last_name || ''}`.trim()
        : 'Clinic Owner',
      owner_email: ownerProf?.email || '',
    };
  });

  return {
    data: {
      overview: overviewRes.data as AdminPlatformOverview,
      users,
      doctors,
      appointments,
      clinic_join_requests,
      clinic_staff_requests,
      clinics,
    },
    error: null,
  };
}

export async function adminReviewClinic(clinicId: string, decision: 'verified' | 'rejected') {
  return supabase.rpc('admin_review_clinic', {
    p_clinic_id: clinicId,
    p_decision: decision,
    p_notes:
      decision === 'verified' ? 'Clinic approved by admin' : 'Clinic rejected by admin',
  });
}

export async function adminReviewClinicJoinRequest(
  associationId: string,
  decision: 'accepted' | 'rejected'
) {
  return supabase.rpc('review_clinic_join_request', {
    p_association_id: associationId,
    p_decision: decision,
  });
}

export async function adminReviewClinicStaffRequest(
  memberId: string,
  decision: 'accepted' | 'rejected'
) {
  return supabase.rpc('review_clinic_staff_request', {
    p_member_id: memberId,
    p_decision: decision,
  });
}

export async function adminReviewPractitioner(
  practitionerId: string,
  decision: 'verified' | 'rejected'
) {
  return supabase.rpc('admin_review_practitioner', {
    p_practitioner_id: practitionerId,
    p_decision: decision,
    p_notes:
      decision === 'verified' ? 'Approved after offline verification' : 'Rejected by admin',
  });
}

export async function adminToggleUserActive(targetUserId: string, isActive: boolean) {
  return supabase.rpc('admin_manage_user_role_and_status', {
    p_target_user_id: targetUserId,
    p_new_role: null,
    p_is_active: isActive,
    p_reason: isActive ? 'Re-activated by admin' : 'Suspended by admin',
  });
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    return `"${str.replace(/"/g, '""')}"`;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
