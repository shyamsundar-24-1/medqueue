import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { createRazorpayRefund } from '../_shared/razorpay.ts';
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
    const { appointment_id, reason } = body || {};
    if (!appointment_id) {
      return jsonResponse({ error: 'appointment_id is required' }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // 2. Verify appointment & ownership (or admin)
    const { data: apt, error: aptErr } = await supabaseAdmin
      .from('appointments')
      .select(`
        id, appointment_reference, patient_id, appointment_status, payment_status, token_number, scheduled_start_utc,
        practitioners:practitioner_id (title, profiles:user_id (first_name, last_name)),
        clinics:clinic_id (name),
        profiles:patient_id (first_name, last_name, email)
      `)
      .eq('id', appointment_id)
      .single();

    if (aptErr || !apt) {
      return jsonResponse({ error: 'Appointment not found' }, 404);
    }

    const { data: roles } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id);
    const isAdmin = roles?.some((r) => r.role === 'admin' || r.role === 'super_admin');

    if (apt.patient_id !== user.id && !isAdmin) {
      return jsonResponse({ error: 'Forbidden: cannot initiate refund for another patient' }, 403);
    }

    // 3. Find verified captured payment for this appointment
    const { data: payment, error: payErr } = await supabaseAdmin
      .from('payments')
      .select('id, gateway_payment_id, amount_paise, currency, status, reconciliation_status')
      .eq('appointment_id', appointment_id)
      .eq('status', 'captured')
      .maybeSingle();

    if (payErr || !payment || !payment.gateway_payment_id) {
      return jsonResponse({ error: 'No verified captured payment found for this appointment' }, 400);
    }

    // Only allow refund if appointment is cancelled or flagged for reconciliation
    if (
      !['cancelled_by_patient', 'cancelled_by_doctor'].includes(apt.appointment_status) &&
      payment.reconciliation_status !== 'refund_required'
    ) {
      return jsonResponse({ error: 'Appointment must be cancelled before initiating a refund' }, 400);
    }

    // 4. Prevent duplicate refunds
    const { data: existingRefund } = await supabaseAdmin
      .from('refunds')
      .select('id, status, gateway_refund_id')
      .eq('payment_id', payment.id)
      .in('status', ['pending', 'processed'])
      .maybeSingle();

    if (existingRefund) {
      return jsonResponse({
        success: true,
        is_idempotent: true,
        refund_id: existingRefund.id,
        gateway_refund_id: existingRefund.gateway_refund_id,
        status: existingRefund.status,
      });
    }

    // 5. Call Razorpay Refunds API (full refund only)
    const rzpRefund = await createRazorpayRefund({
      keyId: razorpayKeyId,
      keySecret: razorpayKeySecret,
      paymentId: payment.gateway_payment_id,
      amountPaise: payment.amount_paise,
      notes: {
        appointment_id: apt.id,
        appointment_reference: apt.appointment_reference,
        reason: reason || 'Cancelled appointment full refund',
      },
    });

    const isProcessed = rzpRefund.status === 'processed';
    const refundStatus = isProcessed ? 'processed' : 'pending';
    const paymentNextStatus = isProcessed ? 'refunded' : 'refund_pending';

    // 6. Persist refund, update payment & appointment, and record audit log
    const { data: refundRow, error: refInsErr } = await supabaseAdmin
      .from('refunds')
      .insert({
        payment_id: payment.id,
        appointment_id: apt.id,
        initiated_by: user.id,
        amount_paise: payment.amount_paise,
        currency: payment.currency || 'INR',
        reason: reason || 'Cancelled appointment full refund',
        gateway_refund_id: rzpRefund.id,
        status: refundStatus,
        approved_at: new Date().toISOString(),
        processed_at_utc: isProcessed ? new Date().toISOString() : null,
      })
      .select('id')
      .single();

    if (refInsErr) {
      throw new Error(`Failed to record refund: ${refInsErr.message}`);
    }

    await supabaseAdmin
      .from('payments')
      .update({
        status: paymentNextStatus,
        reconciliation_status: payment.reconciliation_status === 'refund_required' ? 'reconciled' : payment.reconciliation_status,
        updated_at: new Date().toISOString(),
      })
      .eq('id', payment.id);

    await supabaseAdmin
      .from('appointments')
      .update({
        payment_status: paymentNextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', apt.id);

    await supabaseAdmin.from('audit_logs').insert({
      actor_id: user.id,
      action: 'refund_initiated',
      entity_type: 'refunds',
      entity_id: refundRow.id,
      new_data: {
        appointment_id: apt.id,
        payment_id: payment.id,
        amount_paise: payment.amount_paise,
        gateway_refund_id: rzpRefund.id,
        status: refundStatus,
      },
    });

    // 7. Send refund initiated email (deduplicated)
    const patientProfile: any = apt.profiles;
    const docProfile: any = apt.practitioners;
    const clinicInfo: any = apt.clinics;
    const dateIst = new Date(apt.scheduled_start_utc).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    await sendAndRecordEmailNotification({
      supabaseAdmin,
      userId: apt.patient_id,
      appointmentId: apt.id,
      eventType: 'refund_initiated',
      dedupeKey: `refund_initiated:${refundRow.id}`,
      context: {
        recipientEmail: patientProfile?.email || user.email || '',
        patientName: `${patientProfile?.first_name || ''} ${patientProfile?.last_name || ''}`.trim() || 'Patient',
        appointmentReference: apt.appointment_reference,
        doctorName: `${docProfile?.title || 'Dr.'} ${docProfile?.profiles?.first_name || ''} ${docProfile?.profiles?.last_name || ''}`.trim(),
        clinicName: clinicInfo?.name || 'Indore Clinic',
        dateTimeIst: `${dateIst} IST`,
        tokenNumber: apt.token_number,
        amountInr: `₹${(payment.amount_paise / 100).toFixed(2)}`,
        refundReference: rzpRefund.id,
      },
    });

    return jsonResponse({
      success: true,
      refund_id: refundRow.id,
      gateway_refund_id: rzpRefund.id,
      status: refundStatus,
      amount_paise: payment.amount_paise,
    });
  } catch (err: any) {
    console.error('initiate-refund error:', err?.message || err);
    return jsonResponse({ error: err?.message || 'Internal server error' }, 500);
  }
});
