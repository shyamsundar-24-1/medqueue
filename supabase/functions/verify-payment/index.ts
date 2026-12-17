import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { verifyRazorpayPaymentSignature, fetchRazorpayPayment } from '../_shared/razorpay.ts';
import { sendAndRecordEmailNotification } from '../_shared/email.ts';
import { dispatchPriorityAlertsForAppointment } from '../_shared/priorityAlert.ts';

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
    const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID');
    const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET');

    if (!razorpayKeyId || !razorpayKeySecret) {
      return jsonResponse({ error: 'Razorpay credentials not configured' }, 503);
    }

    // 1. Authenticate caller
    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const body = await req.json();
    const {
      appointment_id,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = body || {};

    if (!appointment_id || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return jsonResponse({ error: 'Missing required Razorpay verification fields' }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // 2. Verify appointment ownership
    const { data: apt, error: aptErr } = await supabaseAdmin
      .from('appointments')
      .select(`
        id, appointment_reference, patient_id, token_number, scheduled_start_utc, appointment_status,
        practitioners:practitioner_id (title, profiles:user_id (first_name, last_name)),
        clinics:clinic_id (name),
        profiles:patient_id (first_name, last_name, email)
      `)
      .eq('id', appointment_id)
      .single();

    if (aptErr || !apt) {
      return jsonResponse({ error: 'Appointment not found' }, 404);
    }

    if (apt.patient_id !== user.id) {
      return jsonResponse({ error: 'Forbidden: cannot verify payment for another patient' }, 403);
    }

    // 3. Cryptographic HMAC-SHA256 signature verification
    const isSignatureValid = await verifyRazorpayPaymentSignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      razorpayKeySecret
    );

    if (!isSignatureValid) {
      return jsonResponse({ error: 'Invalid Razorpay payment signature' }, 400);
    }

    // 4. Verify order belongs to appointment & fetch expected amount from DB
    const { data: paymentRow } = await supabaseAdmin
      .from('payments')
      .select('id, appointment_id, amount_paise, currency')
      .eq('gateway_order_id', razorpay_order_id)
      .maybeSingle();

    if (!paymentRow || paymentRow.appointment_id !== appointment_id) {
      return jsonResponse({ error: 'Razorpay order does not match this appointment' }, 400);
    }

    // 5. Server-side verification with Razorpay Payments API
    const rzpPayment = await fetchRazorpayPayment({
      keyId: razorpayKeyId,
      keySecret: razorpayKeySecret,
      paymentId: razorpay_payment_id,
    });

    if (rzpPayment.order_id !== razorpay_order_id) {
      return jsonResponse({ error: 'Razorpay payment order_id mismatch' }, 400);
    }

    if (rzpPayment.amount !== paymentRow.amount_paise || rzpPayment.currency !== 'INR') {
      return jsonResponse({ error: 'Razorpay payment amount or currency mismatch' }, 400);
    }

    if (rzpPayment.status !== 'captured') {
      return jsonResponse(
        { error: `Payment is not captured yet (Razorpay status: ${rzpPayment.status})` },
        400
      );
    }

    // 6. Atomically record verified payment via PostgreSQL RPC
    const { data: recordRes, error: recordErr } = await supabaseAdmin.rpc('record_verified_payment', {
      p_appointment_id: appointment_id,
      p_gateway_order_id: razorpay_order_id,
      p_gateway_payment_id: razorpay_payment_id,
      p_amount_paise: rzpPayment.amount,
      p_payment_method: rzpPayment.method || 'razorpay',
      p_signature_verified: true,
    });

    if (recordErr) {
      return jsonResponse({ error: recordErr.message }, 400);
    }

    // 7. Send transactional confirmation email (deduplicated)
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
      eventType: 'booking_paid_confirmed',
      dedupeKey: `booking_paid_confirmed:${apt.id}`,
      context: {
        recipientEmail: patientProfile?.email || user.email || '',
        patientName: `${patientProfile?.first_name || ''} ${patientProfile?.last_name || ''}`.trim() || 'Patient',
        appointmentReference: apt.appointment_reference,
        doctorName: `${docProfile?.title || 'Dr.'} ${docProfile?.profiles?.first_name || ''} ${docProfile?.profiles?.last_name || ''}`.trim(),
        clinicName: clinicInfo?.name || 'Indore Clinic',
        dateTimeIst: `${dateIst} IST`,
        tokenNumber: apt.token_number,
        amountInr: `₹${(rzpPayment.amount / 100).toFixed(2)}`,
        paymentReference: razorpay_payment_id,
      },
    });

    // 8. Dispatch WhatsApp / SMS / Background PWA Push alerts if this is a Priority booking
    const priorityAlertResult = await dispatchPriorityAlertsForAppointment(
      supabaseAdmin,
      apt.id
    ).catch((err: any) => ({ error: err?.message || 'priority_alert_failed' }));

    return jsonResponse({
      success: true,
      ...recordRes,
      email_notification: emailResult,
      priority_alert: priorityAlertResult,
    });
  } catch (err: any) {
    console.error('verify-payment error:', err?.message || err);
    return jsonResponse({ error: err?.message || 'Internal server error' }, 500);
  }
});
