import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { sendAndRecordEmailNotification } from '../_shared/email.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const { appointment_id } = await req.json();
    if (!appointment_id) {
      return jsonResponse({ error: 'appointment_id is required' }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
    const { data: apt } = await supabaseAdmin
      .from('appointments')
      .select(`
        id, appointment_reference, patient_id, appointment_status, token_number, scheduled_start_utc,
        practitioners:practitioner_id (title, profiles:user_id (first_name, last_name)),
        clinics:clinic_id (name),
        profiles:patient_id (first_name, last_name, email)
      `)
      .eq('id', appointment_id)
      .single();

    if (!apt || apt.patient_id !== user.id) {
      return jsonResponse({ error: 'Forbidden or appointment not found' }, 403);
    }

    if (!['cancelled_by_patient', 'cancelled_by_doctor'].includes(apt.appointment_status)) {
      return jsonResponse({ error: 'Appointment is not cancelled' }, 400);
    }

    const patientProfile: any = apt.profiles;
    const docProfile: any = apt.practitioners;
    const clinicInfo: any = apt.clinics;
    const dateIst = new Date(apt.scheduled_start_utc).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const emailResult = await sendAndRecordEmailNotification({
      supabaseAdmin,
      userId: apt.patient_id,
      appointmentId: apt.id,
      eventType: 'appointment_cancelled',
      dedupeKey: `appointment_cancelled:${apt.id}`,
      context: {
        recipientEmail: patientProfile?.email || user.email || '',
        patientName: `${patientProfile?.first_name || ''} ${patientProfile?.last_name || ''}`.trim() || 'Patient',
        appointmentReference: apt.appointment_reference,
        doctorName: `${docProfile?.title || 'Dr.'} ${docProfile?.profiles?.first_name || ''} ${docProfile?.profiles?.last_name || ''}`.trim(),
        clinicName: clinicInfo?.name || 'Indore Clinic',
        dateTimeIst: `${dateIst} IST`,
        tokenNumber: apt.token_number,
      },
    });

    return jsonResponse({ success: true, email_notification: emailResult });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Internal server error' }, 500);
  }
});
