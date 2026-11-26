// Transactional Email Notification Service for CareConnect
// Uses Resend (RESEND_API_KEY) when configured; never fakes delivery if unconfigured.

export type NotificationEventType =
  | 'booking_paid_confirmed'
  | 'payment_failed'
  | 'appointment_cancelled'
  | 'refund_initiated'
  | 'refund_completed';

export interface EmailTemplateContext {
  recipientEmail: string;
  patientName: string;
  appointmentReference: string;
  doctorName: string;
  clinicName: string;
  dateTimeIst: string;
  tokenNumber: string;
  amountInr?: string;
  paymentReference?: string;
  refundReference?: string;
  reason?: string;
}

export function buildEmailTemplate(
  eventType: NotificationEventType,
  ctx: EmailTemplateContext
): { title: string; subject: string; html: string; text: string } {
  const footer = `<p style="color:#64748b;font-size:12px;margin-top:24px;">CareConnect Indore Healthcare Marketplace &bull; This is an automated transactional notification. No sensitive medical records are included.</p>`;

  switch (eventType) {
    case 'booking_paid_confirmed':
      return {
        title: `Appointment Confirmed (${ctx.appointmentReference})`,
        subject: `CareConnect: Booking Confirmed & Paid — Token #${ctx.tokenNumber}`,
        text: `Hello ${ctx.patientName}, your appointment ${ctx.appointmentReference} with ${ctx.doctorName} at ${ctx.clinicName} on ${ctx.dateTimeIst} is confirmed and paid (${ctx.amountInr}). Token: #${ctx.tokenNumber}. Payment Ref: ${ctx.paymentReference || 'N/A'}.`,
        html: `<h2>Appointment Confirmed & Paid</h2>
          <p>Hello ${ctx.patientName},</p>
          <p>Your payment of <strong>${ctx.amountInr}</strong> has been verified. Your appointment details:</p>
          <ul>
            <li><strong>Reference:</strong> ${ctx.appointmentReference}</li>
            <li><strong>Queue Token:</strong> #${ctx.tokenNumber}</li>
            <li><strong>Doctor:</strong> ${ctx.doctorName}</li>
            <li><strong>Clinic:</strong> ${ctx.clinicName}</li>
            <li><strong>Date & Time (IST):</strong> ${ctx.dateTimeIst}</li>
            <li><strong>Payment Reference:</strong> ${ctx.paymentReference || 'N/A'}</li>
          </ul>${footer}`,
      };

    case 'payment_failed':
      return {
        title: `Payment Failed (${ctx.appointmentReference})`,
        subject: `CareConnect: Payment Failed for ${ctx.appointmentReference}`,
        text: `Hello ${ctx.patientName}, your payment attempt for appointment ${ctx.appointmentReference} with ${ctx.doctorName} (${ctx.dateTimeIst}) did not succeed. Reason: ${ctx.reason || 'Payment declined'}. You can retry payment from your Patient Dashboard.`,
        html: `<h2>Payment Attempt Failed</h2>
          <p>Hello ${ctx.patientName},</p>
          <p>Your payment for appointment <strong>${ctx.appointmentReference}</strong> (${ctx.doctorName} at ${ctx.clinicName}, ${ctx.dateTimeIst}) could not be completed.</p>
          <p><strong>Reason:</strong> ${ctx.reason || 'Transaction declined or cancelled'}</p>
          <p>You can retry your payment from the CareConnect Patient Dashboard.</p>${footer}`,
      };

    case 'appointment_cancelled':
      return {
        title: `Appointment Cancelled (${ctx.appointmentReference})`,
        subject: `CareConnect: Appointment ${ctx.appointmentReference} Cancelled`,
        text: `Hello ${ctx.patientName}, your appointment ${ctx.appointmentReference} with ${ctx.doctorName} at ${ctx.clinicName} (${ctx.dateTimeIst}) has been cancelled.`,
        html: `<h2>Appointment Cancelled</h2>
          <p>Hello ${ctx.patientName},</p>
          <p>Your appointment <strong>${ctx.appointmentReference}</strong> (Token #${ctx.tokenNumber}) with ${ctx.doctorName} at ${ctx.clinicName} scheduled for ${ctx.dateTimeIst} has been cancelled.</p>${footer}`,
      };

    case 'refund_initiated':
      return {
        title: `Refund Initiated (${ctx.appointmentReference})`,
        subject: `CareConnect: Refund Initiated for ${ctx.appointmentReference}`,
        text: `Hello ${ctx.patientName}, a full refund of ${ctx.amountInr} for cancelled appointment ${ctx.appointmentReference} has been initiated (Ref: ${ctx.refundReference || 'Pending'}).`,
        html: `<h2>Refund Initiated</h2>
          <p>Hello ${ctx.patientName},</p>
          <p>A full refund of <strong>${ctx.amountInr}</strong> for appointment <strong>${ctx.appointmentReference}</strong> has been initiated.</p>
          <p><strong>Refund Reference:</strong> ${ctx.refundReference || 'Processing'}</p>${footer}`,
      };

    case 'refund_completed':
      return {
        title: `Refund Completed (${ctx.appointmentReference})`,
        subject: `CareConnect: Refund Processed for ${ctx.appointmentReference}`,
        text: `Hello ${ctx.patientName}, your refund of ${ctx.amountInr} for appointment ${ctx.appointmentReference} has been processed (Ref: ${ctx.refundReference || 'N/A'}).`,
        html: `<h2>Refund Processed</h2>
          <p>Hello ${ctx.patientName},</p>
          <p>Your refund of <strong>${ctx.amountInr}</strong> for appointment <strong>${ctx.appointmentReference}</strong> has been processed and will reflect in your original payment method within 5-7 business days.</p>
          <p><strong>Refund Reference:</strong> ${ctx.refundReference || 'N/A'}</p>${footer}`,
      };
  }
}

export async function sendAndRecordEmailNotification(params: {
  supabaseAdmin: any;
  userId: string;
  appointmentId: string;
  eventType: NotificationEventType;
  dedupeKey: string;
  context: EmailTemplateContext;
}) {
  const { supabaseAdmin, userId, appointmentId, eventType, dedupeKey, context } = params;

  // 1. Check deduplication first
  const { data: existing } = await supabaseAdmin
    .from('notifications')
    .select('id, delivery_status')
    .eq('dedupe_key', dedupeKey)
    .maybeSingle();

  if (existing) {
    return { deduplicated: true, notificationId: existing.id, deliveryStatus: existing.delivery_status };
  }

  const tpl = buildEmailTemplate(eventType, context);
  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  const fromEmail = Deno.env.get('EMAIL_FROM') || 'CareConnect <notifications@careconnect.in>';

  let deliveryStatus: 'sent' | 'failed' | 'skipped_no_provider' = 'skipped_no_provider';
  let providerMessageId: string | null = null;
  let errorMessage: string | null = null;
  let sentAtUtc: string | null = null;

  if (resendApiKey && context.recipientEmail) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [context.recipientEmail],
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        }),
      });
      const resBody = await res.json();
      if (res.ok && resBody?.id) {
        deliveryStatus = 'sent';
        providerMessageId = resBody.id;
        sentAtUtc = new Date().toISOString();
      } else {
        deliveryStatus = 'failed';
        errorMessage = resBody?.message || `Email provider HTTP ${res.status}`;
      }
    } catch (err: any) {
      deliveryStatus = 'failed';
      errorMessage = err?.message || 'Email provider request error';
    }
  } else {
    deliveryStatus = 'skipped_no_provider';
    errorMessage = 'RESEND_API_KEY secret not configured in Edge Function environment';
  }

  const { data: inserted } = await supabaseAdmin
    .from('notifications')
    .insert({
      user_id: userId,
      appointment_id: appointmentId,
      title: tpl.title,
      message: tpl.text,
      channel: 'email',
      type: eventType,
      dedupe_key: dedupeKey,
      delivery_status: deliveryStatus,
      provider_message_id: providerMessageId,
      recipient_email: context.recipientEmail,
      error_message: errorMessage,
      sent_at_utc: sentAtUtc,
      metadata: {
        appointment_reference: context.appointmentReference,
        token_number: context.tokenNumber,
      },
    })
    .select('id')
    .single();

  return {
    deduplicated: false,
    notificationId: inserted?.id || null,
    deliveryStatus,
    errorMessage,
  };
}
