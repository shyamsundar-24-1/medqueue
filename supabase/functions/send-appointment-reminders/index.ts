import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { sendAndRecordEmailNotification } from '../_shared/email.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    const now = new Date();
    const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const { data: upcomingApts, error } = await supabaseAdmin
      .from('appointments')
      .select(`
        id, appointment_reference, patient_id, token_number, scheduled_start_utc,
        practitioners:practitioner_id (title, profiles:user_id (first_name, last_name)),
        clinics:clinic_id (name),
        profiles:patient_id (first_name, last_name, email)
      `)
      .eq('appointment_status', 'confirmed')
      .gte('scheduled_start_utc', now.toISOString())
      .lte('scheduled_start_utc', in24Hours.toISOString())
      .limit(50);

    if (error) {
      return jsonResponse({ error: error.message }, 500);
    }

    let processed = 0;
    let deduplicated = 0;

    for (const apt of upcomingApts || []) {
      const patientProfile: any = apt.profiles;
      const docProfile: any = apt.practitioners;
      const clinicInfo: any = apt.clinics;
      const dateIst = new Date(apt.scheduled_start_utc).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      });

      const res = await sendAndRecordEmailNotification({
        supabaseAdmin,
        userId: apt.patient_id,
        appointmentId: apt.id,
        eventType: 'booking_paid_confirmed',
        dedupeKey: `reminder_24h:${apt.id}`,
        context: {
          recipientEmail: patientProfile?.email || '',
          patientName: `${patientProfile?.first_name || ''} ${patientProfile?.last_name || ''}`.trim() || 'Patient',
          appointmentReference: apt.appointment_reference,
          doctorName: `${docProfile?.title || 'Dr.'} ${docProfile?.profiles?.first_name || ''} ${docProfile?.profiles?.last_name || ''}`.trim(),
          clinicName: clinicInfo?.name || 'Indore Clinic',
          dateTimeIst: `${dateIst} IST (Reminder)`,
          tokenNumber: apt.token_number,
          amountInr: 'Upcoming Appointment Reminder',
        },
      });

      if (res.deduplicated) deduplicated++;
      else processed++;
    }

    return jsonResponse({
      success: true,
      scanned: upcomingApts?.length || 0,
      processed,
      deduplicated,
    });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Internal server error' }, 500);
  }
});
