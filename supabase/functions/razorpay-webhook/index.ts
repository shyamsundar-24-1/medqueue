import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { jsonResponse } from '../_shared/cors.ts';
import { verifyRazorpayWebhookSignature } from '../_shared/razorpay.ts';
import { sendAndRecordEmailNotification } from '../_shared/email.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET');
    if (!webhookSecret) {
      return jsonResponse({ error: 'Webhook secret not configured' }, 503);
    }

    // 1. Read RAW request body for cryptographic HMAC-SHA256 signature verification
    const rawBody = await req.text();
    const signature = req.headers.get('x-razorpay-signature') || '';

    const isValid = await verifyRazorpayWebhookSignature(rawBody, signature, webhookSecret);
    if (!isValid) {
      return jsonResponse({ error: 'Invalid webhook signature' }, 401);
    }

    const payload = JSON.parse(rawBody);
    const eventType: string = payload?.event || 'unknown';
    const paymentEntity = payload?.payload?.payment?.entity;
    const refundEntity = payload?.payload?.refund?.entity;

    const eventId =
      req.headers.get('x-razorpay-event-id') ||
      `${eventType}:${paymentEntity?.id || refundEntity?.id || payload?.created_at || crypto.randomUUID()}`;

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // 2. Store and deduplicate webhook event ID
    const { error: insertEventErr } = await supabaseAdmin
      .from('payment_webhook_events')
      .insert({
        gateway: 'razorpay',
        event_id: eventId,
        event_type: eventType,
        gateway_order_id: paymentEntity?.order_id || null,
        gateway_payment_id: paymentEntity?.id || refundEntity?.payment_id || null,
        payload,
        processing_status: 'received',
      });

    if (insertEventErr) {
      // Unique constraint violation (23505) -> duplicate event, safely ignore
      if (insertEventErr.code === '23505') {
        return jsonResponse({ status: 'duplicate_ignored', event_id: eventId }, 200);
      }
      throw new Error(`Webhook persistence error: ${insertEventErr.message}`);
    }

    // Helper to load appointment + email context
    const loadAptContext = async (appointmentId: string) => {
      const { data: apt } = await supabaseAdmin
        .from('appointments')
        .select(`
          id, appointment_reference, patient_id, token_number, scheduled_start_utc,
          practitioners:practitioner_id (title, profiles:user_id (first_name, last_name)),
          clinics:clinic_id (name),
          profiles:patient_id (first_name, last_name, email)
        `)
        .eq('id', appointmentId)
        .single();
      return apt;
    };

    let statusOut = 'processed';

    if (eventType === 'payment.authorized' && paymentEntity) {
      const { data: pay } = await supabaseAdmin
        .from('payments')
        .select('id, appointment_id, status')
        .eq('gateway_order_id', paymentEntity.order_id)
        .maybeSingle();

      if (pay && pay.status === 'unpaid') {
        await supabaseAdmin
          .from('payments')
          .update({
            gateway_payment_id: paymentEntity.id,
            status: 'authorized',
            order_status: 'attempted',
            payment_method: paymentEntity.method || 'razorpay',
            updated_at: new Date().toISOString(),
          })
          .eq('id', pay.id);

        await supabaseAdmin
          .from('appointments')
          .update({ payment_status: 'authorized', updated_at: new Date().toISOString() })
          .eq('id', pay.appointment_id)
          .eq('payment_status', 'unpaid');
      }
    } else if (eventType === 'payment.captured' && paymentEntity) {
      const { data: pay } = await supabaseAdmin
        .from('payments')
        .select('id, appointment_id')
        .eq('gateway_order_id', paymentEntity.order_id)
        .maybeSingle();

      if (pay) {
        const { error: recErr } = await supabaseAdmin.rpc('record_verified_payment', {
          p_appointment_id: pay.appointment_id,
          p_gateway_order_id: paymentEntity.order_id,
          p_gateway_payment_id: paymentEntity.id,
          p_amount_paise: paymentEntity.amount,
          p_payment_method: paymentEntity.method || 'razorpay',
          p_signature_verified: true,
        });

        if (recErr) {
          statusOut = 'failed';
          await supabaseAdmin
            .from('payment_webhook_events')
            .update({ processing_status: 'failed', error_message: recErr.message })
            .eq('event_id', eventId);
          return jsonResponse({ status: 'error', message: recErr.message }, 400);
        }

        const apt: any = await loadAptContext(pay.appointment_id);
        if (apt) {
          const dateIst = new Date(apt.scheduled_start_utc).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          await sendAndRecordEmailNotification({
            supabaseAdmin,
            userId: apt.patient_id,
            appointmentId: apt.id,
            eventType: 'booking_paid_confirmed',
            dedupeKey: `booking_paid_confirmed:${apt.id}`,
            context: {
              recipientEmail: apt.profiles?.email || '',
              patientName: `${apt.profiles?.first_name || ''} ${apt.profiles?.last_name || ''}`.trim() || 'Patient',
              appointmentReference: apt.appointment_reference,
              doctorName: `${apt.practitioners?.title || 'Dr.'} ${apt.practitioners?.profiles?.first_name || ''} ${apt.practitioners?.profiles?.last_name || ''}`.trim(),
              clinicName: apt.clinics?.name || 'Indore Clinic',
              dateTimeIst: `${dateIst} IST`,
              tokenNumber: apt.token_number,
              amountInr: `₹${(paymentEntity.amount / 100).toFixed(2)}`,
              paymentReference: paymentEntity.id,
            },
          });
        }
      } else {
        statusOut = 'ignored';
      }
    } else if (eventType === 'payment.failed' && paymentEntity) {
      const { data: failRes } = await supabaseAdmin.rpc('record_failed_payment', {
        p_gateway_order_id: paymentEntity.order_id,
        p_gateway_payment_id: paymentEntity.id,
        p_error_code: paymentEntity.error_code || 'PAYMENT_FAILED',
        p_error_description: paymentEntity.error_description || 'Payment failed at gateway',
      });

      if (failRes?.appointment_id && !failRes?.ignored) {
        const apt: any = await loadAptContext(failRes.appointment_id);
        if (apt) {
          const dateIst = new Date(apt.scheduled_start_utc).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          await sendAndRecordEmailNotification({
            supabaseAdmin,
            userId: apt.patient_id,
            appointmentId: apt.id,
            eventType: 'payment_failed',
            dedupeKey: `payment_failed:${paymentEntity.id}`,
            context: {
              recipientEmail: apt.profiles?.email || '',
              patientName: `${apt.profiles?.first_name || ''} ${apt.profiles?.last_name || ''}`.trim() || 'Patient',
              appointmentReference: apt.appointment_reference,
              doctorName: `${apt.practitioners?.title || 'Dr.'} ${apt.practitioners?.profiles?.first_name || ''} ${apt.practitioners?.profiles?.last_name || ''}`.trim(),
              clinicName: apt.clinics?.name || 'Indore Clinic',
              dateTimeIst: `${dateIst} IST`,
              tokenNumber: apt.token_number,
              reason: paymentEntity.error_description || 'Payment declined',
            },
          });
        }
      }
    } else if (eventType === 'refund.processed' && refundEntity) {
      const { data: pay } = await supabaseAdmin
        .from('payments')
        .select('id, appointment_id, amount_paise')
        .eq('gateway_payment_id', refundEntity.payment_id)
        .maybeSingle();

      if (pay) {
        await supabaseAdmin
          .from('refunds')
          .update({
            status: 'processed',
            gateway_refund_id: refundEntity.id,
            processed_at_utc: new Date().toISOString(),
          })
          .eq('payment_id', pay.id);

        await supabaseAdmin
          .from('payments')
          .update({ status: 'refunded', updated_at: new Date().toISOString() })
          .eq('id', pay.id);

        await supabaseAdmin
          .from('appointments')
          .update({ payment_status: 'refunded', updated_at: new Date().toISOString() })
          .eq('id', pay.appointment_id);

        const apt: any = await loadAptContext(pay.appointment_id);
        if (apt) {
          const dateIst = new Date(apt.scheduled_start_utc).toLocaleString('en-IN', {
            timeZone: 'Asia/Kolkata',
            dateStyle: 'medium',
            timeStyle: 'short',
          });
          await sendAndRecordEmailNotification({
            supabaseAdmin,
            userId: apt.patient_id,
            appointmentId: apt.id,
            eventType: 'refund_completed',
            dedupeKey: `refund_completed:${refundEntity.id}`,
            context: {
              recipientEmail: apt.profiles?.email || '',
              patientName: `${apt.profiles?.first_name || ''} ${apt.profiles?.last_name || ''}`.trim() || 'Patient',
              appointmentReference: apt.appointment_reference,
              doctorName: `${apt.practitioners?.title || 'Dr.'} ${apt.practitioners?.profiles?.first_name || ''} ${apt.practitioners?.profiles?.last_name || ''}`.trim(),
              clinicName: apt.clinics?.name || 'Indore Clinic',
              dateTimeIst: `${dateIst} IST`,
              tokenNumber: apt.token_number,
              amountInr: `₹${((refundEntity.amount || pay.amount_paise) / 100).toFixed(2)}`,
              refundReference: refundEntity.id,
            },
          });
        }
      }
    } else {
      statusOut = 'ignored';
    }

    await supabaseAdmin
      .from('payment_webhook_events')
      .update({
        processing_status: statusOut,
        processed_at_utc: new Date().toISOString(),
      })
      .eq('event_id', eventId);

    return jsonResponse({ status: statusOut, event_id: eventId }, 200);
  } catch (err: any) {
    console.error('razorpay-webhook error:', err?.message || err);
    return jsonResponse({ error: err?.message || 'Internal server error' }, 500);
  }
});
