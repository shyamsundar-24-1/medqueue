import { supabase } from '../lib/supabaseClient';

export interface SlotHoldPricing {
  base_fee_paise: number;
  priority_surcharge_paise: number;
  holiday_surcharge_paise: number;
  platform_fee_paise: number;
  gst_tax_paise: number;
  total_payable_paise: number;
  currency: string;
}

export interface SlotHoldResponse {
  success: boolean;
  hold_id: string;
  slot_id: string;
  patient_id: string;
  doctor_name: string;
  clinic_name: string;
  clinic_locality: string;
  clinic_phone?: string | null;
  reception_phone?: string | null;
  slot_start_utc: string;
  slot_end_utc: string;
  tier: 'regular' | 'priority_reserved' | 'sunday_holiday' | 'after_hours';
  expires_at_utc: string;
  duration_minutes: number;
  pricing: SlotHoldPricing;
  message?: string;
}

export interface AppointmentConfirmationResponse {
  success: boolean;
  appointment_id: string;
  appointment_reference: string;
  token_number: string;
  appointment_status: string;
  payment_status: string;
  doctor_name?: string;
  clinic_name?: string;
  clinic_locality?: string;
  clinic_phone?: string | null;
  reception_phone?: string | null;
  slot_start_utc?: string;
  slot_end_utc?: string;
  tier?: string;
  pricing?: SlotHoldPricing;
  total_payable_paise?: number;
  is_idempotent?: boolean;
  message?: string;
}

export interface AppointmentSummaryItem {
  id: string;
  appointment_reference: string;
  token_number: string;
  patient_id: string;
  patient_name?: string;
  practitioner_id: string;
  doctor_name: string;
  clinic_name: string;
  clinic_locality: string;
  tier: string;
  appointment_status: string;
  payment_status: string;
  scheduled_start_utc: string;
  scheduled_end_utc: string;
  start_time_ist?: string;
  end_time_ist?: string;
  slot_time_formatted?: string;
  appointment_date_formatted?: string;
  is_clinical_triage_override?: boolean;
  total_payable_paise?: number;
  created_at: string;
}

export interface CancellationResponse {
  success: boolean;
  appointment_id: string;
  appointment_status: string;
  slot_id?: string;
  cancelled_at_utc?: string;
  message?: string;
}

/**
 * 1. Creates a server-side lock on the slot via PostgreSQL RPC create_slot_hold
 */
export async function createSlotHold(
  slotId: string,
  patientId?: string,
  durationMinutes = 5
): Promise<{ data: SlotHoldResponse | null; error: string | null }> {
  try {
    // Get current user id if not explicitly passed
    let effectivePatientId = patientId;
    if (!effectivePatientId) {
      const { data: sessionData } = await supabase.auth.getSession();
      effectivePatientId = sessionData?.session?.user?.id;
    }

    if (!effectivePatientId) {
      return { data: null, error: 'You must be signed in to reserve an appointment slot.' };
    }

    const { data, error } = await supabase.rpc('create_slot_hold', {
      p_slot_id: slotId,
      p_patient_id: effectivePatientId,
      p_duration_minutes: durationMinutes,
    });

    if (error) {
      console.error('Error creating slot hold via RPC:', error);
      return { data: null, error: error.message };
    }

    return { data: data as SlotHoldResponse, error: null };
  } catch (err: any) {
    console.error('Unexpected error in createSlotHold:', err);
    return { data: null, error: err.message || 'Failed to lock slot hold.' };
  }
}

/**
 * 2. Confirms appointment from an active hold via confirm_appointment_from_hold RPC
 */
export async function confirmAppointmentFromHold(
  holdId: string
): Promise<{ data: AppointmentConfirmationResponse | null; error: string | null }> {
  try {
    const { data, error } = await supabase.rpc('confirm_appointment_from_hold', {
      p_hold_id: holdId,
    });

    if (error) {
      console.error('Error confirming appointment via RPC:', error);
      return { data: null, error: error.message };
    }

    const confirmed = data as AppointmentConfirmationResponse;
    if (confirmed?.appointment_id && confirmed?.token_number?.startsWith('PRIO-')) {
      supabase.functions
        .invoke('send-priority-alert', { body: { appointment_id: confirmed.appointment_id } })
        .catch(() => {});
    }

    return { data: confirmed, error: null };
  } catch (err: any) {
    console.error('Unexpected error in confirmAppointmentFromHold:', err);
    return { data: null, error: err.message || 'Failed to confirm appointment.' };
  }
}

/**
 * 3. Releases a slot hold voluntarily if patient cancels or navigates back
 */
export async function releaseSlotHold(holdId: string): Promise<boolean> {
  try {
    const { error } = await supabase.rpc('release_slot_hold', {
      p_hold_id: holdId,
    });
    if (error) {
      console.warn('Could not release hold:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 4. Cancels an appointment safely, updating status and releasing slot capacity
 */
export async function cancelAppointment(
  appointmentId: string,
  reason?: string
): Promise<{ data: CancellationResponse | null; error: string | null }> {
  try {
    const { data, error } = await supabase.rpc('cancel_appointment', {
      p_appointment_id: appointmentId,
      p_reason: reason || 'Cancelled by patient from portal',
    });

    if (error) {
      console.error('Error cancelling appointment:', error);
      return { data: null, error: error.message };
    }

    // Trigger transactional cancellation email (non-blocking)
    supabase.functions
      .invoke('send-cancellation-email', { body: { appointment_id: appointmentId } })
      .catch(() => {});

    return { data: data as CancellationResponse, error: null };
  } catch (err: any) {
    console.error('Unexpected error in cancelAppointment:', err);
    return { data: null, error: err.message || 'Failed to cancel appointment.' };
  }
}

export async function expirePastAppointments(params: {
  practitionerId?: string;
  clinicId?: string;
  patientId?: string;
}) {
  try {
    await supabase.rpc('expire_past_appointments', {
      p_practitioner_id: params.practitionerId || null,
      p_clinic_id: params.clinicId || null,
      p_patient_id: params.patientId || null,
    });
  } catch {
    // Non-fatal fallback if migration 31 has not been applied yet
  }
}

/**
 * 5. Fetches all appointments for the current or given patient
 */
export async function fetchPatientAppointments(
  patientId?: string
): Promise<AppointmentSummaryItem[]> {
  try {
    let effectiveUserId = patientId;
    if (!effectiveUserId) {
      const { data: sessionData } = await supabase.auth.getSession();
      effectiveUserId = sessionData?.session?.user?.id;
    }

    if (!effectiveUserId) {
      return [];
    }

    await expirePastAppointments({ patientId: effectiveUserId });

    // Try view v_appointments_kolkata first (note: view exposes start_time_ist, not scheduled_start_utc)
    const { data: viewData, error: viewError } = await supabase
      .from('v_appointments_kolkata')
      .select('*')
      .eq('patient_id', effectiveUserId)
      .order('start_time_ist', { ascending: false });

    if (!viewError && viewData && viewData.length > 0) {
      // Fetch price snapshots
      const appointmentIds = viewData.map(a => a.id);
      const { data: priceData } = await supabase
        .from('appointment_price_snapshots')
        .select('appointment_id, total_patient_payable_paise')
        .in('appointment_id', appointmentIds);

      const priceMap = new Map<string, number>();
      priceData?.forEach(p => priceMap.set(p.appointment_id, p.total_patient_payable_paise));

      return viewData.map(item => ({
        id: item.id,
        appointment_reference: item.appointment_reference,
        token_number: item.token_number,
        patient_id: item.patient_id,
        patient_name: item.patient_name,
        practitioner_id: item.practitioner_id,
        doctor_name: item.doctor_name,
        clinic_name: item.clinic_name,
        clinic_locality: item.clinic_locality,
        tier: item.tier,
        appointment_status: item.appointment_status,
        payment_status: item.payment_status,
        scheduled_start_utc: item.start_time_ist || new Date().toISOString(),
        scheduled_end_utc: item.end_time_ist || new Date().toISOString(),
        start_time_ist: item.start_time_ist,
        end_time_ist: item.end_time_ist,
        slot_time_formatted: item.slot_time_formatted,
        appointment_date_formatted: item.appointment_date_formatted,
        is_clinical_triage_override: item.is_clinical_triage_override,
        total_payable_paise: priceMap.get(item.id) || 0,
        created_at: item.start_time_ist || new Date().toISOString(),
      }));
    }

    // Fallback: direct table select
    const { data: aptData, error: aptError } = await supabase
      .from('appointments')
      .select(`
        id,
        appointment_reference,
        token_number,
        patient_id,
        practitioner_id,
        clinic_id,
        scheduled_start_utc,
        scheduled_end_utc,
        appointment_status,
        payment_status,
        tier,
        created_at
      `)
      .eq('patient_id', effectiveUserId)
      .order('scheduled_start_utc', { ascending: false });

    if (aptError || !aptData) {
      return [];
    }

    return aptData.map(a => ({
      id: a.id,
      appointment_reference: a.appointment_reference,
      token_number: a.token_number,
      patient_id: a.patient_id,
      practitioner_id: a.practitioner_id,
      doctor_name: 'Consultant Doctor',
      clinic_name: 'Partner Healthcare Center',
      clinic_locality: 'Primary Clinic',
      tier: a.tier,
      appointment_status: a.appointment_status,
      payment_status: a.payment_status,
      scheduled_start_utc: a.scheduled_start_utc,
      scheduled_end_utc: a.scheduled_end_utc,
      created_at: a.created_at,
    }));
  } catch (err) {
    console.error('Error fetching patient appointments:', err);
    return [];
  }
}

/**
 * 6. Fetches appointment detail by ID with complete price snapshot & status history
 */
export async function fetchAppointmentDetailById(appointmentId: string) {
  try {
    const { data: apt, error: aptErr } = await supabase
      .from('appointments')
      .select(`
        *,
        practitioners:practitioner_id (
          id,
          title,
          regular_fee_paise,
          priority_fee_paise,
          profiles:user_id (first_name, last_name, avatar_url)
        ),
        clinics:clinic_id (
          id,
          name,
          locality,
          address_line1,
          phone
        ),
        appointment_price_snapshots (*),
        appointment_status_history (*)
      `)
      .eq('id', appointmentId)
      .single();

    if (aptErr || !apt) {
      return null;
    }

    return apt;
  } catch (err) {
    console.error('Error fetching appointment detail:', err);
    return null;
  }
}

export async function fetchClinicReceptionContact(clinicId: string): Promise<{
  clinic_phone: string | null;
  reception_phone: string | null;
  reception_name: string | null;
}> {
  try {
    const { data, error } = await supabase.rpc('get_clinic_reception_contact', {
      p_clinic_id: clinicId,
    });
    if (error || !data) {
      return { clinic_phone: null, reception_phone: null, reception_name: null };
    }
    return {
      clinic_phone: data.clinic_phone || null,
      reception_phone: data.reception_phone || null,
      reception_name: data.reception_name || null,
    };
  } catch {
    return { clinic_phone: null, reception_phone: null, reception_name: null };
  }
}
